import { Body, Controller, HttpCode, Inject, Injectable, Logger, Post } from '@nestjs/common';
import { Bd } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { ErreurMetier } from './erreurs.js';
import { Reglages } from './reglages.js';
import { TempsReel } from './temps-reel.js';

type Reseau = 'mtn' | 'airtel';
interface Recharge { id: string; chauffeur_id: string; operateur: Reseau; telephone: string; montant: number; etat: string; motif: string; verifications: number; cree_le: Date }
interface Etat { etat: 'attente' | 'reussie' | 'echouee' | 'inconnue'; motif?: string; montant?: number }
interface Encaisseur { demander(r: Recharge): Promise<Etat>; etat(r: Recharge): Promise<Etat> }

const MOTIFS: Record<string, string> = {
  PAYMENT_NOT_APPROVED: 'Vous n’avez pas validé le paiement sur votre téléphone.',
  INSUFFICIENT_BALANCE: 'Solde Mobile Money insuffisant.',
  PAYER_NOT_FOUND: 'Ce numéro n’a pas de compte Mobile Money chez cet opérateur.',
  PAYER_LIMIT_REACHED: 'Vous avez atteint votre limite de paiement Mobile Money.',
  PAYMENT_IN_PROGRESS: 'Un autre paiement est déjà en cours sur ce numéro.',
  PROVIDER_TEMPORARILY_UNAVAILABLE: 'L’opérateur est indisponible pour le moment. Réessayez plus tard.',
};
const motif = (f?: { failureCode?: string }) => MOTIFS[f?.failureCode ?? ''] ?? 'Le paiement a échoué. Réessayez ou contactez l’assistance.';

