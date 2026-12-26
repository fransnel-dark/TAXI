import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { applyDecorators, CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { z } from 'zod';
import { Bd } from './bd.js';
import { ErreurMetier, interdit } from './erreurs.js';

export type Application = 'passager' | 'chauffeur' | 'console';
export interface Session {
  id: string; utilisateur_id: string; application: Application;
  role_console: 'operateur' | 'admin' | null; nom: string; telephone: string;
}

export const empreinte = (s: string) => createHash('sha256').update(s).digest('hex');
export const signer = (secret: string, s: string) => createHmac('sha256', secret).update(s).digest('hex');
export const jeton = (octets = 32) => randomBytes(octets).toString('base64url');
export const codeChiffres = (n: number) => String(randomInt(0, 10 ** n)).padStart(n, '0');
export function memesTextes(a: string, b: string) {
  const x = Buffer.from(empreinte(a)), y = Buffer.from(empreinte(b));
  return timingSafeEqual(x, y);
}

/** Numéro congolais, rendu sous la forme +242064000000. */
export function normaliserTelephone(v: string): string | undefined {
  let n = v.replace(/\D/g, '');
  if (n.startsWith('00242')) n = n.slice(5);
  else if (n.startsWith('242') && n.length === 12) n = n.slice(3);
  return /^0[456]\d{7}$/.test(n) ? '+242' + n : undefined;
}
export const telephoneCongo = z.string().transform((v, ctx) => {
  const n = normaliserTelephone(v);
  if (!n) { ctx.addIssue({ code: 'custom', message: 'Entrez un numéro congolais à 9 chiffres, par exemple 06 400 00 00.' }); return z.NEVER; }
  return n;
});

export async function lireSession(bd: Bd, brut: string | undefined): Promise<Session | undefined> {
  if (!brut || brut.length > 100) return undefined;
  const s = await bd.un<Session & { ancienne: boolean }>(
    `select s.id, s.utilisateur_id, s.application, u.role_console, u.nom, u.telephone, s.vue_le < now() - interval '1 hour' as ancienne
     from sessions s join utilisateurs u on u.id = s.utilisateur_id
     where s.jeton_hache = $1 and s.expire_le > now() and not u.bloque and u.supprime_le is null`, empreinte(brut));
  if (!s) return undefined;
  if (s.application === 'console' && !s.role_console) return undefined;
  if (s.ancienne) await bd.exec(`update sessions set vue_le = now(), expire_le = greatest(expire_le, now() + interval '60 days') where id = $1`, s.id);
  return s;
}

type Acces = Application | 'admin';
const CLE = 'acces';

@Injectable()
export class Gardien implements CanActivate {
  constructor(private readonly bd: Bd, private readonly reflet: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    const permis = this.reflet.getAllAndOverride<Acces[]>(CLE, [ctx.getHandler(), ctx.getClass()]) ?? [];
    const req = ctx.switchToHttp().getRequest<Request & { session?: Session }>();
    const s = await lireSession(this.bd, req.headers.authorization?.replace(/^Bearer /, ''));
    if (!s) throw new ErreurMetier('session', 'Votre session a expiré. Reconnectez-vous.', 401);
    const ok = permis.some((p) => (p === 'admin' ? s.application === 'console' && s.role_console === 'admin' : s.application === p));
    if (!ok) throw interdit();
    req.session = s;
    return true;
  }
}
export const Acces = (...a: Acces[]) => applyDecorators(SetMetadata(CLE, a), UseGuards(Gardien));
export const Moi = createParamDecorator((_: unknown, ctx: ExecutionContext): Session => ctx.switchToHttp().getRequest().session);

/** Limiteur simple en mémoire : suffisant pour un seul serveur. */
export class Limiteur {
  private readonly vus = new Map<string, number[]>();
  constructor(private readonly max: number, private readonly fenetreMs: number) {}
  passe(cle: string): boolean {
    const t = Date.now(), v = (this.vus.get(cle) ?? []).filter((x) => t - x < this.fenetreMs);
    if (v.length >= this.max) { this.vus.set(cle, v); return false; }
    v.push(t); this.vus.set(cle, v);
    if (this.vus.size > 20_000) for (const [k, l] of this.vus) if (t - (l.at(-1) ?? 0) > this.fenetreMs) this.vus.delete(k);
    return true;
  }
}
