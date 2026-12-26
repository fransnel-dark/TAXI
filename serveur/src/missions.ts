import { Injectable, Inject } from '@nestjs/common';
import { z } from 'zod';
import { Bd, doublon, lirePoint, pointSql, type Point, type Requetes, type Tx } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { ErreurMetier, interdit, introuvable } from './erreurs.js';
import { Itineraires } from './itineraires.js';
import { Messages } from './messages.js';
import { Reglages } from './reglages.js';
import { codeChiffres, jeton, memesTextes, telephoneCongo } from './securite.js';
import { TempsReel } from './temps-reel.js';

export type Etat = 'recherche' | 'sans_chauffeur' | 'acceptee' | 'sur_place' | 'en_route' | 'arrivee' | 'payee' | 'litige' | 'annulee';
export type Acteur = 'passager' | 'chauffeur' | 'operateur' | 'systeme';
export interface Auteur { par: Acteur; id: string | null }

export interface Mission {
  id: string; numero: number; type: 'course' | 'colis'; canal: 'appli' | 'telephone'; ville_id: string; etat: Etat;
  passager_id: string; createur_id: string; chauffeur_id: string | null; depart_nom: string; arrivee_nom: string;
  prix: number; commission: number; mode_paiement: string; code_depart: string; code_essais: number; code_remise: string | null;
  tour: number; recherche_le: Date; sur_place_le: Date | null; jeton_suivi: string; voix_id: string | null;
  destinataire_nom: string; destinataire_telephone: string | null; payee_le: Date | null; note: number | null;
}

/** Toutes les transitions possibles, et qui peut les demander. Ce qui n'est pas ici est refusé. */
const TRANSITIONS: Record<Etat, Partial<Record<Etat, Acteur[]>>> = {
  recherche: { acceptee: ['chauffeur', 'operateur'], sans_chauffeur: ['systeme'], annulee: ['passager', 'operateur'] },
  sans_chauffeur: { recherche: ['passager', 'operateur'], acceptee: ['operateur'], annulee: ['passager', 'operateur'] },
  acceptee: { sur_place: ['chauffeur'], recherche: ['chauffeur', 'operateur'], annulee: ['passager', 'operateur'] },
  sur_place: { en_route: ['chauffeur', 'operateur'], recherche: ['chauffeur', 'operateur'], annulee: ['passager', 'chauffeur', 'operateur'] },
  en_route: { arrivee: ['chauffeur', 'operateur'], litige: ['passager', 'chauffeur', 'operateur'] },
  arrivee: { payee: ['chauffeur', 'operateur'], litige: ['passager', 'chauffeur', 'operateur'] },
  litige: { payee: ['operateur'], annulee: ['operateur'] },
  payee: {}, annulee: {},
};
export const EN_COURS: Etat[] = ['acceptee', 'sur_place', 'en_route', 'arrivee'];
const NOMS: Record<Etat, string> = { recherche: 'en recherche', sans_chauffeur: 'sans chauffeur', acceptee: 'acceptée', sur_place: 'au point de départ',
  en_route: 'en route', arrivee: 'arrivée', payee: 'payée', litige: 'en litige', annulee: 'annulée' };
const HEURE: Partial<Record<Etat, string>> = { acceptee: 'acceptee_le', sur_place: 'sur_place_le', en_route: 'demarree_le', arrivee: 'arrivee_le', payee: 'payee_le', annulee: 'annulee_le' };

export const formeCommande = z.object({
  devis_id: z.uuid(), mode_paiement: z.enum(['especes', 'mtn', 'airtel']).default('especes'),
  depart_repere: z.string().trim().max(200).default(''), voix_id: z.uuid().nullish(),
  cle: z.string().min(8).max(80),
  colis: z.object({ contenu: z.string().trim().min(2, 'Décrivez le colis.').max(120), destinataire_nom: z.string().trim().min(2, 'Indiquez qui reçoit le colis.').max(60), destinataire_telephone: telephoneCongo }).nullish(),
});
export type Commande = z.output<typeof formeCommande>;

