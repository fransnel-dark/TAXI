// Prépare une base de démonstration : équipe, chauffeurs validés et quelques jours de courses. Refuse de toucher une vraie base.
import pg from 'pg';
import { lireConfig } from './config.js';
import { migrer } from './migrer.js';

const config = lireConfig();
if (!config.demo) { console.error('Ce script ne marche qu’avec MODE=demo.'); process.exit(1); }
await migrer(config.DATABASE_URL);
const c = new pg.Client({ connectionString: config.DATABASE_URL });
await c.connect();
if ((await c.query(`select 1 from messages where canal in ('whatsapp', 'sms') limit 1`)).rowCount) { console.error('Cette base a déjà envoyé de vrais messages : ce n’est pas une base de démonstration, je n’y touche pas.'); process.exit(1); }

const EQUIPE = [['+242060000001', 'Responsable (démo)', 'admin'], ['+242060000002', 'Opératrice (démo)', 'operateur'], ['+242060000003', 'Robot (démo)', 'operateur']];
const CHAUFFEURS: [string, string, string, string, string, number, number][] = [
  ['+242050000011', 'Chauffeur démo 1', '101 DEMO 5', 'Toyota Corolla', 'bleu et blanc', -4.7868, 11.8662],
  ['+242050000012', 'Chauffeur démo 2', '102 DEMO 5', 'Toyota Corolla', 'bleu et blanc', -4.7985, 11.8470],
  ['+242050000013', 'Chauffeur démo 3', '103 DEMO 5', 'Toyota Starlet', 'bleu et blanc', -4.7915, 11.8830],
  ['+242050000014', 'Chauffeur démo 4', '104 DEMO 5', 'Toyota Yaris', 'bleu et blanc', -4.8092, 11.8625],
  ['+242050000015', 'Chauffeur démo 5', '105 DEMO 5', 'Hyundai i10', 'bleu et blanc', -4.7672, 11.8730],
];
await c.query('begin');
for (const [t, n, r] of EQUIPE) await c.query('insert into utilisateurs (telephone, nom, role_console) values ($1, $2, $3) on conflict (telephone) do update set nom = $2, role_console = $3', [t, n, r]);
for (const [t, n, plaque, modele, couleur, lat, lon] of CHAUFFEURS) {
  const { rows } = await c.query('insert into utilisateurs (telephone, nom) values ($1, $2) on conflict (telephone) do nothing returning id', [t, n]);
  if (!rows[0]) continue;
  const id = rows[0].id;
  await c.query(`insert into chauffeurs (utilisateur_id, ville_id, statut, valide_le, point) values ($1, 'pnr', 'valide', now(), st_setsrid(st_makepoint($2, $3), 4326)::geography)`, [id, lon, lat]);
  await c.query('insert into vehicules (chauffeur_id, plaque, modele, couleur) values ($1, $2, $3, $4)', [id, plaque, modele, couleur]);
  await c.query(`insert into ecritures (chauffeur_id, type, montant, motif) values ($1, 'bienvenue', 1000, 'Crédit de bienvenue'), ($1, 'caisse', 4000, 'Dépôt au bureau (démo)')`, [id]);
}
await c.query('commit');
await c.end();
console.log(`Démonstration prête.
  Console          06 000 00 01 (responsable) ou 06 000 00 02 (opératrice)
  Appli chauffeur  05 000 00 11 à 05 000 00 15
  Appli passager   n'importe quel numéro congolais, par exemple 06 600 00 01
Le code de connexion s'affiche à l'écran en mode démonstration.`);
