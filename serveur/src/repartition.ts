import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Bd, doublon, lirePoint, type Point } from './bd.js';
import { Fichiers } from './fichiers.js';
import { Itineraires } from './itineraires.js';
import { Messages } from './messages.js';
import { Missions } from './missions.js';
import { Paiements } from './paiements.js';
import { Reglages } from './reglages.js';
import { TempsReel } from './temps-reel.js';

interface EnRecherche { id: string; ville_id: string; tour: number; commission: number; depart_point: Point; age_s: number }

/**
 * Tout ce qui avance tout seul. L'état vit dans la base : si le serveur redémarre
 * au milieu d'une recherche, elle reprend où elle en était.
 */
@Injectable()
export class Repartition implements OnModuleDestroy {
  private readonly journal = new Logger('Répartition');
  private arret = false;
  private readonly boucles: Promise<void>[] = [];
  constructor(private readonly bd: Bd, private readonly reglages: Reglages, private readonly missions: Missions, private readonly itineraires: Itineraires,
    private readonly direct: TempsReel, private readonly messages: Messages, private readonly paiements: Paiements, private readonly fichiers: Fichiers) {}

  demarrer() {
    // Boucles séparées : un WhatsApp lent ne doit pas retarder la recherche d'un taxi.
    this.boucles.push(this.repeter('courses', 1000, () => this.tourner()), this.repeter('messages', 1000, () => this.messages.envoyerEnAttente()),
      this.repeter('recharges', 1500, () => this.paiements.verifierEnAttente()), this.repeter('ménage', 60_000, () => this.menage()));
  }
  private async repeter(nom: string, ms: number, f: () => Promise<unknown>) {
    while (!this.arret) {
      try { await f(); } catch (e) { if (!this.arret) this.journal.error(`${nom} : ${(e as Error).stack}`); }
      for (let i = 0; i < ms / 100 && !this.arret; i++) await new Promise((r) => setTimeout(r, 100));
    }
  }
  async onModuleDestroy() { this.arret = true; await Promise.all(this.boucles); }

  /** Un tour de recherche. Public pour les tests. */
  async tourner() {
    const g = await this.reglages.valeurs();
    const finies = await this.bd.tous<{ chauffeur_id: string }>(`update offres set reponse = 'expiree', repondue_le = expire_le where reponse = 'attente' and expire_le <= now() returning chauffeur_id`);
    for (const f of finies) this.direct.versUtilisateur(f.chauffeur_id, 'chauffeur', { type: 'offre', id: null });
    const lot = await this.bd.tous<EnRecherche>(`select id, ville_id, tour, commission, ${lirePoint('depart_point', 'depart_point')}, extract(epoch from now() - recherche_le)::float as age_s
      from missions m where etat = 'recherche' and not exists (select 1 from offres o where o.mission_id = m.id and o.reponse = 'attente') order by cree_le limit 200`);
    for (const m of lot) {
      try { if (m.age_s > g.duree_recherche) await this.abandonner(m); else await this.proposer(m, g); }
      catch (e) { this.journal.error(`Course ${m.id} : ${(e as Error).stack}`); }
    }
  }

  private async abandonner(m: EnRecherche) {
    await this.bd.tx(async (t) => {
      const v = await this.missions.verrouiller(t, m.id);
      if (v.etat !== 'recherche' || v.tour !== m.tour) return;
      if (await t.un(`select 1 from offres where mission_id = $1 and reponse = 'attente'`, m.id)) return;
      await this.missions.changer(t, v, 'sans_chauffeur', { par: 'systeme', id: null });
      await this.missions.alerter(t, { type: 'sans_chauffeur', mission_id: m.id, detail: 'Aucun chauffeur n’a accepté. Appelez un chauffeur ou prévenez le client.' });
    });
  }