@Injectable()
export class Missions {
  constructor(private readonly bd: Bd, private readonly reglages: Reglages, private readonly messages: Messages,
    private readonly direct: TempsReel, private readonly itineraires: Itineraires, @Inject(CONFIG) private readonly config: Config) {}

  // ---------------------------------------------------------------- Création

  async commander(c: Commande, qui: { passager_id: string; createur_id: string; canal: 'appli' | 'telephone' }): Promise<string> {
    const deja = await this.bd.un<{ id: string }>('select id from missions where createur_id = $1 and cle_idempotence = $2', qui.createur_id, c.cle);
    if (deja) return deja.id;
    const g = await this.reglages.valeurs();
    if (c.colis && !g.colis_actif) throw new ErreurMetier('colis_ferme', 'La livraison de colis n’est pas encore ouverte.');
    try {
      return await this.bd.tx(async (t) => {
        const d = await t.un('select *, expire_le < now() as expire from devis where id = $1 and demandeur_id = $2', c.devis_id, qui.createur_id);
        if (!d) throw introuvable('Prix');
        if (d.expire) throw new ErreurMetier('devis_expire', 'Ce prix a expiré. Redemandez le prix.');
        if (c.voix_id && !(await t.un(`select 1 from fichiers where id = $1 and proprietaire_id = $2 and nature = 'voix'`, c.voix_id, qui.createur_id))) throw introuvable('Message vocal');
        const m = (await t.un<{ id: string }>(`insert into missions (type, canal, ville_id, passager_id, createur_id, depart_nom, depart_point, depart_repere, voix_id, arrivee_nom, arrivee_point,
            distance_m, duree_s, prix, taux_commission, commission, mode_paiement, code_depart, cle_idempotence, jeton_suivi, contenu, destinataire_nom, destinataire_telephone, code_remise)
          select $2, $3, ville_id, $4, $5, depart_nom, depart_point, $6, $7, arrivee_nom, arrivee_point, distance_m, duree_s, montant, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
          from devis where id = $1 returning id`,
          c.devis_id, c.colis ? 'colis' : 'course', qui.canal, qui.passager_id, qui.createur_id, c.depart_repere, c.voix_id ?? null, g.taux_commission,
          Math.round((d.montant * g.taux_commission) / 100), c.mode_paiement, codeChiffres(4), c.cle, jeton(16),
          c.colis?.contenu ?? '', c.colis?.destinataire_nom ?? '', c.colis?.destinataire_telephone ?? null, c.colis ? codeChiffres(4) : null))!;
        await t.exec('update reperes set utilisations = utilisations + 1 where ville_id = $1 and nom in ($2, $3)', d.ville_id, d.depart_nom, d.arrivee_nom);
        await this.noter_(t, m.id, 'recherche', { par: qui.canal === 'telephone' ? 'operateur' : 'passager', id: qui.createur_id }, '');
        t.apres(() => { this.direct.versConsole({ type: 'courses' }); });
        return m.id;
      });
    } catch (e) {
      const d = doublon(e);
      if (d === 'une_course_par_passager') throw new ErreurMetier('course_en_cours', qui.canal === 'telephone' ? 'Ce client a déjà une course en cours.' : 'Vous avez déjà une course en cours.');
      if (d === 'missions_createur_id_cle_idempotence_key') return (await this.bd.un<{ id: string }>('select id from missions where createur_id = $1 and cle_idempotence = $2', qui.createur_id, c.cle))!.id;
      throw e;
    }
  }

  // ------------------------------------------------------ Changement d'état

  private noter_(t: Requetes, id: string, etat: Etat, a: Auteur, detail: string) {
    return t.exec('insert into mission_evenements (mission_id, etat, par, auteur_id, detail) values ($1, $2, $3, $4, $5)', id, etat, a.par, a.id, detail);
  }

  async verrouiller(t: Tx, id: string): Promise<Mission> {
    const m = await t.un<Mission>('select * from missions where id = $1 for update', id);
    if (!m) throw introuvable('Course');
    return m;
  }

