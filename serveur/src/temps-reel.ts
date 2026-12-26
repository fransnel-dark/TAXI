import type { Server } from 'node:http';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { WebSocket, WebSocketServer } from 'ws';
import { Bd } from './bd.js';
import { lireSession, type Application, type Session } from './securite.js';

/**
 * Les messages disent seulement « quelque chose a changé » : l'application
 * redemande alors l'état complet. Un message perdu n'a donc pas de conséquence.
 */
export type Evenement =
  | { type: 'mission'; id: string; etat: string }
  | { type: 'offre'; id: string | null }
  | { type: 'position'; mission_id: string; lat: number; lon: number; cap: number | null }
  | { type: 'solde' } | { type: 'profil' } | { type: 'alerte'; id: string } | { type: 'courses' };

type Reception = (s: Session, m: { type?: string; [k: string]: unknown }) => void;

@Injectable()
export class TempsReel implements OnModuleDestroy {
  private readonly prises = new Map<string, Set<WebSocket>>();
  private serveur?: WebSocketServer;
  private battement?: NodeJS.Timeout;
  private readonly recepteurs: Reception[] = [];
  constructor(private readonly bd: Bd) {}

  surReception(f: Reception) { this.recepteurs.push(f); }
  versUtilisateur(id: string | null | undefined, app: Application, e: Evenement) { if (id) this.envoyer(`${app}:${id}`, e); }
  versConsole(e: Evenement) { this.envoyer('console', e); }

  private envoyer(cle: string, e: Evenement) {
    const texte = JSON.stringify(e);
    for (const p of this.prises.get(cle) ?? []) if (p.readyState === WebSocket.OPEN) p.send(texte);
  }

  attacher(http: Server) {
    const wss = (this.serveur = new WebSocketServer({ server: http, path: '/temps-reel', maxPayload: 4096 }));
    const vivantes = new WeakSet<WebSocket>();
    wss.on('connection', (prise) => {
      let session: Session | undefined, cle = '';
      vivantes.add(prise);
      // Le jeton arrive dans le premier message, jamais dans l'adresse : les adresses finissent dans les journaux.
      const delai = setTimeout(() => prise.close(4401, 'jeton attendu'), 8000);
      prise.on('pong', () => vivantes.add(prise));
      prise.on('error', () => prise.terminate());
      prise.on('close', () => { clearTimeout(delai); const g = this.prises.get(cle); g?.delete(prise); if (g?.size === 0) this.prises.delete(cle); });
      prise.on('message', async (brut) => {
        try {
          const m = JSON.parse(String(brut));
          vivantes.add(prise);
          if (session) { if (m?.type === 'ping') prise.send('{"type":"pong"}'); else for (const f of this.recepteurs) f(session, m); return; }
          if (m?.type !== 'bonjour' || typeof m.jeton !== 'string') return prise.close(4401, 'jeton attendu');
          const s = await lireSession(this.bd, m.jeton);
          if (!s) return prise.close(4401, 'session expirée');
          clearTimeout(delai);
          if (prise.readyState !== WebSocket.OPEN) return;
          session = s;
          cle = s.application === 'console' ? 'console' : `${s.application}:${s.utilisateur_id}`;
          (this.prises.get(cle) ?? this.prises.set(cle, new Set()).get(cle)!).add(prise);
          prise.send('{"type":"bienvenue"}');
        } catch { prise.close(4400, 'message illisible'); }
      });
    });
    this.battement = setInterval(() => {
      for (const p of wss.clients) { if (!vivantes.has(p)) p.terminate(); else { vivantes.delete(p); p.ping(); } }
    }, 25_000);
  }

  onModuleDestroy() {
    clearInterval(this.battement);
    for (const p of this.serveur?.clients ?? []) p.terminate();
    this.serveur?.close();
  }
}
