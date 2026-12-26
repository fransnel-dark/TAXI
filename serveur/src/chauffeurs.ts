import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Bd, doublon, lirePoint, pointSql } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { ErreurMetier, Forme, introuvable } from './erreurs.js';
import { Fichiers } from './fichiers.js';
import { Missions } from './missions.js';
import { Paiements } from './paiements.js';
import { Acces, Moi, telephoneCongo, type Session } from './securite.js';
import { TempsReel } from './temps-reel.js';

export const TYPES_PIECES = ['permis', 'carte_grise', 'assurance', 'identite', 'photo_vehicule'] as const;
const A_DATE = new Set<string>(['permis', 'assurance']);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.').refine((d) => !Number.isNaN(Date.parse(d)), 'Date invalide.');

const formeDossier = z.object({
  nom: z.string().trim().min(2, 'Entrez votre nom.').max(60), ville_id: z.string().max(10),
  plaque: z.string().trim().min(3, 'Entrez la plaque.').max(20).transform((v) => v.toUpperCase().replace(/\s+/g, ' ')),
  modele: z.string().trim().min(2, 'Entrez le modèle de la voiture.').max(40), couleur: z.string().trim().min(2, 'Entrez la couleur.').max(20),
  numero_municipal: z.string().trim().max(20).default(''),
});
const formePosition = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), cap: z.number().nullish() });
const formeLigne = z.object({ en_ligne: z.boolean(), position: formePosition.nullish() });
const formeCode = z.object({ code: z.string().regex(/^\d{4}$/, 'Le code compte 4 chiffres.') });
const formeRemise = z.object({ code: z.string().regex(/^\d{4}$/, 'Le code compte 4 chiffres.').nullish() });
const formeMotif = z.object({ motif: z.string().trim().max(200).default('') });
const formeSos = z.object({ point: z.object({ lat: z.number(), lon: z.number() }).nullish() });
const formeRecharge = z.object({ operateur: z.enum(['mtn', 'airtel']), telephone: telephoneCongo, montant: z.number().int().min(100, 'Montant trop petit.').max(500_000, 'Montant trop grand.') });
type Position = z.output<typeof formePosition>;
const GRAND_MARCHE = { lat: -4.7868, lon: 11.8662 };

@Injectable()
export class Chauffeurs {
  private readonly dernieres = new Map<string, number>();
  private readonly tracees = new Map<string, number>();
  constructor(private readonly bd: Bd, private readonly missions: Missions, private readonly direct: TempsReel, @Inject(CONFIG) private readonly config: Config) {
    direct.surReception((s, m) => {
      if (s.application !== 'chauffeur' || m.type !== 'position') return;
      const p = formePosition.safeParse(m);
      if (p.success) void this.position(s.utilisateur_id, p.data).catch(() => undefined);
    });
  }

  async etat(id: string) {
    const c = (await this.bd.un(`select c.statut, c.motif, c.en_ligne, c.ville_id, u.nom, u.telephone, solde(c.utilisateur_id) as solde,
        v.plaque, v.modele, v.couleur, v.numero_municipal,
        (select coalesce(json_agg(json_build_object('type', type, 'statut', statut, 'motif', motif, 'expire_le', expire_le)), '[]') from pieces where chauffeur_id = c.utilisateur_id) as pieces,
        (select round(avg(note), 1)::float from missions where chauffeur_id = c.utilisateur_id) as note,
        (select json_build_object('courses', count(*), 'gains', coalesce(sum(prix - commission), 0)) from missions where chauffeur_id = c.utilisateur_id and etat = 'payee'
          and payee_le >= date_trunc('day', now() at time zone 'Africa/Brazzaville') at time zone 'Africa/Brazzaville') as aujourdhui
      from chauffeurs c join utilisateurs u on u.id = c.utilisateur_id left join vehicules v on v.chauffeur_id = c.utilisateur_id where c.utilisateur_id = $1`, id))!;
    const offre = await this.bd.un(`select o.id, o.duree_s, o.distance_m, o.expire_le, greatest(0, extract(epoch from o.expire_le - now()))::float as reste_s, m.type, m.depart_nom, m.depart_repere, ${lirePoint('m.depart_point', 'depart_point')},
        m.arrivee_nom, ${lirePoint('m.arrivee_point', 'arrivee_point')}, m.distance_m as course_m, m.prix, m.prix - m.commission as net, m.mode_paiement, m.contenu
      from offres o join missions m on m.id = o.mission_id where o.chauffeur_id = $1 and o.reponse = 'attente' and o.expire_le > now()`, id);
    const recharge = await this.bd.un(`select id, operateur, montant, etat, motif, cree_le from recharges where chauffeur_id = $1 and (etat = 'attente' or terminee_le > now() - interval '10 minutes') order by cree_le desc limit 1`, id);
    return { ...c, offre: offre ?? null, mission: await this.missions.pourChauffeur(id), recharge: recharge ?? null };
  }