  /** Seul endroit du serveur où l'état d'une course change. */
  async changer(t: Tx, m: Mission, vers: Etat, a: Auteur, o: { detail?: string; champs?: Record<string, unknown> } = {}) {
    if (!TRANSITIONS[m.etat][vers]?.includes(a.par))
      throw new ErreurMetier('etat', `Impossible : la course est ${NOMS[m.etat]}.`);
    const champs: Record<string, unknown> = { ...o.champs };
    if (vers === 'annulee') { champs.annulee_par = a.par; champs.motif = o.detail ?? ''; }
    const cles = Object.keys(champs), heure = HEURE[vers];
    await t.exec(`update missions set etat = $2${heure ? `, ${heure} = now()` : ''}${cles.map((c, i) => `, ${c} = $${i + 3}`).join('')} where id = $1`, m.id, vers, ...Object.values(champs));
    await this.noter_(t, m.id, vers, a, o.detail ?? '');
    const ancien = m.chauffeur_id, nouveau = 'chauffeur_id' in champs ? (champs.chauffeur_id as string | null) : m.chauffeur_id;
    if (vers !== 'recherche' && m.etat === 'recherche') await this.retirerOffre(t, m.id);
    if (vers === 'payee') await this.prelever(t, { ...m, chauffeur_id: nouveau });
    if (ancien && !EN_COURS.includes(vers)) await t.exec('update chauffeurs set libre_depuis = now() where utilisateur_id = $1', ancien);
    t.apres(() => {
      this.direct.versUtilisateur(m.passager_id, 'passager', { type: 'mission', id: m.id, etat: vers });
      for (const c of new Set([ancien, nouveau])) this.direct.versUtilisateur(c, 'chauffeur', { type: 'mission', id: m.id, etat: vers });
      this.direct.versConsole({ type: 'mission', id: m.id, etat: vers });
    });
    Object.assign(m, champs, { etat: vers });
  }

  private async retirerOffre(t: Tx, missionId: string) {
    const o = await t.un<{ chauffeur_id: string }>(`update offres set reponse = 'retiree', repondue_le = now() where mission_id = $1 and reponse = 'attente' returning chauffeur_id`, missionId);
    if (o) t.apres(() => this.direct.versUtilisateur(o.chauffeur_id, 'chauffeur', { type: 'offre', id: null }));
  }

  private async prelever(t: Tx, m: Mission) {
    if (m.commission > 0) await t.exec(`insert into ecritures (chauffeur_id, type, montant, mission_id, motif) values ($1, 'commission', $2, $3, $4)`, m.chauffeur_id, -m.commission, m.id, `Course n° ${m.numero}`);
    t.apres(() => this.direct.versUtilisateur(m.chauffeur_id, 'chauffeur', { type: 'solde' }));
  }

  async alerter(t: Tx, a: { type: 'sos' | 'code_bloque' | 'sans_chauffeur' | 'litige'; mission_id: string; auteur_id?: string | null; par?: Acteur; detail?: string; point?: Point | null }) {
    const { id } = (await t.un<{ id: string }>(`insert into alertes (type, mission_id, auteur_id, par, detail, point) values ($1, $2, $3, $4, $5, ${pointSql(6)}) returning id`,
      a.type, a.mission_id, a.auteur_id ?? null, a.par ?? 'systeme', a.detail ?? '', a.point?.lon ?? null, a.point?.lat ?? null))!;
    t.apres(() => this.direct.versConsole({ type: 'alerte', id }));
  }

  // ---------------------------------------------------------- Attribution

