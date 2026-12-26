import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger, PipeTransform } from '@nestjs/common';
import type { Response } from 'express';
import type { ZodType } from 'zod';

/** Erreur prévue : le message est affiché tel quel dans les applications. */
export class ErreurMetier extends HttpException {
  constructor(readonly code: string, message: string, statut = 409) {
    super({ code, message }, statut);
  }
}
export const introuvable = (quoi: string) => new ErreurMetier('introuvable', `${quoi} introuvable.`, 404);
export const interdit = (message = 'Vous n’avez pas accès à cette action.') => new ErreurMetier('interdit', message, 403);

@Catch()
export class FiltreErreurs implements ExceptionFilter {
  private readonly journal = new Logger('Erreur');
  catch(e: unknown, host: ArgumentsHost) {
    const rep = host.switchToHttp().getResponse<Response>();
    if (rep.headersSent) return;
    if (e instanceof ErreurMetier) return void rep.status(e.getStatus()).json({ code: e.code, message: e.message });
    if (e instanceof HttpException) {
      const s = e.getStatus();
      const message = s === 404 ? 'Adresse inconnue.' : s === 413 ? 'Fichier trop lourd.' : 'Requête refusée.';
      return void rep.status(s).json({ code: 'requete', message });
    }
    if ((e as { type?: string })?.type === 'entity.too.large') return void rep.status(413).json({ code: 'trop_lourd', message: 'Fichier trop lourd.' });
    if ((e as { status?: number })?.status === 400) return void rep.status(400).json({ code: 'requete', message: 'Requête illisible.' });
    this.journal.error(e instanceof Error ? e.stack : String(e));
    rep.status(500).json({ code: 'interne', message: 'Un problème est survenu chez nous. Réessayez dans un instant.' });
  }
}

/** Vérifie le corps ou les paramètres d'une requête avec un schéma zod. */
export class Forme<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}
  transform(v: unknown): T {
    const r = this.schema.safeParse(v ?? {});
    if (r.success) return r.data;
    const i = r.error.issues[0];
    throw new ErreurMetier('saisie', i?.message && !/^(Invalid|Too|Unrecognized|Expected)/.test(i.message) ? i.message : `Champ à corriger : ${i?.path.join('.') || 'requête'}.`, 400);
  }
}