  async dossier(id: string, d: z.output<typeof formeDossier>) {
    try {
      await this.bd.tx(async (t) => {
        const c = (await t.un<{ statut: string }>('select statut from chauffeurs where utilisateur_id = $1 for update', id))!;
        if (c.statut === 'valide' || c.statut === 'suspendu') throw new ErreurMetier('dossier', 'Votre dossier est déjà traité. Contactez le bureau pour le modifier.');
        if (!(await t.un('select 1 from villes where id = $1 and active', d.ville_id))) throw introuvable('Ville');
        await t.exec('update utilisateurs set nom = $2 where id = $1', id, d.nom);
        await t.exec(`insert into vehicules (chauffeur_id, plaque, modele, couleur, numero_municipal) values ($1, $2, $3, $4, $5)
          on conflict (chauffeur_id) do update set plaque = $2, modele = $3, couleur = $4, numero_municipal = $5`, id, d.plaque, d.modele, d.couleur, d.numero_municipal);
        await t.exec('update chauffeurs set ville_id = $2 where utilisateur_id = $1', id, d.ville_id);
      });
    } catch (e) {
      if (doublon(e) === 'vehicules_plaque_key') throw new ErreurMetier('plaque', 'Cette plaque est déjà enregistrée. Contactez le bureau.');
      throw e;
    }
    await this.verifierComplet(id);
  }

  async piece(id: string, type: string, fichier: string, expire: string | null) {
    if (A_DATE.has(type) && !expire) throw new ErreurMetier('date', 'Indiquez la date d’expiration.', 400);
    if (expire && expire < new Date().toISOString().slice(0, 10)) throw new ErreurMetier('date', 'Ce document est déjà expiré.', 400);
    await this.bd.exec(`insert into pieces (chauffeur_id, type, fichier_id, expire_le) values ($1, $2, $3, $4)
      on conflict (chauffeur_id, type) do update set fichier_id = $3, expire_le = $4, statut = 'recue', motif = '', cree_le = now()`, id, type, fichier, expire);
    await this.verifierComplet(id);
  }

  /** Quand tout est envoyé, le dossier passe de lui-même dans la file de l'opérateur. */
  private async verifierComplet(id: string) {
    const n = await this.bd.exec(`update chauffeurs c set statut = 'a_verifier' where utilisateur_id = $1 and statut = 'incomplet'
      and exists (select 1 from vehicules where chauffeur_id = $1) and (select count(*) from pieces where chauffeur_id = $1 and statut <> 'refusee') = $2`, id, TYPES_PIECES.length);
    if (n) this.direct.versConsole({ type: 'profil' });
  }

  /** En démonstration, un testeur éloigné conduit depuis le Grand Marché de Pointe-Noire : sinon aucune course ne lui parviendrait. */
  private situer(p: Position): Position {
    return this.config.demo && Math.hypot(p.lat - GRAND_MARCHE.lat, p.lon - GRAND_MARCHE.lon) > .4 ? GRAND_MARCHE : p;
  }

  async ligne(id: string, en: boolean, recue?: Position | null) {
    if (!en) {
      await this.bd.exec('update chauffeurs set en_ligne = false where utilisateur_id = $1', id);
      const o = await this.bd.un<{ id: string }>(`select id from offres where chauffeur_id = $1 and reponse = 'attente'`, id);
      if (o) await this.missions.refuserOffre(id, o.id);
      return;
    }
    const c = (await this.bd.un<{ statut: string; solde: number; expiree: string | null }>(`select statut, solde(utilisateur_id) as solde,
      (select type from pieces where chauffeur_id = utilisateur_id and expire_le < current_date limit 1) as expiree from chauffeurs where utilisateur_id = $1`, id))!;
    if (c.statut !== 'valide') throw new ErreurMetier('dossier', 'Votre dossier doit d’abord être validé.');
    if (c.expiree) throw new ErreurMetier('piece_expiree', c.expiree === 'permis' ? 'Votre permis a expiré. Passez au bureau.' : 'Un de vos documents a expiré. Passez au bureau.');
    if (c.solde <= 0) throw new ErreurMetier('solde', 'Votre solde est vide. Rechargez pour recevoir des courses.');
    if (!recue) throw new ErreurMetier('position', 'Activez la localisation du téléphone pour recevoir des courses.', 400);
    const p = this.situer(recue);
    await this.bd.exec(`update chauffeurs set en_ligne = true, libre_depuis = now(), point = ${pointSql(2)}, cap = $4, position_le = now() where utilisateur_id = $1`, id, p.lon, p.lat, p.cap ?? null);
  }

  async position(id: string, recue: Position) {
    const p = this.situer(recue);
    const t = Date.now();
    if (t - (this.dernieres.get(id) ?? 0) < 1500) return;
    this.dernieres.set(id, t);
    await this.bd.exec(`update chauffeurs set point = ${pointSql(2)}, cap = $4, position_le = now() where utilisateur_id = $1`, id, p.lon, p.lat, p.cap ?? null);
    const m = await this.bd.un<{ id: string; etat: string; passager_id: string }>(`select id, etat, passager_id from missions where chauffeur_id = $1 and etat in ('acceptee', 'sur_place', 'en_route')`, id);
    if (!m) return;
    this.direct.versUtilisateur(m.passager_id, 'passager', { type: 'position', mission_id: m.id, lat: p.lat, lon: p.lon, cap: p.cap ?? null });
    if (m.etat === 'en_route' && t - (this.tracees.get(id) ?? 0) > 10_000) {
      this.tracees.set(id, t);
      await this.bd.exec(`insert into traces (mission_id, point) values ($1, ${pointSql(2)})`, m.id, p.lon, p.lat);
    }
  }