  private async proposer(m: EnRecherche, g: Awaited<ReturnType<Reglages['valeurs']>>) {
    // Le rayon s'élargit au tiers du temps de recherche.
    const rayon = m.age_s > g.duree_recherche / 3 ? Math.max(g.rayon, g.rayon_max) : g.rayon;
    const c = await this.bd.tous<{ id: string; point: Point; libre_s: number }>(
      `select c.utilisateur_id as id, ${lirePoint('c.point', 'point')}, extract(epoch from now() - c.libre_depuis)::float as libre_s
       from chauffeurs c, missions m
       where m.id = $1 and c.ville_id = m.ville_id and c.en_ligne and c.statut = 'valide' and c.position_le > now() - $2 * interval '1 second'
         and c.utilisateur_id <> m.passager_id
         and st_dwithin(c.point, m.depart_point, $3) and solde(c.utilisateur_id) >= m.commission
         and not exists (select 1 from missions x where x.chauffeur_id = c.utilisateur_id and x.etat in ('acceptee', 'sur_place', 'en_route', 'arrivee'))
         and not exists (select 1 from offres o where o.chauffeur_id = c.utilisateur_id and o.reponse = 'attente')
         and not exists (select 1 from offres o where o.chauffeur_id = c.utilisateur_id and o.mission_id = m.id and (o.tour = m.tour or o.reponse = 'acceptee'))
         and not exists (select 1 from mission_evenements e where e.mission_id = m.id and e.etat = 'recherche' and e.par = 'chauffeur' and e.auteur_id = c.utilisateur_id)
       order by c.point <-> m.depart_point limit 10`, m.id, g.position_fraiche, rayon);
    if (!c.length) return;
    const trajets = await this.itineraires.vers(c.map((x) => x.point), m.depart_point);
    // Le plus proche en temps de route ; dix minutes d'attente sans course valent une minute de trajet, deux au plus.
    const [choix] = c.map((x, i) => ({ id: x.id, ...trajets[i]!, score: trajets[i]!.duree_s - Math.min(x.libre_s / 10, 120) })).sort((a, b) => a.score - b.score);
    try {
      await this.bd.tx(async (t) => {
        const v = await this.missions.verrouiller(t, m.id);
        if (v.etat !== 'recherche' || v.tour !== m.tour) return;
        const o = await t.un<{ id: string }>(`insert into offres (mission_id, chauffeur_id, tour, duree_s, distance_m, expire_le)
          select $1, utilisateur_id, $3, $4, $5, now() + $6 * interval '1 second' from chauffeurs where utilisateur_id = $2 and en_ligne returning id`,
          m.id, choix!.id, m.tour, choix!.duree_s, choix!.distance_m, g.delai_offre);
        if (o) t.apres(() => this.direct.versUtilisateur(choix!.id, 'chauffeur', { type: 'offre', id: o.id }));
      });
    } catch (e) { if (!doublon(e)) throw e; } // une autre course vient d'être proposée à ce chauffeur : on réessaie au tour suivant
  }

  async menage() {
    // Téléphone éteint ou appli fermée : le chauffeur n'est plus proposé et repasse hors ligne après dix minutes.
    const partis = await this.bd.tous<{ utilisateur_id: string }>(`update chauffeurs c set en_ligne = false where en_ligne and position_le < now() - interval '10 minutes'
      and not exists (select 1 from missions m where m.chauffeur_id = c.utilisateur_id and m.etat in ('acceptee', 'sur_place', 'en_route', 'arrivee')) returning utilisateur_id`);
    const perimes = await this.bd.tous<{ utilisateur_id: string }>(`update chauffeurs c set en_ligne = false where en_ligne
      and exists (select 1 from pieces p where p.chauffeur_id = c.utilisateur_id and p.expire_le < current_date) returning utilisateur_id`);
    for (const p of [...partis, ...perimes]) this.direct.versUtilisateur(p.utilisateur_id, 'chauffeur', { type: 'profil' });
    await this.bd.exec(`delete from traces where cree_le < now() - interval '30 days'`);
    await this.fichiers.effacer(this.bd, `nature = 'voix' and cree_le < now() - interval '7 days'`);
    await this.fichiers.effacer(this.bd, `nature = 'piece' and cree_le < now() - interval '1 hour' and not exists (select 1 from pieces p where p.fichier_id = fichiers.id)`);
    await this.bd.exec(`delete from devis where expire_le < now() - interval '1 day'`);
    await this.bd.exec(`delete from codes_connexion where cree_le < now() - interval '1 day'`);
    await this.bd.exec(`delete from sessions where expire_le < now()`);
  }
}
