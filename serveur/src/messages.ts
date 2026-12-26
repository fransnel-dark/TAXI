import { Inject, Injectable, Logger } from '@nestjs/common';
import { Bd, type Requetes } from './bd.js';
import { CONFIG, type Config } from './config.js';

/** Noms des modèles à faire approuver dans WhatsApp Manager (voir docs/mise-en-service.md). */
export type Modele = 'code_connexion' | 'taxi_en_route' | 'taxi_sur_place' | 'course_payee' | 'colis_en_route';
interface AEnvoyer { id: number; telephone: string; modele: Modele; parametres: string[]; texte: string; essais: number }
interface Canal { nom: string; envoyer(m: AEnvoyer): Promise<void> }

async function poster(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`);
}

function whatsapp(c: Config): Canal {
  return {
    nom: 'whatsapp',
    envoyer: (m) => {
      const corps = m.parametres.map((text) => ({ type: 'text', text }));
      const components: object[] = [{ type: 'body', parameters: corps }];
      // Les modèles d'authentification de Meta exigent le code une seconde fois, pour le bouton « Copier ».
      if (m.modele === 'code_connexion') components.push({ type: 'button', sub_type: 'url', index: '0', parameters: corps });
      return poster(`${c.WHATSAPP_URL}/${c.WHATSAPP_NUMERO_ID}/messages`, {
        headers: { authorization: `Bearer ${c.WHATSAPP_JETON}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: m.telephone.slice(1), type: 'template',
          template: { name: m.modele, language: { code: 'fr' }, components } }),
      });
    },
  };
}
function sms(c: Config): Canal {
  return {
    nom: 'sms',
    envoyer: (m) => poster(`${c.TWILIO_URL}/2010-04-01/Accounts/${c.TWILIO_SID}/Messages.json`, {
      headers: { authorization: 'Basic ' + Buffer.from(`${c.TWILIO_SID}:${c.TWILIO_JETON}`).toString('base64') },
      body: new URLSearchParams({ To: m.telephone, From: c.TWILIO_EXPEDITEUR!, Body: m.texte }),
    }),
  };
}

@Injectable()
export class Messages {
  private readonly journal = new Logger('Messages');
  private readonly canaux: Canal[];
  constructor(private readonly bd: Bd, @Inject(CONFIG) config: Config) {
    this.canaux = config.demo ? [{ nom: 'demo', envoyer: async () => undefined }]
      : [...(config.whatsapp ? [whatsapp(config)] : []), ...(config.sms ? [sms(config)] : [])];
  }

  /** Met un message en attente dans la même transaction que l'événement qui le provoque. */
  async ecrire(q: Requetes, m: { telephone: string; modele: Modele; parametres: string[]; texte: string; mission_id?: string; minutes: number }) {
    await q.exec(`insert into messages (telephone, modele, parametres, texte, mission_id, expire_le)
      values ($1, $2, $3, $4, $5, now() + $6 * interval '1 minute')`,
      m.telephone, m.modele, JSON.stringify(m.parametres), m.texte, m.mission_id ?? null, m.minutes);
  }

  async envoyerEnAttente() {
    const lot = await this.bd.tous<AEnvoyer>(
      `update messages set essais = essais + 1, prochain_le = now() + (essais + 1) * interval '20 seconds'
       where id in (select id from messages where etat = 'attente' and prochain_le <= now() order by id limit 20 for update skip locked)
         and expire_le > now()
       returning id, telephone, modele, parametres, texte, essais`);
    await Promise.all(lot.map((m) => this.envoyer(m)));
    await this.bd.exec(`update messages set etat = 'echoue', erreur = case when erreur = '' then 'délai dépassé' else erreur end
      where etat = 'attente' and expire_le <= now()`);
  }

  private async envoyer(m: AEnvoyer) {
    let erreur = '';
    for (const canal of this.canaux) {
      try {
        await canal.envoyer(m);
        // Un code de connexion n'est jamais conservé en clair une fois parti.
        await this.bd.exec(`update messages set etat = 'envoye', canal = $2, envoye_le = now(), erreur = '',
          texte = case when modele = 'code_connexion' then '(code de connexion)' else texte end,
          parametres = case when modele = 'code_connexion' then '[]' else parametres end where id = $1`, m.id, canal.nom);
        return;
      } catch (e) { erreur = `${canal.nom} : ${(e as Error).message}`.slice(0, 400); }
    }
    this.journal.warn(`Message ${m.id} (${m.modele}) non parti. ${erreur}`);
    await this.bd.exec(`update messages set erreur = $2, etat = case when $3 >= 5 then 'echoue' else etat end where id = $1`, m.id, erreur, m.essais);
  }
}
