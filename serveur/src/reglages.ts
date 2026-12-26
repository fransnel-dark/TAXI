import { Injectable } from '@nestjs/common';
import { Bd } from './bd.js';

export type Cle = 'taux_commission' | 'bonus_bienvenue' | 'delai_offre' | 'duree_recherche' | 'rayon' | 'rayon_max'
  | 'position_fraiche' | 'attente_passager' | 'recharge_minimum' | 'colis_actif' | 'vitesse_ville';

@Injectable()
export class Reglages {
  private cache?: { le: number; v: Record<Cle, number> };
  constructor(private readonly bd: Bd) {}
  async valeurs(): Promise<Record<Cle, number>> {
    if (this.cache && Date.now() - this.cache.le < 5000) return this.cache.v;
    const l = await this.bd.tous<{ cle: Cle; valeur: number }>('select cle, valeur from reglages');
    this.cache = { le: Date.now(), v: Object.fromEntries(l.map((x) => [x.cle, x.valeur])) as Record<Cle, number> };
    return this.cache.v;
  }
  oublier() { this.cache = undefined; }
}
