import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Point } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { Reglages } from './reglages.js';

export interface Trajet { distance_m: number; duree_s: number }

/** Le temps en ville, plus une minute pour démarrer et se garer. */
const dureeEnVille = (distance_m: number, kmh: number) => Math.round(distance_m / (kmh / 3.6)) + 60;

/** Sans OSRM : ligne droite allongée de 40 %. */
export function trajetEstime(a: Point, b: Point, kmh = 22): Trajet {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  const distance_m = Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)) * 1.4);
  return { distance_m, duree_s: dureeEnVille(distance_m, kmh) };
}

@Injectable()
export class Itineraires {
  private readonly journal = new Logger('Itinéraires');
  private coupeJusque = 0;
  constructor(@Inject(CONFIG) private readonly config: Config, private readonly reglages: Reglages) {}

  /** Trajets de plusieurs départs vers une même arrivée. */
  async vers(departs: Point[], arrivee: Point): Promise<Trajet[]> {
    const kmh = (await this.reglages.valeurs()).vitesse_ville, secours = departs.map((d) => trajetEstime(d, arrivee, kmh));
    if (!this.config.OSRM_URL || !departs.length || Date.now() < this.coupeJusque) return secours;
    try {
      const pts = [...departs, arrivee].map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
      const url = `${this.config.OSRM_URL}/table/v1/driving/${pts}?sources=${departs.map((_, i) => i).join(';')}&destinations=${departs.length}&annotations=duration,distance`;
      const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (!r.ok) throw new Error(`réponse ${r.status}`);
      const j = (await r.json()) as { durations: (number | null)[][]; distances: (number | null)[][] };
      return secours.map((s, i) => {
        const duree = j.durations[i]?.[0], distance = j.distances[i]?.[0];
        if (duree == null || distance == null) return s;
        // OSRM donne la durée sur route vide : on ne promet jamais mieux que la vitesse réelle en ville.
        return { distance_m: Math.round(distance), duree_s: Math.max(Math.round(duree), dureeEnVille(distance, kmh)) };
      });
    } catch (e) {
      this.coupeJusque = Date.now() + 30_000;
      this.journal.warn(`OSRM ne répond pas, estimation à vol d'oiseau pendant 30 s : ${(e as Error).message}`);
      return secours;
    }
  }
}