  /** Donne la course à un chauffeur : après son accord, ou par décision de l'opérateur. */
  async attribuer(t: Tx, m: Mission, chauffeurId: string, a: Auteur, attente: { duree_s: number } | null) {
    const c = await t.un<{ statut: string; solde: number; nom: string; telephone: string; modele: string; couleur: string; plaque: string; occupe: boolean }>(
      `select c.statut, solde(c.utilisateur_id) as solde, u.nom, u.telephone, v.modele, v.couleur, v.plaque,
         exists (select 1 from missions x where x.chauffeur_id = c.utilisateur_id and x.etat in ('acceptee', 'sur_place', 'en_route', 'arrivee')) as occupe
       from chauffeurs c join utilisateurs u on u.id = c.utilisateur_id left join vehicules v on v.chauffeur_id = c.utilisateur_id
       where c.utilisateur_id = $1 for update of c`, chauffeurId);
    if (!c) throw introuvable('Chauffeur');
    if (c.statut !== 'valide') throw new ErreurMetier('chauffeur', 'Ce chauffeur n’est pas validé.');
    if (c.occupe) throw new ErreurMetier('chauffeur', 'Ce chauffeur a déjà une course.');
    if (c.solde < m.commission) throw new ErreurMetier('solde', 'Le solde ne couvre pas la commission de cette course.');
    await this.changer(t, m, 'acceptee', a, { champs: { chauffeur_id: chauffeurId, attente_estimee_s: attente?.duree_s ?? null } });
    // Le chauffeur choisi avait peut-être une autre course proposée à l'écran.
    const autre = await t.un(`update offres set reponse = 'retiree', repondue_le = now() where chauffeur_id = $1 and reponse = 'attente' returning id`, chauffeurId);
    if (autre) t.apres(() => this.direct.versUtilisateur(chauffeurId, 'chauffeur', { type: 'offre', id: null }));
    const p = (await t.un<{ telephone: string }>('select telephone from utilisateurs where id = $1', m.passager_id))!;
    const suivi = `${this.config.URL_PUBLIQUE}/suivi/${m.jeton_suivi}`, voiture = `${c.modele} ${c.couleur}, plaque ${c.plaque}`;
    if (m.canal === 'telephone') await this.messages.ecrire(t, { telephone: p.telephone, modele: 'taxi_en_route', mission_id: m.id, minutes: 15, parametres: [c.nom, voiture, c.telephone, m.code_depart, suivi],
      texte: `Nazoya : ${c.nom} arrive (${voiture}), tél. ${c.telephone}. Code à donner au chauffeur : ${m.code_depart}. Suivre : ${suivi}` });
  }

  async accepterOffre(chauffeurId: string, offreId: string) {
    const o0 = await this.bd.un<{ mission_id: string }>('select mission_id from offres where id = $1 and chauffeur_id = $2', offreId, chauffeurId);
    if (!o0) throw introuvable('Proposition');
    try {
      await this.bd.tx(async (t) => {
        const m = await this.verrouiller(t, o0.mission_id);
        const o = (await t.un<{ reponse: string; duree_s: number; expiree: boolean }>('select reponse, duree_s, expire_le < now() as expiree from offres where id = $1 for update', offreId))!;
        if (o.reponse === 'acceptee' && m.chauffeur_id === chauffeurId) return; // réponse perdue par le réseau, renvoyée par l'appli
        if (o.reponse !== 'attente' || o.expiree || m.etat !== 'recherche') throw new ErreurMetier('offre_finie', 'Trop tard : cette course n’est plus proposée.');
        await t.exec(`update offres set reponse = 'acceptee', repondue_le = now() where id = $1`, offreId);
        await this.attribuer(t, m, chauffeurId, { par: 'chauffeur', id: chauffeurId }, o);
      });
    } catch (e) {
      if (doublon(e) === 'une_course_par_chauffeur') throw new ErreurMetier('chauffeur', 'Vous avez déjà une course en cours.');
      throw e;
    }
  }

  async refuserOffre(chauffeurId: string, offreId: string) {
    const n = await this.bd.exec(`update offres set reponse = 'refusee', repondue_le = now() where id = $1 and chauffeur_id = $2 and reponse = 'attente'`, offreId, chauffeurId);
    if (n) this.direct.versUtilisateur(chauffeurId, 'chauffeur', { type: 'offre', id: null });
  }

  // ------------------------------------------------------ Gestes du chauffeur

  private async deChauffeur(t: Tx, id: string, chauffeurId: string) {
    const m = await this.verrouiller(t, id);
    if (m.chauffeur_id !== chauffeurId) throw introuvable('Course');
    return m;
  }

