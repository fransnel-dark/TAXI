import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { Bd, doublon, lirePoint, pointSql, type Requetes } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { ErreurMetier, Forme, introuvable } from './erreurs.js';
import { Itineraires } from './itineraires.js';
import { formeLieu } from './lieux.js';
import { formeCommande, Missions } from './missions.js';
import { Reglages } from './reglages.js';
import { Acces, Moi, telephoneCongo, type Session } from './securite.js';
import { TempsReel } from './temps-reel.js';

const formeListe = z.object({ vue: z.enum(['actives', 'toutes']).default('actives'), q: z.string().trim().max(60).default(''), jour: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const formeTel = formeCommande.extend({ telephone: telephoneCongo, nom: z.string().trim().max(60).default('') });
const formeMotif = z.object({ motif: z.string().trim().min(3, 'Indiquez le motif.').max(300) });
const formeAttribuer = z.object({ chauffeur_id: z.uuid() });
const formeAvancer = formeMotif.extend({ vers: z.enum(['en_route', 'arrivee', 'payee']) });
const formeRegler = formeMotif.extend({ issue: z.enum(['payee', 'annulee']) });
const formeChauffeurs = z.object({ statut: z.enum(['incomplet', 'a_verifier', 'valide', 'suspendu', 'en_ligne', 'tous']).default('tous'), q: z.string().trim().max(60).default('') });
const formeStatut = z.object({ statut: z.enum(['valide', 'suspendu', 'incomplet']), motif: z.string().trim().max(300).default('') });
const formePiece = z.object({ statut: z.enum(['acceptee', 'refusee']), motif: z.string().trim().max(300).default('') });
const formeEcriture = z.object({ type: z.enum(['caisse', 'bonus', 'correction']), montant: z.number().int().min(-200_000).max(200_000).refine((v) => v !== 0, 'Montant vide.'), motif: z.string().trim().max(200).default(''), cle: z.string().min(8).max(80) });
const formeSuite = z.object({ suite: z.string().trim().max(500).default('') });
const formeVille = z.object({ active: z.boolean(), prix_base: z.number().int().min(100).max(100_000), km_inclus: z.number().min(0).max(100), prix_km_sup: z.number().int().min(0).max(10_000),
  supplement_nuit: z.number().int().min(0).max(20_000), nuit_debut: z.number().int().min(0).max(23), nuit_fin: z.number().int().min(0).max(23) });
const formeZone = formeLieu.extend({ ville_id: z.string().max(10), rayon_m: z.number().int().min(100).max(20_000) });
const formeTarif = z.object({ zone_a: z.number().int(), zone_b: z.number().int(), montant: z.number().int().min(100).max(200_000).nullable() });
const formeRepere = formeLieu.extend({ ville_id: z.string().max(10), autres_noms: z.string().trim().max(200).default(''), categorie: z.string().trim().min(2).max(30), verifie: z.boolean() });
const formeReglages = z.record(z.string(), z.number().int());
const formeMembre = z.object({ telephone: telephoneCongo, nom: z.string().trim().min(2, 'Entrez un nom.').max(60), role: z.enum(['operateur', 'admin']) });

@Injectable()
export class Bureau {
  constructor(private readonly bd: Bd, private readonly missions: Missions, private readonly itineraires: Itineraires, private readonly reglages: Reglages, private readonly direct: TempsReel) {}

  noter(q: Requetes, s: Session, action: string, objet: string, detail: object = {}) {
    return q.exec('insert into journal (auteur_id, action, objet, detail) values ($1, $2, $3, $4)', s.utilisateur_id, action, objet, JSON.stringify(detail));
  }

  courses(f: z.output<typeof formeListe>) {
    return this.bd.tous(`select m.id, m.numero, m.type, m.canal, m.etat, m.ville_id, m.depart_nom, m.depart_repere, m.arrivee_nom, m.prix, m.commission, m.mode_paiement, m.cree_le, m.recherche_le, m.acceptee_le,
        m.sur_place_le, m.demarree_le, m.arrivee_le, m.payee_le, m.annulee_le, m.annulee_par, m.motif, m.note, p.nom as passager_nom, p.telephone as passager_telephone, u.nom as chauffeur_nom, u.telephone as chauffeur_telephone, v.plaque,
        (select count(*)::int from alertes a where a.mission_id = m.id and a.traitee_le is null) as alertes
      from missions m join utilisateurs p on p.id = m.passager_id left join utilisateurs u on u.id = m.chauffeur_id left join vehicules v on v.chauffeur_id = m.chauffeur_id
      where ($1 = 'toutes' or m.etat not in ('payee', 'annulee'))
        and ($2 = '' or m.numero::text = $2 or p.telephone like '%' || replace($2, ' ', '') || '%' or u.telephone like '%' || replace($2, ' ', '') || '%' or sans_accent(p.nom || ' ' || coalesce(u.nom, '') || ' ' || coalesce(v.plaque, '')) like '%' || sans_accent($2) || '%')
        and ($3::date is null or (m.cree_le at time zone 'Africa/Brazzaville')::date = $3::date)
      order by m.cree_le desc limit 200`, f.vue, f.q, f.jour ?? null);
  }

  async course(id: string) {
    const m = await this.bd.un(`select m.*, ${lirePoint('m.depart_point', 'depart_point')}, ${lirePoint('m.arrivee_point', 'arrivee_point')}, p.nom as passager_nom, p.telephone as passager_telephone, u.nom as chauffeur_nom, u.telephone as chauffeur_telephone,
        v.plaque, v.modele, v.couleur, ${lirePoint('c.point', 'chauffeur_point')}, c.position_le from missions m join utilisateurs p on p.id = m.passager_id
      left join chauffeurs c on c.utilisateur_id = m.chauffeur_id left join utilisateurs u on u.id = m.chauffeur_id left join vehicules v on v.chauffeur_id = m.chauffeur_id where m.id = $1`, id);
    if (!m) throw introuvable('Course');
    delete m.cle_idempotence;
    const [evenements, offres, alertes, trace] = await Promise.all([
      this.bd.tous(`select e.etat, e.par, e.detail, e.cree_le, u.nom from mission_evenements e left join utilisateurs u on u.id = e.auteur_id where mission_id = $1 order by e.id`, id),
      this.bd.tous(`select o.reponse, o.duree_s, o.distance_m, o.envoyee_le, o.repondue_le, o.tour, u.nom, u.telephone from offres o join utilisateurs u on u.id = o.chauffeur_id where mission_id = $1 order by o.envoyee_le`, id),
      this.bd.tous(`select id, type, detail, cree_le, traitee_le, suite from alertes where mission_id = $1 order by cree_le`, id),
      this.bd.tous(`select st_y(point::geometry) as lat, st_x(point::geometry) as lon from traces where mission_id = $1 order by cree_le limit 2000`, id)]);
    return { ...m, evenements, offres, alertes, trace };
  }

  /** Chauffeurs que l'opérateur peut appeler, du plus proche au plus loin. */
  async candidats(id: string) {
    const l = await this.bd.tous(`select c.utilisateur_id as id, u.nom, u.telephone, v.plaque, v.modele, v.couleur, c.en_ligne, c.position_le, ${lirePoint('c.point', 'point')}, solde(c.utilisateur_id) as solde, m.commission,
        ${lirePoint('m.depart_point', 'depart_point')}, (select o.reponse from offres o where o.mission_id = m.id and o.chauffeur_id = c.utilisateur_id order by envoyee_le desc limit 1) as reponse
      from missions m join chauffeurs c on c.ville_id = m.ville_id and c.statut = 'valide' join utilisateurs u on u.id = c.utilisateur_id left join vehicules v on v.chauffeur_id = c.utilisateur_id
      where m.id = $1 and c.utilisateur_id is distinct from m.chauffeur_id and not exists (select 1 from missions x where x.chauffeur_id = c.utilisateur_id and x.etat in ('acceptee', 'sur_place', 'en_route', 'arrivee'))
      order by c.en_ligne desc, c.point <-> m.depart_point nulls last limit 30`, id);
    const situes = l.filter((x) => x.point);
    const t = situes.length ? await this.itineraires.vers(situes.map((x) => x.point), situes[0]!.depart_point) : [];
    situes.forEach((x, i) => Object.assign(x, t[i]));
    return l.map(({ depart_point: _d, point: _p, ...x }) => x);
  }

  async commander(s: Session, b: z.output<typeof formeTel>) {
    const { telephone, nom, ...c } = b;
    const u = (await this.bd.un<{ id: string; bloque: boolean }>(`insert into utilisateurs (telephone, nom) values ($1, $2) on conflict (telephone) do update
      set nom = case when utilisateurs.nom = '' then excluded.nom else utilisateurs.nom end returning id, bloque`, telephone, nom))!;
    if (u.bloque) throw new ErreurMetier('bloque', 'Ce numéro est bloqué.');
    return this.course(await this.missions.commander(c, { passager_id: u.id, createur_id: s.utilisateur_id, canal: 'telephone' }));
  }

  client(telephone: string) {
    return this.bd.un(`select u.nom, u.telephone, u.bloque, (select count(*)::int from missions where passager_id = u.id and etat = 'payee') as courses,
      (select count(*)::int from missions where passager_id = u.id and etat = 'annulee' and motif = 'Passager absent') as absences,
      (select coalesce(json_agg(x), '[]') from (select distinct on (depart_nom) depart_nom as nom, depart_repere as repere, ${lirePoint('depart_point', 'point')} from missions where passager_id = u.id order by depart_nom, cree_le desc limit 5) x) as lieux
      from utilisateurs u where telephone = $1`, telephone);
  }

  // ------------------------------------------------------------- Chauffeurs

  chauffeurs(f: z.output<typeof formeChauffeurs>) {
    return this.bd.tous(`select c.utilisateur_id as id, u.nom, u.telephone, c.statut, c.en_ligne, c.position_le, c.ville_id, c.cree_le, v.plaque, v.modele, v.couleur, solde(c.utilisateur_id) as solde,
        (select count(*)::int from missions where chauffeur_id = c.utilisateur_id and etat = 'payee') as courses,
        (select round(avg(note), 1)::float from missions where chauffeur_id = c.utilisateur_id) as note,
        (select min(expire_le) from pieces where chauffeur_id = c.utilisateur_id) as prochaine_expiration
      from chauffeurs c join utilisateurs u on u.id = c.utilisateur_id left join vehicules v on v.chauffeur_id = c.utilisateur_id
      where ($1 = 'tous' or ($1 = 'en_ligne' and c.en_ligne) or c.statut = $1) and u.supprime_le is null
        and ($2 = '' or u.telephone like '%' || replace($2, ' ', '') || '%' or sans_accent(u.nom || ' ' || coalesce(v.plaque, '')) like '%' || sans_accent($2) || '%')
      order by c.statut = 'a_verifier' desc, c.en_ligne desc, u.nom limit 300`, f.statut, f.q);
  }
  async chauffeur(id: string) {
    const [c] = await this.bd.tous(`select c.utilisateur_id as id, u.nom, u.telephone, c.statut, c.motif, c.en_ligne, c.position_le, c.ville_id, c.cree_le, c.valide_le, v.plaque, v.modele, v.couleur, v.numero_municipal, solde(c.utilisateur_id) as solde
      from chauffeurs c join utilisateurs u on u.id = c.utilisateur_id left join vehicules v on v.chauffeur_id = c.utilisateur_id where c.utilisateur_id = $1`, id);
    if (!c) throw introuvable('Chauffeur');
    const [pieces, ecritures, courses, recharges] = await Promise.all([
      this.bd.tous('select type, fichier_id, expire_le, statut, motif, cree_le from pieces where chauffeur_id = $1 order by type', id),
      this.bd.tous('select e.id, e.type, e.montant, e.motif, e.cree_le, u.nom as auteur from ecritures e left join utilisateurs u on u.id = e.auteur_id where chauffeur_id = $1 order by e.id desc limit 100', id),
      this.missions.listeChauffeur(id),
      this.bd.tous('select id, operateur, telephone, montant, etat, motif, cree_le from recharges where chauffeur_id = $1 order by cree_le desc limit 20', id)]);
    return { ...c, pieces, ecritures, courses, recharges };
  }

  async statut(s: Session, id: string, b: z.output<typeof formeStatut>) {
    const g = await this.reglages.valeurs();
    await this.bd.tx(async (t) => {
      const c = await t.un<{ statut: string; valide_le: Date | null }>('select statut, valide_le from chauffeurs where utilisateur_id = $1 for update', id);
      if (!c) throw introuvable('Chauffeur');
      if (b.statut === 'valide') {
        const manque = await t.tous<{ type: string }>(`select x.type from unnest(array['permis', 'carte_grise', 'assurance', 'identite', 'photo_vehicule']) as x(type)
          where not exists (select 1 from pieces p where p.chauffeur_id = $1 and p.type = x.type and p.statut = 'acceptee' and (p.expire_le is null or p.expire_le >= current_date))`, id);
        if (manque.length) throw new ErreurMetier('dossier', `Pièces à accepter avant de valider : ${manque.map((m) => m.type.replace('_', ' ')).join(', ')}.`);
        if (!(await t.un('select 1 from vehicules where chauffeur_id = $1', id))) throw new ErreurMetier('dossier', 'Le véhicule n’est pas renseigné.');
        if (!c.valide_le && g.bonus_bienvenue > 0) await t.exec(`insert into ecritures (chauffeur_id, type, montant, auteur_id, motif) values ($1, 'bienvenue', $2, $3, 'Crédit de bienvenue') on conflict do nothing`, id, g.bonus_bienvenue, s.utilisateur_id);
      } else if (b.motif.length < 3) throw new ErreurMetier('motif', 'Indiquez le motif : le chauffeur le verra.', 400);
      await t.exec(`update chauffeurs set statut = $2, motif = $3, en_ligne = en_ligne and $2 = 'valide', valide_le = case when $2 = 'valide' then coalesce(valide_le, now()) else valide_le end where utilisateur_id = $1`, id, b.statut, b.statut === 'valide' ? '' : b.motif);
      await this.noter(t, s, 'statut chauffeur', id, b);
      t.apres(() => this.direct.versUtilisateur(id, 'chauffeur', { type: 'profil' }));
    });
  }
  async piece(s: Session, id: string, type: string, b: z.output<typeof formePiece>) {
    if (b.statut === 'refusee' && b.motif.length < 3) throw new ErreurMetier('motif', 'Indiquez ce qui ne va pas : le chauffeur le verra.', 400);
    await this.bd.tx(async (t) => {
      if (!(await t.exec('update pieces set statut = $3, motif = $4 where chauffeur_id = $1 and type = $2', id, type, b.statut, b.statut === 'refusee' ? b.motif : ''))) throw introuvable('Pièce');
      // Une pièce refusée rend la main au chauffeur pour qu'il la renvoie.
      if (b.statut === 'refusee') await t.exec(`update chauffeurs set statut = 'incomplet', en_ligne = false where utilisateur_id = $1 and statut in ('a_verifier', 'valide')`, id);
      await this.noter(t, s, 'pièce ' + b.statut, `${id} ${type}`, b);
      t.apres(() => this.direct.versUtilisateur(id, 'chauffeur', { type: 'profil' }));
    });
  }
  async ecriture(s: Session, id: string, b: z.output<typeof formeEcriture>) {
    if (b.type !== 'caisse' && s.role_console !== 'admin') throw new ErreurMetier('interdit', 'Seul un administrateur peut faire un bonus ou une correction.', 403);
    if (b.type !== 'correction' && b.montant < 0) throw new ErreurMetier('montant', 'Le montant doit être positif.', 400);
    if (b.type === 'correction' && b.motif.length < 3) throw new ErreurMetier('motif', 'Une correction doit avoir un motif.', 400);
    await this.bd.tx(async (t) => {
      if (!(await t.un('select 1 from chauffeurs where utilisateur_id = $1 for update', id))) throw introuvable('Chauffeur');
      // Double clic ou réseau lent : la même clé ne crédite qu'une fois.
      if (await t.un(`select 1 from journal where action = 'écriture' and objet = $1 and detail->>'cle' = $2`, id, b.cle)) return;
      await t.exec('insert into ecritures (chauffeur_id, type, montant, auteur_id, motif) values ($1, $2, $3, $4, $5)', id, b.type, b.montant, s.utilisateur_id, b.motif || (b.type === 'caisse' ? 'Dépôt au bureau' : 'Bonus'));
      await this.noter(t, s, 'écriture', id, b);
      t.apres(() => this.direct.versUtilisateur(id, 'chauffeur', { type: 'solde' }));
    });
  }

  // ------------------------------------------------------------------ Prix

  async prix(ville: string) {
    const v = await this.bd.un(`select id, nom, active, prix_base, km_inclus, prix_km_sup, supplement_nuit, nuit_debut, nuit_fin, ${lirePoint('centre', 'centre')} from villes where id = $1`, ville);
    if (!v) throw introuvable('Ville');
    const [villes, zones, tarifs] = await Promise.all([this.bd.tous('select id, nom, active from villes order by nom'),
      this.bd.tous(`select id, nom, rayon_m, ${lirePoint('centre', 'centre')} from zones where ville_id = $1 order by nom`, ville), this.bd.tous('select zone_a, zone_b, montant from tarifs where ville_id = $1', ville)]);
    return { ville: v, villes, zones, tarifs };
  }

  // ------------------------------------------------------------- Tableau de bord

  async tableau(jours: number) {
    const depuis = `(date_trunc('day', now() at time zone 'Africa/Brazzaville') - ($1::int - 1) * interval '1 day') at time zone 'Africa/Brazzaville'`;
    const [t, parJour, chauffeurs, refus] = await Promise.all([
      this.bd.un(`select count(*)::int as commandes, count(*) filter (where etat = 'payee')::int as payees, count(*) filter (where etat = 'annulee')::int as annulees, count(*) filter (where canal = 'telephone')::int as telephone,
          count(*) filter (where exists (select 1 from mission_evenements e where e.mission_id = m.id and e.etat = 'sans_chauffeur'))::int as sans_chauffeur,
          coalesce(sum(prix) filter (where etat = 'payee'), 0)::int as volume, coalesce(sum(commission) filter (where etat = 'payee'), 0)::int as commissions,
          (percentile_cont(0.5) within group (order by extract(epoch from acceptee_le - cree_le)) filter (where acceptee_le is not null))::int as acceptation_s,
          (percentile_cont(0.5) within group (order by extract(epoch from sur_place_le - acceptee_le)) filter (where sur_place_le is not null))::int as approche_s, round(avg(note), 1)::float as note
        from missions m where cree_le >= ${depuis}`, jours),
      this.bd.tous(`select to_char(j, 'YYYY-MM-DD') as jour, count(m.id)::int as commandes, count(m.id) filter (where m.etat = 'payee')::int as payees, coalesce(sum(m.commission) filter (where m.etat = 'payee'), 0)::int as commissions
        from generate_series(date_trunc('day', now() at time zone 'Africa/Brazzaville') - ($1::int - 1) * interval '1 day', date_trunc('day', now() at time zone 'Africa/Brazzaville'), interval '1 day') j
        left join missions m on date_trunc('day', m.cree_le at time zone 'Africa/Brazzaville') = j group by j order by j`, jours),
      this.bd.un(`select count(*) filter (where statut = 'valide')::int as valides, count(*) filter (where statut = 'a_verifier')::int as a_verifier, count(*) filter (where en_ligne)::int as en_ligne,
        count(*) filter (where statut = 'valide' and solde(utilisateur_id) < 500)::int as solde_bas from chauffeurs`),
      this.bd.tous(`select coalesce(nullif(motif, ''), 'Sans motif') as motif, annulee_par as par, count(*)::int as n from missions where etat = 'annulee' and cree_le >= ${depuis} group by 1, 2 order by n desc limit 6`, jours)]);
    return { ...t, par_jour: parJour, chauffeurs, annulations: refus };
  }
}

@Controller('console') @Acces('console')
export class ConsoleApi {
  constructor(private readonly b: Bureau, private readonly bd: Bd, private readonly missions: Missions, private readonly reglages: Reglages, private readonly direct: TempsReel, @Inject(CONFIG) private readonly config: Config) {}
  private moi = (s: Session) => ({ par: 'operateur' as const, id: s.utilisateur_id });

  @Get('courses') courses(@Query(new Forme(formeListe)) f: z.output<typeof formeListe>) { return this.b.courses(f); }
  @Post('courses') commander(@Moi() s: Session, @Body(new Forme(formeTel)) b: z.output<typeof formeTel>) { return this.b.commander(s, b); }
  @Get('courses/:id') course(@Param('id', ParseUUIDPipe) id: string) { return this.b.course(id); }
  @Get('courses/:id/candidats') candidats(@Param('id', ParseUUIDPipe) id: string) { return this.b.candidats(id); }
  @Post('courses/:id/annuler') @HttpCode(200) async annuler(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeMotif)) b: { motif: string }) { await this.missions.annuler(id, this.moi(s), b.motif); return this.b.course(id); }
  @Post('courses/:id/relancer') @HttpCode(200) async relancer(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { await this.missions.relancer(id, this.moi(s)); return this.b.course(id); }
  @Post('courses/:id/attribuer') @HttpCode(200) async attribuer(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeAttribuer)) b: { chauffeur_id: string }) { await this.missions.attribuerParOperateur(id, b.chauffeur_id, this.moi(s)); return this.b.course(id); }
  @Post('courses/:id/avancer') @HttpCode(200) async avancer(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeAvancer)) b: z.output<typeof formeAvancer>) {
    if (b.vers === 'payee') await this.missions.payer(id, this.moi(s), b.motif); else await this.missions.avancer(id, this.moi(s), b.vers, b.motif);
    return this.b.course(id);
  }
  @Post('courses/:id/litige') @HttpCode(200) async litige(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeMotif)) b: { motif: string }) { await this.missions.litige(id, this.moi(s), b.motif); return this.b.course(id); }
  @Post('courses/:id/regler') @HttpCode(200) async regler(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeRegler)) b: z.output<typeof formeRegler>) {
    if (b.issue === 'payee') await this.missions.payer(id, this.moi(s), b.motif); else await this.missions.annuler(id, this.moi(s), b.motif);
    return this.b.course(id);
  }
  @Get('clients/:telephone') async client(@Param('telephone', new Forme(telephoneCongo)) t: string) { return { client: (await this.b.client(t)) ?? null }; }

  @Get('chauffeurs') chauffeurs(@Query(new Forme(formeChauffeurs)) f: z.output<typeof formeChauffeurs>) { return this.b.chauffeurs(f); }
  @Get('chauffeurs/:id') chauffeur(@Param('id', ParseUUIDPipe) id: string) { return this.b.chauffeur(id); }
  @Post('chauffeurs/:id/statut') @HttpCode(200) async statut(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeStatut)) b: z.output<typeof formeStatut>) { await this.b.statut(s, id, b); return this.b.chauffeur(id); }
  @Post('chauffeurs/:id/pieces/:type') @HttpCode(200) async piece(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Param('type') type: string, @Body(new Forme(formePiece)) b: z.output<typeof formePiece>) { await this.b.piece(s, id, type, b); return this.b.chauffeur(id); }
  @Post('chauffeurs/:id/ecritures') @HttpCode(200) async ecriture(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeEcriture)) b: z.output<typeof formeEcriture>) { await this.b.ecriture(s, id, b); return this.b.chauffeur(id); }

  @Get('carte') async carte() {
    return { chauffeurs: await this.bd.tous(`select c.utilisateur_id as id, u.nom, v.plaque, ${lirePoint('c.point', 'point')}, c.position_le, (select m.numero from missions m where m.chauffeur_id = c.utilisateur_id and m.etat in ('acceptee', 'sur_place', 'en_route', 'arrivee')) as course
        from chauffeurs c join utilisateurs u on u.id = c.utilisateur_id left join vehicules v on v.chauffeur_id = c.utilisateur_id where c.point is not null and c.en_ligne`),
      courses: await this.bd.tous(`select id, numero, etat, depart_nom, ${lirePoint('depart_point', 'depart_point')} from missions where etat in ('recherche', 'sans_chauffeur', 'acceptee', 'sur_place')`) };
  }

  @Get('alertes') alertes() {
    return this.bd.tous(`select a.id, a.type, a.par, a.detail, a.cree_le, a.traitee_le, a.suite, a.mission_id, ${lirePoint('a.point', 'point')}, m.numero, m.etat, u.nom as auteur_nom, u.telephone as auteur_telephone, t.nom as traitee_par,
        p.nom as passager_nom, p.telephone as passager_telephone, c.nom as chauffeur_nom, c.telephone as chauffeur_telephone
      from alertes a left join missions m on m.id = a.mission_id left join utilisateurs u on u.id = a.auteur_id left join utilisateurs t on t.id = a.traitee_par left join utilisateurs p on p.id = m.passager_id left join utilisateurs c on c.id = m.chauffeur_id
      order by a.traitee_le is not null, a.type = 'sos' desc, a.cree_le desc limit 100`);
  }
  @Post('alertes/:id/traiter') @HttpCode(200) async traiter(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeSuite)) b: { suite: string }) {
    await this.bd.exec('update alertes set traitee_le = now(), traitee_par = $2, suite = $3 where id = $1 and traitee_le is null', id, s.utilisateur_id, b.suite);
    this.direct.versConsole({ type: 'alerte', id }); return { ok: true };
  }

  @Get('prix') prix(@Query('ville') v?: string) { return this.b.prix(v || this.config.VILLE_DEFAUT); }
  @Put('villes/:id') @Acces('admin') async ville(@Moi() s: Session, @Param('id') id: string, @Body(new Forme(formeVille)) b: z.output<typeof formeVille>) {
    const n = await this.bd.exec('update villes set active = $2, prix_base = $3, km_inclus = $4, prix_km_sup = $5, supplement_nuit = $6, nuit_debut = $7, nuit_fin = $8 where id = $1', id, b.active, b.prix_base, b.km_inclus, b.prix_km_sup, b.supplement_nuit, b.nuit_debut, b.nuit_fin);
    if (!n) throw introuvable('Ville');
    await this.b.noter(this.bd, s, 'prix ville', id, b); return this.b.prix(id);
  }
  @Post('zones') @Acces('admin') async zone(@Moi() s: Session, @Body(new Forme(formeZone)) b: z.output<typeof formeZone>) {
    try { await this.bd.exec(`insert into zones (ville_id, nom, centre, rayon_m) values ($1, $2, ${pointSql(3)}, $5)`, b.ville_id, b.nom, b.lon, b.lat, b.rayon_m); }
    catch (e) { if (doublon(e)) throw new ErreurMetier('doublon', 'Une zone porte déjà ce nom.'); throw e; }
    await this.b.noter(this.bd, s, 'zone ajoutée', b.nom, b); return this.b.prix(b.ville_id);
  }
  @Delete('zones/:id') @Acces('admin') async supprimerZone(@Moi() s: Session, @Param('id', ParseIntPipe) id: number) {
    const z_ = await this.bd.un<{ ville_id: string; nom: string }>('delete from zones where id = $1 returning ville_id, nom', id);
    if (!z_) throw introuvable('Zone');
    await this.b.noter(this.bd, s, 'zone supprimée', z_.nom); return this.b.prix(z_.ville_id);
  }
  @Put('tarifs') @Acces('admin') async tarif(@Moi() s: Session, @Body(new Forme(formeTarif)) b: z.output<typeof formeTarif>) {
    const [a, z_] = [Math.min(b.zone_a, b.zone_b), Math.max(b.zone_a, b.zone_b)];
    const v = await this.bd.un<{ ville_id: string }>('select a.ville_id from zones a join zones b on b.ville_id = a.ville_id where a.id = $1 and b.id = $2', a, z_);
    if (!v) throw introuvable('Zone');
    if (b.montant === null) await this.bd.exec('delete from tarifs where zone_a = $1 and zone_b = $2', a, z_);
    else await this.bd.exec('insert into tarifs (ville_id, zone_a, zone_b, montant) values ($1, $2, $3, $4) on conflict (zone_a, zone_b) do update set montant = $4', v.ville_id, a, z_, b.montant);
    await this.b.noter(this.bd, s, 'tarif', `${a}-${z_}`, b); return this.b.prix(v.ville_id);
  }

  @Get('reperes') reperes(@Query(new Forme(z.object({ ville: z.string().max(10).optional(), q: z.string().trim().max(60).default('') }))) f: { ville?: string; q: string }) {
    return this.bd.tous(`select id, nom, autres_noms, categorie, verifie, source, utilisations, ${lirePoint('point', 'point')} from reperes where ville_id = $1 and ($2 = '' or sans_accent(nom || ' ' || autres_noms) like '%' || sans_accent($2) || '%') order by nom limit 500`, f.ville || this.config.VILLE_DEFAUT, f.q);
  }
  @Post('reperes') ajouterRepere(@Body(new Forme(formeRepere)) b: z.output<typeof formeRepere>) {
    return this.bd.un(`insert into reperes (ville_id, nom, autres_noms, categorie, point, verifie) values ($1, $2, $3, $4, ${pointSql(5)}, $7) returning id`, b.ville_id, b.nom, b.autres_noms, b.categorie, b.lon, b.lat, b.verifie);
  }
  @Put('reperes/:id') async repere(@Param('id', ParseIntPipe) id: number, @Body(new Forme(formeRepere)) b: z.output<typeof formeRepere>) {
    if (!(await this.bd.exec(`update reperes set nom = $2, autres_noms = $3, categorie = $4, point = ${pointSql(5)}, verifie = $7 where id = $1`, id, b.nom, b.autres_noms, b.categorie, b.lon, b.lat, b.verifie))) throw introuvable('Repère');
    return { ok: true };
  }
  @Delete('reperes/:id') async supprimerRepere(@Moi() s: Session, @Param('id', ParseIntPipe) id: number) {
    const r = await this.bd.un<{ nom: string }>('delete from reperes where id = $1 returning nom', id);
    if (!r) throw introuvable('Repère');
    await this.b.noter(this.bd, s, 'repère supprimé', r.nom); return { ok: true };
  }

  @Get('reglages') lireReglages() { return this.bd.tous('select cle, valeur, minimum, maximum, libelle, unite from reglages order by cle'); }
  @Put('reglages') @Acces('admin') async ecrireReglages(@Moi() s: Session, @Body(new Forme(formeReglages)) b: Record<string, number>) {
    await this.bd.tx(async (t) => {
      for (const [cle, valeur] of Object.entries(b)) {
        const r = await t.un<{ libelle: string; minimum: number; maximum: number }>('select libelle, minimum, maximum from reglages where cle = $1', cle);
        if (!r) throw introuvable('Réglage');
        if (valeur < r.minimum || valeur > r.maximum) throw new ErreurMetier('reglage', `${r.libelle} : entre ${r.minimum} et ${r.maximum}.`, 400);
        await t.exec('update reglages set valeur = $2 where cle = $1', cle, valeur);
      }
      await this.b.noter(t, s, 'réglages', '', b);
    });
    this.reglages.oublier(); return this.lireReglages();
  }

  @Get('messages') messages() {
    return this.bd.tous(`select id, telephone, modele, texte, etat, canal, essais, erreur, cree_le, envoye_le, mission_id from messages where modele <> 'code_connexion' or etat <> 'attente' order by id desc limit 100`);
  }
  @Get('tableau') tableau(@Query(new Forme(z.object({ jours: z.coerce.number().int().min(1).max(90).default(7) }))) q: { jours: number }) { return this.b.tableau(q.jours); }

  @Get('equipe') @Acces('admin') equipe() { return this.bd.tous(`select u.id, u.nom, u.telephone, u.role_console as role, (select max(vue_le) from sessions s where s.utilisateur_id = u.id and s.application = 'console') as vue_le from utilisateurs u where role_console is not null order by nom`); }
  @Post('equipe') @Acces('admin') async membre(@Moi() s: Session, @Body(new Forme(formeMembre)) b: z.output<typeof formeMembre>) {
    if (b.telephone === s.telephone && b.role !== 'admin') throw new ErreurMetier('soi', 'Vous ne pouvez pas retirer vos propres droits.');
    await this.bd.exec(`insert into utilisateurs (telephone, nom, role_console) values ($1, $2, $3) on conflict (telephone) do update set nom = $2, role_console = $3`, b.telephone, b.nom, b.role);
    await this.b.noter(this.bd, s, 'équipe', b.telephone, { role: b.role }); return this.equipe();
  }
  @Delete('equipe/:id') @Acces('admin') async retirer(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) {
    if (id === s.utilisateur_id) throw new ErreurMetier('soi', 'Vous ne pouvez pas retirer vos propres droits.');
    await this.bd.exec('update utilisateurs set role_console = null where id = $1', id);
    await this.bd.exec(`delete from sessions where utilisateur_id = $1 and application = 'console'`, id);
    await this.b.noter(this.bd, s, 'équipe', id, { role: null }); return this.equipe();
  }
  @Get('journal') @Acces('admin') journal() { return this.bd.tous('select j.id, j.action, j.objet, j.detail, j.cree_le, u.nom from journal j join utilisateurs u on u.id = j.auteur_id order by j.id desc limit 200'); }
}
