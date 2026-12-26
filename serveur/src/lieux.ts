import { Body, Controller, Get, HttpCode, Inject, Injectable, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Bd, lirePoint, pointSql, type Point, type Requetes } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { ErreurMetier, Forme } from './erreurs.js';
import { Itineraires } from './itineraires.js';
import { Reglages } from './reglages.js';
import { Acces, Moi, type Session } from './securite.js';

export const formeLieu = z.object({
  nom: z.string().trim().min(1, 'Indiquez un lieu.').max(120),
  lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
});
export const formeDevis = z.object({ depart: formeLieu, arrivee: formeLieu });
const formeRecherche = z.object({ q: z.string().trim().max(60).default(''), ville: z.string().max(10).optional(),
  lat: z.coerce.number().optional(), lon: z.coerce.number().optional() });

export interface Ville { id: string; nom: string; prix_base: number; km_inclus: number; prix_km_sup: number; supplement_nuit: number; nuit_debut: number; nuit_fin: number }

/** Le Congo vit à l'heure UTC+1 toute l'année. */
export const heureCongo = (d = new Date()) => (d.getUTCHours() + 1) % 24;
export function estNuit(v: Pick<Ville, 'nuit_debut' | 'nuit_fin'>, h: number) {
  return v.nuit_debut <= v.nuit_fin ? h >= v.nuit_debut && h < v.nuit_fin : h >= v.nuit_debut || h < v.nuit_fin;
}
export function prixDistance(v: Pick<Ville, 'prix_base' | 'km_inclus' | 'prix_km_sup'>, distance_m: number) {
  const km = Math.max(0, distance_m / 1000 - v.km_inclus);
  return Math.ceil((v.prix_base + km * v.prix_km_sup) / 100) * 100;
}

@Injectable()
export class Lieux {
  constructor(private readonly bd: Bd, private readonly itineraires: Itineraires, private readonly reglages: Reglages) {}

  async chercher(f: z.output<typeof formeRecherche>, villeDefaut: string) {
    const ici = f.lat !== undefined && f.lon !== undefined;
    const colonnes = `id, nom, categorie, verifie, ${lirePoint('point', 'point')},
      (select z.nom from zones z where z.ville_id = reperes.ville_id and z.nom <> reperes.nom and st_dwithin(z.centre, reperes.point, z.rayon_m) order by z.centre <-> reperes.point limit 1) as quartier${ici ? `, st_distance(point, ${pointSql(2)})::int as distance_m` : ''}`;
    const v: unknown[] = [f.ville ?? villeDefaut, ...(ici ? [f.lon, f.lat] : [])];
    if (!f.q) return this.bd.tous(`select ${colonnes} from reperes where ville_id = $1 order by ${ici ? `point <-> ${pointSql(2)}` : 'utilisations desc, nom'} limit 12`, ...v);
    const i = v.push(f.q);
    // Tolère les accents oubliés et les fautes : « tie tie », « lumunba ».
    return this.bd.tous(`select ${colonnes} from reperes, sans_accent($${i}) as q
      where ville_id = $1 and (sans_accent(nom || ' ' || autres_noms) like '%' || replace(replace(q, '%', ''), '_', '') || '%'
        or word_similarity(q, sans_accent(nom || ' ' || autres_noms)) > 0.45)
      order by (sans_accent(nom) like q || '%') desc, word_similarity(q, sans_accent(nom || ' ' || autres_noms)) desc, utilisations desc, nom limit 12`, ...v);
  }

  private zone(q: Requetes, ville: string, p: Point) {
    return q.un<{ id: number; nom: string }>(`select id, nom from zones where ville_id = $1 and st_dwithin(centre, ${pointSql(2)}, rayon_m)
      order by centre <-> ${pointSql(2)} limit 1`, ville, p.lon, p.lat);
  }

