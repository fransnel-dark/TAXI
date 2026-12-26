import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Controller, Get, HttpCode, Inject, Injectable, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Bd, type Requetes } from './bd.js';
import { CONFIG, type Config } from './config.js';
import { ErreurMetier, introuvable } from './erreurs.js';
import { Acces, Moi, type Session } from './securite.js';

const estUuid = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

/** On regarde les premiers octets : le type annoncé par le téléphone ne prouve rien. */
export function typeReel(b: Buffer): string | undefined {
  const a = (d: number, f: number) => b.subarray(d, f).toString('latin1');
  if (b.length < 12) return undefined;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (a(1, 4) === 'PNG') return 'image/png';
  if (a(0, 4) === 'RIFF' && a(8, 12) === 'WEBP') return 'image/webp';
  if (a(0, 4) === 'RIFF' && a(8, 12) === 'WAVE') return 'audio/wav';
  if (a(0, 5) === '%PDF-') return 'application/pdf';
  if (a(0, 4) === 'OggS') return 'audio/ogg';
  if (a(4, 8) === 'ftyp') return 'audio/mp4';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return 'audio/aac';
  return undefined;
}

@Injectable()
export class Fichiers {
  constructor(private readonly bd: Bd, @Inject(CONFIG) private readonly config: Config) {}
  private chemin(id: string) { return join(this.config.DOSSIER_FICHIERS, id.slice(0, 2), id); }

  async enregistrer(proprietaire: string, nature: 'voix' | 'piece', corps: unknown) {
    if (!Buffer.isBuffer(corps) || corps.length === 0) throw new ErreurMetier('fichier', 'Aucun fichier reçu.', 400);
    const type = typeReel(corps);
    const voulu = nature === 'voix' ? /^audio\// : /^(image\/|application\/pdf)/;
    if (!type || !voulu.test(type)) throw new ErreurMetier('fichier', nature === 'voix' ? 'Ce format audio n’est pas accepté.' : 'Envoyez une photo ou un PDF.', 415);
    if (nature === 'voix' && corps.length > 1_500_000) throw new ErreurMetier('fichier', 'Message vocal trop long.', 413);
    const { id } = (await this.bd.un<{ id: string }>('insert into fichiers (proprietaire_id, nature, type_mime, taille) values ($1, $2, $3, $4) returning id', proprietaire, nature, type, corps.length))!;
    await mkdir(join(this.config.DOSSIER_FICHIERS, id.slice(0, 2)), { recursive: true });
    await writeFile(this.chemin(id), corps, { mode: 0o600 });
    return id;
  }

  async lire(s: Session, id: string) {
    if (!estUuid(id)) throw introuvable('Fichier');
    const f = await this.bd.un<{ proprietaire_id: string; nature: string; type_mime: string }>('select * from fichiers where id = $1', id);
    const permis = f && (s.application === 'console' || f.proprietaire_id === s.utilisateur_id
      // Le chauffeur n'écoute la note vocale que pendant la course.
      || (s.application === 'chauffeur' && f.nature === 'voix' && !!(await this.bd.un(`select 1 from missions where voix_id = $1 and chauffeur_id = $2 and etat in ('acceptee', 'sur_place')`, id, s.utilisateur_id))));
    if (!permis) throw introuvable('Fichier');
    const contenu = await readFile(this.chemin(id)).catch(() => undefined);
    if (!contenu) throw introuvable('Fichier');
    return { type: f.type_mime, contenu };
  }

  /** Efface les lignes puis les fichiers du disque. Rend le nombre de fichiers effacés. */
  async effacer(q: Requetes, condition: string, ...v: unknown[]) {
    const l = await q.tous<{ id: string }>(`delete from fichiers where ${condition} returning id`, ...v);
    await Promise.all(l.map((f) => unlink(this.chemin(f.id)).catch(() => undefined)));
    return l.length;
  }
}

@Controller('fichiers')
export class FichiersApi {
  constructor(private readonly fichiers: Fichiers) {}
  @Post('voix') @HttpCode(200) @Acces('passager', 'console')
  async voix(@Moi() s: Session, @Req() r: Request) { return { id: await this.fichiers.enregistrer(s.utilisateur_id, 'voix', r.body) }; }
  @Get(':id') @Acces('passager', 'chauffeur', 'console')
  async lire(@Moi() s: Session, @Param('id') id: string, @Res() rep: Response) {
    const f = await this.fichiers.lire(s, id);
    rep.setHeader('content-type', f.type); rep.setHeader('cache-control', 'private, max-age=3600');
    rep.setHeader('content-disposition', 'inline'); rep.send(f.contenu);
  }
}