/** MTN MoMo et Airtel Money par pawaPay. Documentation : https://docs.pawapay.io/v2/docs/deposits.md */
function pawapay(c: Config): Encaisseur {
  const appel = async (chemin: string, init: RequestInit = {}) => {
    const r = await fetch(c.PAWAPAY_URL + chemin, { ...init, signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${c.PAWAPAY_JETON}`, 'content-type': 'application/json' } });
    const j = (await r.json().catch(() => ({}))) as any;
    // Une panne ne veut pas dire « échec » : seule une réponse nette permet de conclure.
    if (r.status >= 500 || r.status === 401 || r.status === 403) throw new Error(`pawaPay ${r.status} ${j?.failureReason?.failureCode ?? ''}`);
    return j;
  };
  return {
    async demander(r) {
      const j = await appel('/v2/deposits', { method: 'POST', body: JSON.stringify({
        depositId: r.id, amount: String(r.montant), currency: 'XAF', customerMessage: 'Recharge solde',
        payer: { type: 'MMO', accountDetails: { phoneNumber: r.telephone.slice(1), provider: r.operateur === 'mtn' ? 'MTN_MOMO_COG' : 'AIRTEL_COG' } } }) });
      return j.status === 'REJECTED' ? { etat: 'echouee', motif: motif(j.failureReason) } : { etat: 'attente' };
    },
    async etat(r) {
      const j = await appel(`/v2/deposits/${r.id}`);
      if (j.status === 'NOT_FOUND') return { etat: 'inconnue' };
      if (j.data?.status === 'COMPLETED') return { etat: 'reussie', montant: Number(j.data.amount) };
      if (j.data?.status === 'FAILED') return { etat: 'echouee', motif: motif(j.data.failureReason) };
      return { etat: 'attente' };
    },
  };
}

/** Démonstration : réussit après 3 secondes, échoue si le numéro finit par 00. */
const simulateur: Encaisseur = {
  demander: async () => ({ etat: 'attente' }),
  etat: async (r) => Date.now() - r.cree_le.getTime() < 3000 ? { etat: 'attente' }
    : r.telephone.endsWith('00') ? { etat: 'echouee', motif: MOTIFS.PAYMENT_NOT_APPROVED } : { etat: 'reussie', montant: r.montant },
};

@Injectable()
export class Paiements {
  private readonly journal = new Logger('Paiements');
  private readonly encaisseur?: Encaisseur;
  constructor(private readonly bd: Bd, private readonly reglages: Reglages, private readonly direct: TempsReel, @Inject(CONFIG) config: Config) {
    this.encaisseur = config.PAWAPAY_JETON ? pawapay(config) : config.demo ? simulateur : undefined;
  }

  async recharger(chauffeurId: string, d: { operateur: Reseau; telephone: string; montant: number }) {
    if (!this.encaisseur) throw new ErreurMetier('indisponible', 'La recharge Mobile Money n’est pas encore ouverte. Passez au bureau.');
    const min = (await this.reglages.valeurs()).recharge_minimum;
    if (d.montant < min) throw new ErreurMetier('montant', `La recharge minimum est de ${min} F.`, 400);
    const r = await this.bd.tx(async (t) => {
      await t.un('select 1 from chauffeurs where utilisateur_id = $1 for update', chauffeurId);
      if (await t.un(`select 1 from recharges where chauffeur_id = $1 and etat = 'attente'`, chauffeurId))
        throw new ErreurMetier('recharge_en_cours', 'Une recharge est déjà en attente. Validez-la sur votre téléphone.');
      // La référence est enregistrée AVANT l'appel : même sans réponse, on saura la retrouver.
      return (await t.un<Recharge>(`insert into recharges (chauffeur_id, operateur, telephone, montant, prochaine_le)
        values ($1, $2, $3, $4, now() + interval '4 seconds') returning *`, chauffeurId, d.operateur, d.telephone, d.montant))!;
    });
    try {
      const e = await this.encaisseur.demander(r);
      if (e.etat === 'echouee') await this.conclure(r.id, e);
    } catch (e) { this.journal.warn(`Recharge ${r.id} : réponse incertaine, on vérifiera. ${(e as Error).message}`); }
    return this.lire(chauffeurId, r.id);
  }

  lire(chauffeurId: string, id: string) {
    return this.bd.un(`select id, operateur, telephone, montant, etat, motif, cree_le from recharges where id = $1 and chauffeur_id = $2`, id, chauffeurId);
  }

  async verifierEnAttente() {
    const lot = await this.bd.tous<Recharge>(
      `update recharges set verifications = verifications + 1,
         prochaine_le = now() + least(verifications * 3 + 3, 600) * interval '1 second'
       where id in (select id from recharges where etat = 'attente' and prochaine_le <= now() limit 20 for update skip locked) returning *`);
    await Promise.all(lot.map((r) => this.verifier(r)));
  }

  private async verifier(r: Recharge) {
    try {
      const e = await this.encaisseur!.etat(r), age = Date.now() - r.cree_le.getTime();
      if (e.etat === 'inconnue' && age > 120_000) await this.conclure(r.id, { etat: 'echouee', motif: 'La demande n’est pas arrivée à l’opérateur. Réessayez.' });
      else if (e.etat === 'reussie' || e.etat === 'echouee') await this.conclure(r.id, e);
      else if (age > 15 * 60_000 && r.verifications > 10) await this.alerter(r, 'Recharge en attente depuis plus de 15 minutes.');
    } catch (e) { this.journal.warn(`Recharge ${r.id} : ${(e as Error).message}`); }
  }

  private async alerter(r: Recharge, detail: string) {
    const a = await this.bd.un<{ id: string }>(`insert into alertes (type, auteur_id, par, detail)
      select 'recharge', $1, 'systeme', $2 where not exists (select 1 from alertes where type = 'recharge' and detail = $2) returning id`,
      r.chauffeur_id, `${detail} Référence ${r.id}, ${r.montant} F.`);
    if (a) this.direct.versConsole({ type: 'alerte', id: a.id });
  }

  /** Peut être appelé dix fois pour la même recharge : elle n'est créditée qu'une fois. */
  async conclure(id: string, e: Etat) {
    await this.bd.tx(async (t) => {
      const r = await t.un<Recharge>('select * from recharges where id = $1 for update', id);
      if (!r || r.etat !== 'attente') return;
      if (e.etat === 'reussie' && e.montant !== r.montant) {
        t.apres(() => void this.alerter(r, `Montant encaissé (${e.montant} F) différent du montant demandé.`));
        return;
      }
      await t.exec(`update recharges set etat = $2, motif = $3, terminee_le = now() where id = $1`, id, e.etat, e.motif ?? '');
      if (e.etat === 'reussie') await t.exec(`insert into ecritures (chauffeur_id, type, montant, recharge_id, motif) values ($1, 'recharge', $2, $3, $4)`,
        r.chauffeur_id, r.montant, id, r.operateur === 'mtn' ? 'MTN MoMo' : 'Airtel Money');
      t.apres(() => this.direct.versUtilisateur(r.chauffeur_id, 'chauffeur', { type: 'solde' }));
    });
  }

  async signaler(id: string) { await this.bd.exec(`update recharges set prochaine_le = now() where id = $1 and etat = 'attente'`, id); }
}

@Controller('paiements')
export class PaiementsApi {
  constructor(private readonly paiements: Paiements) {}
  /** L'appel de pawaPay ne prouve rien : il fait seulement vérifier tout de suite l'état auprès de leur API. */
  @Post('pawapay') @HttpCode(200)
  async retour(@Body() b: { depositId?: unknown }) {
    if (typeof b?.depositId === 'string' && /^[0-9a-f-]{36}$/i.test(b.depositId)) await this.paiements.signaler(b.depositId);
    return { ok: true };
  }
}