  surPlace(id: string, chauffeurId: string) {
    return this.bd.tx(async (t) => {
      const m = await this.deChauffeur(t, id, chauffeurId);
      if (m.etat === 'sur_place') return;
      await this.changer(t, m, 'sur_place', { par: 'chauffeur', id: chauffeurId });
      const x = (await t.un<{ telephone: string; plaque: string; modele: string }>(`select u.telephone, v.plaque, v.modele from utilisateurs u, vehicules v where u.id = $1 and v.chauffeur_id = $2`, m.passager_id, chauffeurId))!;
      await this.messages.ecrire(t, { telephone: x.telephone, modele: 'taxi_sur_place', mission_id: m.id, minutes: 10, parametres: [`${x.modele}, plaque ${x.plaque}`, m.depart_nom, m.code_depart],
        texte: `Nazoya : votre taxi est là (${x.modele}, plaque ${x.plaque}), ${m.depart_nom}. Code à donner au chauffeur : ${m.code_depart}.` });
    });
  }

  /** Rend `faux` avec le nombre d'essais restants, sans jamais donner le code au chauffeur. */
  private async verifierCode(t: Tx, m: Mission, attendu: string, recu: string): Promise<number | null> {
    if (m.code_essais >= 5) throw new ErreurMetier('code_bloque', 'Trop de codes faux. L’opérateur est prévenu, attendez son appel.');
    if (memesTextes(attendu, recu)) { await t.exec('update missions set code_essais = 0 where id = $1', m.id); return null; }
    const essais = m.code_essais + 1;
    await t.exec('update missions set code_essais = $2 where id = $1', m.id, essais);
    if (essais === 5) await this.alerter(t, { type: 'code_bloque', mission_id: m.id, auteur_id: m.chauffeur_id, par: 'chauffeur', detail: 'Cinq codes faux de suite.' });
    return 5 - essais;
  }
  private codeFaux(reste: number) {
    return reste > 0 ? new ErreurMetier('code_faux', `Ce n’est pas le bon code. Il reste ${reste} essai${reste > 1 ? 's' : ''}.`, 422)
      : new ErreurMetier('code_bloque', 'Trop de codes faux. L’opérateur est prévenu, attendez son appel.');
  }

  async demarrer(id: string, chauffeurId: string, code: string) {
    // L'essai raté doit rester compté : l'erreur est levée après la transaction.
    const reste = await this.bd.tx(async (t) => {
      const m = await this.deChauffeur(t, id, chauffeurId);
      if (m.etat === 'en_route') return null;
      if (m.etat !== 'sur_place') throw new ErreurMetier('etat', 'Signalez d’abord que vous êtes au point de départ.');
      const r = await this.verifierCode(t, m, m.code_depart, code);
      if (r === null) { await this.changer(t, m, 'en_route', { par: 'chauffeur', id: chauffeurId }); await this.prevenirDestinataire(t, m); }
      return r;
    });
    if (reste !== null) throw this.codeFaux(reste);
  }

  async prevenirDestinataire(t: Tx, m: Mission) {
    if (m.type !== 'colis' || !m.destinataire_telephone) return;
    const suivi = `${this.config.URL_PUBLIQUE}/suivi/${m.jeton_suivi}`;
    await this.messages.ecrire(t, { telephone: m.destinataire_telephone, modele: 'colis_en_route', mission_id: m.id, minutes: 30, parametres: [m.destinataire_nom, m.code_remise!, suivi],
      texte: `Nazoya : ${m.destinataire_nom}, un colis arrive pour vous. Donnez le code ${m.code_remise} au chauffeur seulement quand vous avez le colis en main. Suivre : ${suivi}` });
  }

