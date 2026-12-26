import { Logger } from '@nestjs/common';
import { creer } from './application.js';
import { lireConfig } from './config.js';
import { migrer } from './migrer.js';
import { Repartition } from './repartition.js';

const journal = new Logger('Démarrage');
try {
  const config = lireConfig();
  const faites = await migrer(config.DATABASE_URL);
  if (faites.length) console.log(`Migrations passées : ${faites.join(', ')}`);
  const app = await creer(config);
  app.enableShutdownHooks();
  app.get(Repartition).demarrer();
  await app.listen(config.PORT);
  console.log(`Nazoya répond sur le port ${config.PORT}, mode ${config.MODE}.`);
  if (config.demo) journal.warn('MODE DÉMONSTRATION : codes visibles, messages et paiements simulés. Ne pas utiliser avec de vrais clients.');
} catch (e) {
  journal.error((e as Error).message);
  process.exit(1);
}