  async devis(demandeurId: string, d: z.output<typeof formeDevis>) {
    const { depart, arrivee } = d;
    const ville = await this.bd.un<Ville & { active: boolean }>(`select * from villes where st_dwithin(centre, ${pointSql(1)}, rayon_m)
      order by centre <-> ${pointSql(1)} limit 1`, depart.lon, depart.lat);
    if (!ville?.active) throw new ErreurMetier('hors_zone', 'Nous ne sommes pas encore présents à cet endroit.', 422);
    if (!(await this.bd.un(`select 1 from villes where id = $1 and st_dwithin(centre, ${pointSql(2)}, rayon_m)`, ville.id, arrivee.lon, arrivee.lat)))
      throw new ErreurMetier('hors_zone', `La destination est trop loin de ${ville.nom}. Appelez-nous pour un long trajet.`, 422);
    const [trajet] = await this.itineraires.vers([depart], arrivee);
    if (trajet!.distance_m < 150) throw new ErreurMetier('trop_court', 'Le départ et l’arrivée sont au même endroit.', 422);
    const [a, b] = await Promise.all([this.zone(this.bd, ville.id, depart), this.zone(this.bd, ville.id, arrivee)]);
    const fixe = a && b ? await this.bd.un<{ montant: number }>('select montant from tarifs where zone_a = least($1::bigint, $2::bigint) and zone_b = greatest($1::bigint, $2::bigint)', a.id, b.id) : undefined;
    const nuit = estNuit(ville, heureCongo()) && ville.supplement_nuit > 0;
    const montant = (fixe?.montant ?? prixDistance(ville, trajet!.distance_m)) + (nuit ? ville.supplement_nuit : 0);
    const regle = (fixe ? `Prix fixe ${a!.nom} – ${b!.nom}` : 'Prix selon la distance') + (nuit ? ', supplément de nuit compris' : '');
    const r = (await this.bd.un<{ id: string; expire_le: Date }>(`insert into devis (ville_id, demandeur_id, depart_nom, depart_point, arrivee_nom, arrivee_point, distance_m, duree_s, montant, regle, expire_le)
      values ($1, $2, $3, ${pointSql(4)}, $6, ${pointSql(7)}, $9, $10, $11, $12, now() + interval '10 minutes') returning id, expire_le`,
      ville.id, demandeurId, depart.nom, depart.lon, depart.lat, arrivee.nom, arrivee.lon, arrivee.lat, trajet!.distance_m, trajet!.duree_s, montant, regle))!;
    const proches = await this.chauffeursProches(ville.id, depart);
    return { id: r.id, montant, regle, distance_m: trajet!.distance_m, duree_s: trajet!.duree_s, expire_le: r.expire_le, chauffeurs_proches: proches };
  }

  private async chauffeursProches(ville: string, p: Point) {
    const g = await this.reglages.valeurs();
    return (await this.bd.un<{ n: number }>(`select count(*)::int as n from chauffeurs c where c.ville_id = $1 and c.en_ligne and c.statut = 'valide'
      and c.position_le > now() - $4 * interval '1 second' and st_dwithin(c.point, ${pointSql(2)}, $5)
      and not exists (select 1 from missions m where m.chauffeur_id = c.utilisateur_id and m.etat in ('acceptee', 'sur_place', 'en_route', 'arrivee'))`,
      ville, p.lon, p.lat, g.position_fraiche, g.rayon_max))!.n;
  }
}

@Controller()
export class LieuxApi {
  constructor(private readonly lieux: Lieux, private readonly bd: Bd, private readonly reglages: Reglages, @Inject(CONFIG) private readonly config: Config) {}

  @Get('config')
  async public_() {
    const villes = await this.bd.tous(`select id, nom, ${lirePoint('centre', 'centre')} from villes where active order by id <> $1, nom`, this.config.VILLE_DEFAUT);
    const g = await this.reglages.valeurs();
    return { marque: 'Nazoya', demo: this.config.demo, villes, carte_url: this.config.CARTE_URL ?? null, assistance: this.config.TELEPHONE_ASSISTANCE || null,
      mobile_money: this.config.mobileMoney, recharge_minimum: g.recharge_minimum, colis: g.colis_actif === 1 };
  }
  @Get('sante')
  async sante() { await this.bd.un('select 1'); return { ok: true }; }
  @Get('reperes') @Acces('passager', 'chauffeur', 'console')
  chercher(@Query(new Forme(formeRecherche)) q: z.output<typeof formeRecherche>) { return this.lieux.chercher(q, this.config.VILLE_DEFAUT); }
  @Post('devis') @HttpCode(200) @Acces('passager', 'console')
  devis(@Moi() s: Session, @Body(new Forme(formeDevis)) b: z.output<typeof formeDevis>) { return this.lieux.devis(s.utilisateur_id, b); }
}
