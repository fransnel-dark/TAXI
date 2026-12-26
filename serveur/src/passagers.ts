import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { Forme, introuvable } from './erreurs.js';
import { formeCommande, Missions, type Commande } from './missions.js';
import { Acces, Moi, type Session } from './securite.js';

const formeMotif = z.object({ motif: z.string().trim().max(200).default('') });
const formeNote = z.object({ note: z.number().int().min(1).max(5), commentaire: z.string().trim().max(500).default('') });
const formePoint = z.object({ point: z.object({ lat: z.number(), lon: z.number() }).nullish() });

@Controller('missions') @Acces('passager')
export class PassagersApi {
  constructor(private readonly missions: Missions) {}
  private moi = (s: Session) => ({ par: 'passager' as const, id: s.utilisateur_id });
  private async rendre(s: Session, id: string) {
    const m = await this.missions.pourPassager(s.utilisateur_id, id);
    if (!m) throw introuvable('Course');
    return m;
  }
  @Post() async commander(@Moi() s: Session, @Body(new Forme(formeCommande)) b: Commande) {
    return this.rendre(s, await this.missions.commander(b, { passager_id: s.utilisateur_id, createur_id: s.utilisateur_id, canal: 'appli' }));
  }
  @Get() liste(@Moi() s: Session) { return this.missions.listePassager(s.utilisateur_id); }
  @Get('courante') async courante(@Moi() s: Session) { return { mission: await this.missions.pourPassager(s.utilisateur_id) }; }
  @Get(':id') lire(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { return this.rendre(s, id); }
  @Post(':id/annuler') @HttpCode(200) async annuler(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeMotif)) b: z.output<typeof formeMotif>) {
    await this.missions.annuler(id, this.moi(s), b.motif); return this.rendre(s, id);
  }
  @Post(':id/relancer') @HttpCode(200) async relancer(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string) { await this.missions.relancer(id, this.moi(s)); return this.rendre(s, id); }
  @Post(':id/noter') @HttpCode(200) async noter(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeNote)) b: z.output<typeof formeNote>) {
    await this.missions.noter(id, s.utilisateur_id, b.note, b.commentaire); return this.rendre(s, id);
  }
  @Post(':id/sos') @HttpCode(200) async sos(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formePoint)) b: z.output<typeof formePoint>) {
    await this.missions.sos(id, this.moi(s), b.point ?? null); return { ok: true };
  }
  @Post(':id/litige') @HttpCode(200) async litige(@Moi() s: Session, @Param('id', ParseUUIDPipe) id: string, @Body(new Forme(formeMotif)) b: z.output<typeof formeMotif>) {
    await this.missions.litige(id, this.moi(s), b.motif); return this.rendre(s, id);
  }
}