  async arriver(id: string, chauffeurId: string, code?: string) {
    const reste = await this.bd.tx(async (t) => {
      const m = await this.deChauffeur(t, id, chauffeurId);
      if (m.etat === 'arrivee') return null;
      if (m.type === 'colis' && m.etat === 'en_route') {
        const r = await this.verifierCode(t, m, m.code_remise!, code ?? '');
        if (r !== null) return r;
      }
      await this.changer(t, m, 'arrivee', { par: 'chauffeur', id: chauffeurId });
      return null;
    });
    if (reste !== null) throw this.codeFaux(reste);
  }

  payer(id: string, a: Auteur, detail = '') {
    return this.bd.tx(async (t) => {
      const m = a.par === 'chauffeur' ? await this.deChauffeur(t, id, a.id!) : await this.verrouiller(t, id);
      if (m.etat === 'payee') return;
      await this.changer(t, m, 'payee', a, { detail });
      if (m.canal === 'telephone') {
        const { telephone } = (await t.un<{ telephone: string }>('select telephone from utilisateurs where id = $1', m.passager_id))!;
        await this.messages.ecrire(t, { telephone, modele: 'course_payee', mission_id: m.id, minutes: 60, parametres: [String(m.numero), m.arrivee_nom, `${m.prix} F`],
          texte: `Nazoya : course n° ${m.numero} vers ${m.arrivee_nom} terminée, ${m.prix} F payés. Merci.` });
      }
    });
  }

  /** Le chauffeur renonce, ou l'opérateur retire la course : on cherche quelqu'un d'autre. */
  rendre(id: string, a: Auteur, motif: string) {
    return this.bd.tx(async (t) => {
      const m = a.par === 'chauffeur' ? await this.deChauffeur(t, id, a.id!) : await this.verrouiller(t, id);
      await this.relancer_(t, m, a, motif);
    });
  }

  private async relancer_(t: Tx, m: Mission, a: Auteur, detail: string) {
    // Le code change : l'ancien a pu être donné au chauffeur qui part.
    await this.changer(t, m, 'recherche', a, { detail, champs: { chauffeur_id: null, tour: m.tour + 1, recherche_le: new Date(), attente_estimee_s: null, sur_place_le: null, acceptee_le: null,
      code_depart: codeChiffres(4), code_essais: 0 } });
  }

  async passagerAbsent(id: string, chauffeurId: string) {
    const g = await this.reglages.valeurs();
    await this.bd.tx(async (t) => {
      const m = await this.deChauffeur(t, id, chauffeurId);
      const attendu = m.sur_place_le ? (Date.now() - m.sur_place_le.getTime()) / 1000 : 0;
      if (m.etat === 'sur_place' && attendu < g.attente_passager)
        throw new ErreurMetier('patience', `Attendez encore ${Math.ceil((g.attente_passager - attendu) / 60)} min avant de signaler l’absence. Appelez le passager.`);
      await this.changer(t, m, 'annulee', { par: 'chauffeur', id: chauffeurId }, { detail: 'Passager absent' });
    });
  }

  // -------------------------------------------------------- Autres gestes

