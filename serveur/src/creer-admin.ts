// Usage : npm run admin -- "06 400 00 00" "Nom de la personne"
import pg from 'pg';
import { normaliserTelephone } from './securite.js';

const [tel, nom] = process.argv.slice(2);
const telephone = normaliserTelephone(tel ?? '');
if (!telephone || !nom) { console.error('Usage : npm run admin -- "06 400 00 00" "Nom de la personne"'); process.exit(1); }
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
await c.query(`insert into utilisateurs (telephone, nom, role_console) values ($1, $2, 'admin') on conflict (telephone) do update set role_console = 'admin', nom = $2`, [telephone, nom]);
await c.end();
console.log(`${nom} (${telephone}) peut se connecter à la console comme administrateur.`);
