import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Ip, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { Bd } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { ErreurMetier, Forme } from './erreurs.js';
import { Fichiers } from './fichiers.js';
import { Messages } from './messages.js';
import { Acces, codeChiffres, empreinte, jeton, Limiteur, memesTextes, Moi, signer, telephoneCongo, type Application, type Session } from './securite.js';

const application = z.enum(['passager', 'chauffeur', 'console']);
const formeCode = z.object({ telephone: telephoneCongo, application });
const formeVerif = z.object({ telephone: telephoneCongo, application, code: z.string().regex(/^\d{6}$/, 'Le code compte 6 chiffres.') });
const formeNom = z.object({ nom: z.string().trim().min(2, 'Entrez votre nom.').max(60) });

@Injectable()
export class Comptes {
  // Large exprès : chez les opérateurs mobiles, des centaines de clients partagent une même adresse IP.
  // La vraie limite est par numéro de téléphone (voir demanderCode).
  private readonly parIp: Limiteur;
  private readonly essaisIp: Limiteur;
  constructor(private readonly bd: Bd, private readonly messages: Messages, private readonly fichiers: Fichiers, @Inject(CONFIG) private readonly config: Config) {
    this.parIp = new Limiteur(config.LIMITE_CODES_IP, 3_600_000);
    this.essaisIp = new Limiteur(config.LIMITE_CODES_IP * 3, 3_600_000);
  }

  async demanderCode(telephone: string, app: Application, ip: string) {
    if (!this.parIp.passe(ip)) throw new ErreurMetier('trop', 'Trop de demandes. Réessayez dans une heure.', 429);
    const code = codeChiffres(6);
    await this.bd.tx(async (t) => {
      await t.un('select pg_advisory_xact_lock(hashtext($1))', telephone);
      const r = (await t.un<{ n: number; recent: boolean }>(`select count(*)::int as n, coalesce(bool_or(cree_le > now() - interval '40 seconds'), false) as recent
        from codes_connexion where telephone = $1 and cree_le > now() - interval '1 hour'`, telephone))!;
      if (r.recent && !this.config.codesSansLimite) throw new ErreurMetier('patience', 'Un code vient de partir. Attendez 40 secondes avant d’en redemander un.', 429);
      if (r.n >= 6 && !this.config.codesSansLimite) throw new ErreurMetier('trop', 'Trop de codes demandés pour ce numéro. Réessayez dans une heure.', 429);
      const u = await t.un<{ role_console: string | null; bloque: boolean }>('select role_console, bloque from utilisateurs where telephone = $1', telephone);
      await t.exec(`insert into codes_connexion (telephone, application, code_hache, expire_le) values ($1, $2, $3, now() + interval '10 minutes')`,
        telephone, app, signer(this.config.SECRET, telephone + code));
      // Même réponse dans tous les cas : on ne révèle pas qui a accès à la console.
      if (u?.bloque || (app === 'console' && !u?.role_console)) return;
      await this.messages.ecrire(t, { telephone, modele: 'code_connexion', parametres: [code], minutes: 10,
        texte: `Nazoya : votre code est ${code}. Ne le donnez à personne.` });
    });
    return { attente_s: 40, ...(this.config.demo ? { code_demo: code } : {}) };
  }

  async verifier(telephone: string, app: Application, code: string, ip: string) {
    if (!this.essaisIp.passe(ip)) throw new ErreurMetier('trop', 'Trop d’essais. Réessayez dans une heure.', 429);
    const brut = jeton();
    const ok = await this.bd.tx(async (t) => {
      const c = await t.un<{ id: number; code_hache: string; essais: number }>(`select id, code_hache, essais from codes_connexion
        where telephone = $1 and application = $2 and not utilise and expire_le > now() order by cree_le desc limit 1 for update`, telephone, app);
      if (!c || c.essais >= 5) return false;
      if (!memesTextes(c.code_hache, signer(this.config.SECRET, telephone + code))) {
        await t.exec('update codes_connexion set essais = essais + 1 where id = $1', c.id);
        return false;
      }
      await t.exec('update codes_connexion set utilise = true where id = $1', c.id);
      type U = { id: string; role_console: string | null; bloque: boolean };
      // La console n'ouvre jamais de compte : il faut avoir été ajouté à l'équipe.
      const u = app === 'console' ? await t.un<U>('select id, role_console, bloque from utilisateurs where telephone = $1 and role_console is not null', telephone)
        : await t.un<U>(`insert into utilisateurs (telephone) values ($1) on conflict (telephone) do update set telephone = excluded.telephone returning id, role_console, bloque`, telephone);
      if (!u || u.bloque) return false;
      if (app === 'chauffeur') await t.exec('insert into chauffeurs (utilisateur_id, ville_id) values ($1, $2) on conflict do nothing', u.id, this.config.VILLE_DEFAUT);
      await t.exec(`insert into sessions (jeton_hache, utilisateur_id, application, expire_le) values ($1, $2, $3, now() + $4 * interval '1 day')`,
        empreinte(brut), u.id, app, app === 'console' ? 7 : 90);
      return true;
    });
    if (!ok) throw new ErreurMetier('code_faux', 'Ce code n’est pas bon ou a expiré.', 401);
    return { jeton: brut };
  }