  private async dePassager(t: Tx, id: string, passagerId: string) {
    const m = await this.verrouiller(t, id);
    if (m.passager_id !== passagerId) throw introuvable('Course');
    return m;
  }
  annuler(id: string, a: Auteur, motif: string) {
    return this.bd.tx(async (t) => {
      const m = a.par === 'passager' ? await this.dePassager(t, id, a.id!) : await this.verrouiller(t, id);
      if (m.etat === 'annulee') return;
      await this.changer(t, m, 'annulee', a, { detail: motif });
    });
  }
  relancer(id: string, a: Auteur) {
    return this.bd.tx(async (t) => {
      const m = a.par === 'passager' ? await this.dePassager(t, id, a.id!) : await this.verrouiller(t, id);
      if (m.etat === 'recherche') return;
      await this.relancer_(t, m, a, 'Nouvelle recherche');
    });
  }
  noter(id: string, passagerId: string, note: number, commentaire: string) {
    return this.bd.tx(async (t) => {
      const m = await this.dePassager(t, id, passagerId);
      if (m.etat !== 'payee') throw new ErreurMetier('etat', 'Vous pourrez noter la course une fois payée.');
      if (m.note) throw new ErreurMetier('deja_note', 'Vous avez déjà noté cette course.');
      if (Date.now() - m.payee_le!.getTime() > 7 * 86_400_000) throw new ErreurMetier('trop_tard', 'Cette course est trop ancienne pour être notée.');
      await t.exec('update missions set note = $2, commentaire = $3 where id = $1', id, note, commentaire);
    });
  }
  sos(id: string, a: Auteur, point: Point | null) {
    return this.bd.tx(async (t) => {
      const m = await this.verrouiller(t, id);
      if (a.id !== (a.par === 'passager' ? m.passager_id : m.chauffeur_id)) throw introuvable('Course');
      if (![...EN_COURS, 'litige'].includes(m.etat)) throw new ErreurMetier('etat', 'Cette course est terminée. Appelez l’assistance.');
      await this.alerter(t, { type: 'sos', mission_id: id, auteur_id: a.id, par: a.par, point, detail: `Alerte envoyée par le ${a.par}.` });
    });
  }
  litige(id: string, a: Auteur, motif: string) {
    return this.bd.tx(async (t) => {
      const m = await this.verrouiller(t, id);
      if (a.par === 'passager' ? m.passager_id !== a.id : a.par === 'chauffeur' && m.chauffeur_id !== a.id) throw introuvable('Course');
      if (m.etat === 'litige') return;
      await this.changer(t, m, 'litige', a, { detail: motif, champs: { motif } });
      await this.alerter(t, { type: 'litige', mission_id: id, auteur_id: a.id, par: a.par, detail: motif });
    });
  }

  // ------------------------------------------------------ Gestes de l'opérateur

  async attribuerParOperateur(id: string, chauffeurId: string, a: Auteur) {
    try {
      await this.bd.tx(async (t) => {
        const m = await this.verrouiller(t, id);
        if (m.etat === 'acceptee' || m.etat === 'sur_place') {
          if (m.chauffeur_id === chauffeurId) return;
          await this.relancer_(t, m, a, 'Changement de chauffeur');
        }
        await this.attribuer(t, m, chauffeurId, a, null);
      });
    } catch (e) {
      if (doublon(e) === 'une_course_par_chauffeur') throw new ErreurMetier('chauffeur', 'Ce chauffeur a déjà une course.');
      throw e;
    }
  }
  /** Quand le code ne marche pas ou qu'un téléphone est éteint, l'opérateur vérifie par appel puis fait avancer la course. */
  avancer(id: string, a: Auteur, vers: 'en_route' | 'arrivee', detail: string) {
    if (a.par !== 'operateur') throw interdit();
    return this.bd.tx(async (t) => {
      const m = await this.verrouiller(t, id);
      if (m.etat === vers) return;
      await this.changer(t, m, vers, a, { detail, champs: { code_essais: 0 } });
      if (vers === 'en_route') await this.prevenirDestinataire(t, m);
    });
  }

  // ---------------------------------------------------------------- Lecture

  private static readonly COLONNES = `m.id, m.numero, m.type, m.canal, m.etat, m.depart_nom, m.depart_repere, ${lirePoint('m.depart_point', 'depart_point')}, m.voix_id,
    m.arrivee_nom, ${lirePoint('m.arrivee_point', 'arrivee_point')}, m.distance_m, m.duree_s, m.prix, m.mode_paiement, m.contenu, m.destinataire_nom,
    m.note, m.motif, m.annulee_par, m.cree_le, m.recherche_le, m.acceptee_le, m.sur_place_le, m.demarree_le, m.arrivee_le, m.payee_le, m.annulee_le`;