  ecritures(id: string) {
    return this.bd.tous(`select id, type, montant, motif, cree_le from ecritures where chauffeur_id = $1 order by id desc limit 100`, id);
  }
}

@Controller('chauffeur') @Acces('chauffeur')
export class ChauffeursApi {
  constructor(private readonly c: Chauffeurs, private readonly missions: Missions, private readonly paiements: Paiements, private readonly fichiers: Fichiers) {}
  private moi = (s: Session) => ({ par: 'chauffeur' as const, id: s.utilisateur_id });

  @Get('etat') etat(@Moi() s: Session) { return this.c.etat(s.utilisateur_id); }
  @Put('dossier') async dossier(@Moi() s: Session, @Body(new Forme(formeDossier)) b: z.output<typeof formeDossier>) { await this.c.dossier(s.utilisateur_id, b); return this.c.etat(s.utilisateur_id); }
  @Post('pieces/:type') @HttpCode(200)
  async piece(@Moi() s: Session, @Param('type', new Forme(z.enum(TYPES_PIECES))) type: string, @Query(new Forme(z.object({ expire_le: date.optional() }))) q: { expire_le?: string }, @Req() r: Request) {
    const f = await this.fichiers.enregistrer(s.utilisateur_id, 'piece', r.body);
    await this.c.piece(s.utilisateur_id, type, f, q.expire_le ?? null);
    return this.c.etat(s.utilisateur_id);
  }
  @Post('ligne') @HttpCode(200) async ligne(@Moi() s: Session, @Body(new Forme(formeLigne)) b: z.output<typeof formeLigne>) { await this.c.ligne(s.utilisateur_id, b.en_ligne, b.position); return this.c.etat(s.utilisateur_id); }
  @Post('position') @HttpCode(200) async position(@Moi() s: Session, @Body(new Forme(formePosition)) b: Position) { await this.c.position(s.utilisateur_id, b); return { ok: true }; }

  @Post('offres/:id/accepter') @HttpCode(200) async accepter(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { await this.missions.accepterOffre(s.utilisateur_id, id); return this.c.etat(s.utilisateur_id); }
  @Post('offres/:id/refuser') @HttpCode(200) async refuser(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { await this.missions.refuserOffre(s.utilisateur_id, id); return this.c.etat(s.utilisateur_id); }

  @Get('missions') liste(@Moi() s: Session) { return this.missions.listeChauffeur(s.utilisateur_id); }
  @Post('missions/:id/sur-place') @HttpCode(200) async surPlace(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { await this.missions.surPlace(id, s.utilisateur_id); return this.c.etat(s.utilisateur_id); }
  @Post('missions/:id/demarrer') @HttpCode(200) async demarrer(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeCode)) b: { code: string }) { await this.missions.demarrer(id, s.utilisateur_id, b.code); return this.c.etat(s.utilisateur_id); }
  @Post('missions/:id/arriver') @HttpCode(200) async arriver(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeRemise)) b: { code?: string | null }) { await this.missions.arriver(id, s.utilisateur_id, b.code ?? undefined); return this.c.etat(s.utilisateur_id); }
  @Post('missions/:id/payee') @HttpCode(200) async payee(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { await this.missions.payer(id, this.moi(s)); return this.c.etat(s.utilisateur_id); }
  @Post('missions/:id/rendre') @HttpCode(200) async rendre(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeMotif)) b: { motif: string }) { await this.missions.rendre(id, this.moi(s), b.motif); return this.c.etat(s.utilisateur_id); }
  @Post('missions/:id/absent') @HttpCode(200) async absent(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { await this.missions.passagerAbsent(id, s.utilisateur_id); return this.c.etat(s.utilisateur_id); }
  @Post('missions/:id/litige') @HttpCode(200) async litige(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeMotif)) b: { motif: string }) { await this.missions.litige(id, this.moi(s), b.motif); return this.c.etat(s.utilisateur_id); }
  @Post('missions/:id/sos') @HttpCode(200) async sos(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeSos)) b: z.output<typeof formeSos>) { await this.missions.sos(id, this.moi(s), b.point ?? null); return { ok: true }; }

  @Get('ecritures') ecritures(@Moi() s: Session) { return this.c.ecritures(s.utilisateur_id); }
  @Post('recharges') recharger(@Moi() s: Session, @Body(new Forme(formeRecharge)) b: z.output<typeof formeRecharge>) { return this.paiements.recharger(s.utilisateur_id, b); }
  @Get('recharges/:id') async recharge(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { const r = await this.paiements.lire(s.utilisateur_id, id); if (!r) throw introuvable('Recharge'); return r; }
}