  async supprimer(s: Session) {
    await this.bd.tx(async (t) => {
      if (await t.un(`select 1 from missions where (passager_id = $1 or chauffeur_id = $1) and etat not in ('payee', 'annulee')`, s.utilisateur_id))
        throw new ErreurMetier('course_en_cours', 'Terminez d’abord votre course en cours.');
      if (await t.un(`select 1 from recharges where chauffeur_id = $1 and etat = 'attente'`, s.utilisateur_id))
        throw new ErreurMetier('recharge_en_cours', 'Une recharge est en attente. Réessayez quand elle sera terminée.');
      // Les courses et les écritures restent pour la comptabilité, sans nom ni numéro.
      await t.exec(`update utilisateurs set telephone = 'supprime:' || id, nom = 'Compte supprimé', role_console = null, supprime_le = now() where id = $1`, s.utilisateur_id);
      await t.exec(`update chauffeurs set en_ligne = false, statut = 'suspendu', motif = 'Compte supprimé', point = null where utilisateur_id = $1`, s.utilisateur_id);
      await t.exec('delete from pieces where chauffeur_id = $1', s.utilisateur_id);
      await this.fichiers.effacer(t, 'proprietaire_id = $1', s.utilisateur_id);
      await t.exec('delete from vehicules where chauffeur_id = $1', s.utilisateur_id);
      await t.exec('delete from sessions where utilisateur_id = $1', s.utilisateur_id);
      await t.exec('delete from messages where telephone = $1', s.telephone);
      await t.exec('delete from codes_connexion where telephone = $1', s.telephone);
    });
  }
}

@Controller()
export class ComptesApi {
  constructor(private readonly comptes: Comptes, private readonly bd: Bd) {}
  @Post('auth/code') @HttpCode(200)
  code(@Body(new Forme(formeCode)) b: z.output<typeof formeCode>, @Ip() ip: string) { return this.comptes.demanderCode(b.telephone, b.application, ip); }
  @Post('auth/verifier') @HttpCode(200)
  verifier(@Body(new Forme(formeVerif)) b: z.output<typeof formeVerif>, @Ip() ip: string) { return this.comptes.verifier(b.telephone, b.application, b.code, ip); }
  @Get('moi') @Acces('passager', 'chauffeur', 'console')
  moi(@Moi() s: Session) { return { id: s.utilisateur_id, nom: s.nom, telephone: s.telephone, role: s.application === 'console' ? s.role_console : s.application }; }
  @Patch('moi') @Acces('passager', 'chauffeur', 'console')
  async nommer(@Moi() s: Session, @Body(new Forme(formeNom)) b: z.output<typeof formeNom>) {
    await this.bd.exec('update utilisateurs set nom = $2 where id = $1', s.utilisateur_id, b.nom);
    return { ...this.moi(s), nom: b.nom };
  }
  @Post('auth/sortir') @HttpCode(200) @Acces('passager', 'chauffeur', 'console')
  async sortir(@Moi() s: Session) {
    if (s.application === 'chauffeur') await this.bd.exec('update chauffeurs set en_ligne = false where utilisateur_id = $1', s.utilisateur_id);
    await this.bd.exec('delete from sessions where id = $1', s.id);
    return { ok: true };
  }
  @Delete('moi') @Acces('passager', 'chauffeur')
  async supprimer(@Moi() s: Session) { await this.comptes.supprimer(s); return { ok: true }; }
}