  async pourPassager(passagerId: string, id?: string) {
    const m = await this.bd.un(`select ${Missions.COLONNES}, m.code_depart, m.code_remise, m.destinataire_telephone, m.jeton_suivi, m.chauffeur_id
      from missions m where m.passager_id = $1 and ${id ? 'm.id = $2' : `m.etat not in ('payee', 'annulee') order by m.cree_le desc limit 1`}`, passagerId, ...(id ? [id] : []));
    if (!m) return null;
    const { chauffeur_id, code_depart, code_remise, jeton_suivi, ...reste } = m;
    const actif = EN_COURS.includes(m.etat);
    return { ...reste, code_depart: ['acceptee', 'sur_place'].includes(m.etat) ? code_depart : null, code_remise: m.etat === 'en_route' ? code_remise : null,
      suivi_url: actif ? `${this.config.URL_PUBLIQUE}/suivi/${jeton_suivi}` : null,
      chauffeur: chauffeur_id ? await this.chauffeurVu(chauffeur_id, m as any, actif || m.etat === 'litige') : null };
  }

  /** Ce que le passager voit de son chauffeur, avec le temps d'approche recalculé. */
  async chauffeurVu(id: string, m: { etat: Etat; depart_point: Point; arrivee_point: Point }, avecContact: boolean) {
    const c = (await this.bd.un(`select u.nom, u.telephone, v.modele, v.couleur, v.plaque, v.numero_municipal, ${lirePoint('c.point', 'point')}, c.cap, c.position_le,
      (select round(avg(note), 1)::float from (select note from missions where chauffeur_id = c.utilisateur_id and note is not null order by payee_le desc limit 100) n) as note,
      (select count(*)::int from missions where chauffeur_id = c.utilisateur_id and etat = 'payee') as courses
      from chauffeurs c join utilisateurs u on u.id = c.utilisateur_id left join vehicules v on v.chauffeur_id = c.utilisateur_id where c.utilisateur_id = $1`, id))!;
    if (!avecContact) { delete c.telephone; delete c.point; delete c.cap; delete c.position_le; return c; }
    const cible = m.etat === 'acceptee' ? m.depart_point : m.etat === 'en_route' ? m.arrivee_point : null;
    const [t] = cible && c.point ? await this.itineraires.vers([c.point], cible) : [];
    return { ...c, trajet: t ?? null };
  }

  async pourChauffeur(chauffeurId: string, id?: string) {
    const m = await this.bd.un(`select ${Missions.COLONNES}, m.commission, m.code_essais, m.destinataire_telephone, u.nom as passager_nom, u.telephone as passager_telephone
      from missions m join utilisateurs u on u.id = m.passager_id
      where m.chauffeur_id = $1 and ${id ? 'm.id = $2' : `m.etat in ('acceptee', 'sur_place', 'en_route', 'arrivee')`}`, chauffeurId, ...(id ? [id] : []));
    if (!m) return null;
    if (!EN_COURS.includes(m.etat)) { delete m.passager_telephone; delete m.destinataire_telephone; delete m.voix_id; }
    return m;
  }

  listePassager(id: string) {
    return this.bd.tous(`select id, numero, type, etat, depart_nom, arrivee_nom, prix, note, cree_le from missions where passager_id = $1 order by cree_le desc limit 50`, id);
  }
  listeChauffeur(id: string) {
    return this.bd.tous(`select id, numero, type, etat, depart_nom, arrivee_nom, prix, commission, note, cree_le, payee_le from missions where chauffeur_id = $1 order by cree_le desc limit 100`, id);
  }

  async suiviPublic(jetonSuivi: string) {
    const m = await this.bd.un(`select m.numero, m.type, m.etat, m.depart_nom, m.arrivee_nom, ${lirePoint('m.depart_point', 'depart_point')}, ${lirePoint('m.arrivee_point', 'arrivee_point')}, m.chauffeur_id
      from missions m where m.jeton_suivi = $1 and coalesce(m.payee_le, m.annulee_le, now()) > now() - interval '1 hour'`, jetonSuivi);
    if (!m) throw introuvable('Trajet');
    const { chauffeur_id, ...reste } = m;
    if (!chauffeur_id || !EN_COURS.includes(m.etat)) return { ...reste, chauffeur: null };
    const { telephone: _t, note: _n, courses: _c, ...c } = (await this.chauffeurVu(chauffeur_id, m as any, true)) as Record<string, any>;
    return { ...reste, chauffeur: c };
  }
}
