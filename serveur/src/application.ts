import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Controller, Get, Module, Param, Res, type DynamicModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Bd } from './bd.js';
import { Chauffeurs, ChauffeursApi } from './chauffeurs.js';
import { Comptes, ComptesApi } from './comptes.js';
import { CONFIG, type Config } from './config.js';
import { Bureau, ConsoleApi } from './console.js';
import { FiltreErreurs } from './erreurs.js';
import { Fichiers, FichiersApi } from './fichiers.js';
import { Itineraires } from './itineraires.js';
import { Lieux, LieuxApi } from './lieux.js';
import { Messages } from './messages.js';
import { Missions } from './missions.js';
import { Paiements, PaiementsApi } from './paiements.js';
import { PassagersApi } from './passagers.js';
import { Reglages } from './reglages.js';
import { Repartition } from './repartition.js';
import { Gardien } from './securite.js';
import { pageDemo } from './accueil-demo.js';
import { PAGE_SUIVI } from './suivi.js';
import { TempsReel } from './temps-reel.js';

@Controller('suivi')
class SuiviApi {
  constructor(private readonly missions: Missions) {}
  @Get(':jeton') lire(@Param('jeton') j: string, @Res({ passthrough: true }) r: Response) { r.setHeader('cache-control', 'no-store'); return this.missions.suiviPublic(j); }
}

@Module({})
export class Application {
  static avec(config: Config): DynamicModule {
    return {
      module: Application,
      controllers: [LieuxApi, ComptesApi, FichiersApi, PassagersApi, ChauffeursApi, ConsoleApi, PaiementsApi, SuiviApi],
      providers: [{ provide: CONFIG, useValue: config }, Bd, Gardien, TempsReel, Reglages, Itineraires, Messages, Paiements, Fichiers, Comptes, Lieux, Missions, Chauffeurs, Bureau, Repartition],
    };
  }
}

export async function creer(config: Config, journal: false | undefined = undefined) {
  const app = await NestFactory.create<NestExpressApplication>(Application.avec(config), { logger: journal === false ? false : ['warn', 'error'], bodyParser: false });
  // On ne croit l'adresse annoncée par un proxy que s'il est sur le même réseau privé (Caddy).
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.disable('x-powered-by');
  app.use((_: Request, r: Response, suite: NextFunction) => {
    r.setHeader('x-content-type-options', 'nosniff');
    r.setHeader('referrer-policy', 'no-referrer');
    r.setHeader('x-frame-options', 'DENY');
    r.setHeader('permissions-policy', 'geolocation=(self), microphone=(self), camera=(self)');
    suite();
  });
  app.use(['/api/fichiers', '/api/chauffeur/pieces'], express.raw({ type: () => true, limit: '8mb' }));
  app.use('/api', express.json({ limit: '100kb' }));
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new FiltreErreurs());
  const origines = config.ORIGINES.split(',').map((o) => o.trim()).filter(Boolean);
  if (origines.length) app.enableCors({ origin: origines });

  const http = app.getHttpAdapter().getInstance() as express.Express;
  http.get('/suivi/:jeton', (_q, r) => { r.setHeader('cache-control', 'no-store'); r.type('html').send(PAGE_SUIVI); });
  for (const nom of ['console', 'chauffeur', 'passager']) {
    const dossier = resolve(config.DOSSIER_WEB, nom);
    if (!existsSync(join(dossier, 'index.html'))) continue;
    // index.html est toujours revérifié : une mise à jour arrive dès le rechargement.
    http.use(`/${nom}`, express.static(dossier, { setHeaders: (r, f) => r.setHeader('cache-control', /assets\/.*-[\w-]{8}\./.test(f) ? 'public, max-age=31536000, immutable' : 'no-cache') }));
    http.get(new RegExp(`^/${nom}(/.*)?$`), (_q, r) => r.sendFile(join(dossier, 'index.html')));
  }
  http.get('/', (_q, r) => { if (config.demo) r.type('html').send(pageDemo(config.APK_URL)); else r.redirect('/passager/'); });
  await app.init();
  app.get(TempsReel).attacher(app.getHttpServer());
  return app;
}
