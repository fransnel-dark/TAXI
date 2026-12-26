import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import pg from 'pg';
import { creer } from '../src/application.js';
import { Bd } from '../src/bd.js';
import { lireConfig } from '../src/config.js';
import { migrer } from '../src/migrer.js';
import { Messages } from '../src/messages.js';
import { Paiements } from '../src/paiements.js';
import { Reglages } from '../src/reglages.js';
import { Repartition } from '../src/repartition.js';

// Une base par fichier de tests : ils tournent en même temps sans se gêner.
const URL_SERVEUR = process.env.TEST_DATABASE_URL ?? 'postgres://nazoya:nazoya@localhost:5432/nazoya_test';
const NOM_BD = `${new URL(URL_SERVEUR).pathname.slice(1)}_${basename(process.argv[1] ?? 'x').split('.')[0]!.replace(/\W/g, '')}`;
const URL_BD = Object.assign(new URL(URL_SERVEUR), { pathname: `/${NOM_BD}` }).toString();
export const LUMUMBA = { nom: 'Rond-point Lumumba', lat: -4.7876967, lon: 11.8650165 };
export const AEROPORT = { nom: 'Aéroport Agostinho-Neto', lat: -4.8157476, lon: 11.8853861 };
export const MARCHE = { nom: 'Grand Marché', lat: -4.7859156, lon: 11.8669782 };
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
export const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200, 1)]);

export async function banc(env: Record<string, string> = {}) {
  if (!NOM_BD.includes('_test_')) throw new Error('Le nom de la base de test doit finir par _test : elle est vidée à chaque fois.');
  const s = new pg.Client({ connectionString: URL_SERVEUR });
  await s.connect();
  if (!(await s.query('select 1 from pg_database where datname = $1', [NOM_BD])).rowCount) await s.query(`create database "${NOM_BD}"`);
  await s.end();
  const c = new pg.Client({ connectionString: URL_BD });
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();
  await migrer(URL_BD);
  const config = lireConfig({ MODE: 'demo', DATABASE_URL: URL_BD, SECRET: 'secret-de-test-0123456789', LIMITE_CODES_IP: '100000', DOSSIER_FICHIERS: mkdtempSync(join(tmpdir(), 'nazoya-')), ...env });
  const app = await creer(config, false);
  await app.listen(0);
  const base = `http://localhost:${(app.getHttpServer().address() as AddressInfo).port}`;
  const bd = app.get(Bd), rep = app.get(Repartition);

  async function api(jeton: string | null, methode: string, chemin: string, corps?: unknown) {
    const brut = Buffer.isBuffer(corps);
    const r = await fetch(`${base}/api${chemin}`, { method: methode, headers: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(corps === undefined ? {} : { 'content-type': brut ? 'application/octet-stream' : 'application/json' }) },
      body: corps === undefined ? undefined : brut ? new Uint8Array(corps) : JSON.stringify(corps) });
    const t = await r.text();
    return { s: r.status, c: (t && r.headers.get('content-type')?.includes('json') ? JSON.parse(t) : t) as any };
  }
  async function ok(jeton: string | null, methode: string, chemin: string, corps?: unknown) {
    const r = await api(jeton, methode, chemin, corps);
    if (r.s >= 300) throw new Error(`${methode} ${chemin} → ${r.s} ${JSON.stringify(r.c)}`);
    return r.c;
  }
  async function entrer(telephone: string, application: string): Promise<string> {
    await bd.exec(`update codes_connexion set cree_le = cree_le - interval '2 minutes' where telephone = '+242' || $1`, telephone);
    const { code_demo } = await ok(null, 'POST', '/auth/code', { telephone, application });
    return (await ok(null, 'POST', '/auth/verifier', { telephone, application, code: code_demo })).jeton;
  }
  let n = 0;
  async function passager(nom = 'Passager') {
    const tel = `0660${String(++n).padStart(5, '0')}`, jeton = await entrer(tel, 'passager');
    const moi = await ok(jeton, 'PATCH', '/moi', { nom });
    return { tel, jeton, id: moi.id as string };
  }
  async function operateur(role: 'operateur' | 'admin' = 'admin') {
    const tel = `0550${String(++n).padStart(5, '0')}`;
    await bd.exec(`insert into utilisateurs (telephone, nom, role_console) values ('+242' || $1, 'Opératrice', $2)`, tel, role);
    return { tel, jeton: await entrer(tel, 'console') };
  }
  async function chauffeurNu() {
    const i = ++n, tel = `0440${String(i).padStart(5, '0')}`, jeton = await entrer(tel, 'chauffeur');
    return { tel, jeton, id: (await ok(jeton, 'GET', '/moi')).id as string, i };
  }
  async function dossier(c: { jeton: string; i: number }) {
    await ok(c.jeton, 'PUT', '/chauffeur/dossier', { nom: `Chauffeur ${c.i}`, ville_id: 'pnr', plaque: `${c.i} AB 5`, modele: 'Toyota Corolla', couleur: 'bleu et blanc', numero_municipal: '' });
    for (const t of ['permis', 'carte_grise', 'assurance', 'identite', 'photo_vehicule'])
      await ok(c.jeton, 'POST', `/chauffeur/pieces/${t}${['permis', 'assurance'].includes(t) ? '?expire_le=2030-01-01' : ''}`, JPEG);
  }
  /** Chauffeur validé, crédité et en ligne à l'endroit donné. */
  async function chauffeur(admin: { jeton: string }, ou: { lat: number; lon: number } | null = LUMUMBA) {
    const c = await chauffeurNu();
    await dossier(c);
    for (const t of ['permis', 'carte_grise', 'assurance', 'identite', 'photo_vehicule']) await ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/pieces/${t}`, { statut: 'acceptee' });
    await ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/statut`, { statut: 'valide' });
    if (ou) await ok(c.jeton, 'POST', '/chauffeur/ligne', { en_ligne: true, position: { lat: ou.lat, lon: ou.lon } });
    return c;
  }
  let cle = 0;
  async function commander(p: { jeton: string }, extra: object = {}, depart: object = LUMUMBA, arrivee: object = AEROPORT) {
    const devis = await ok(p.jeton, 'POST', '/devis', { depart, arrivee });
    return ok(p.jeton, 'POST', '/missions', { devis_id: devis.id, cle: `cle-de-test-${++cle}`, ...extra });
  }
  const etat = (c: { jeton: string }) => ok(c.jeton, 'GET', '/chauffeur/etat');
  /** Mène une course jusqu'à l'état demandé. */
  async function mener(p: { jeton: string }, c: { jeton: string }, jusque: 'acceptee' | 'sur_place' | 'en_route' | 'arrivee' | 'payee', extra: object = {}) {
    const m = await commander(p, extra);
    await rep.tourner();
    const e = await etat(c);
    await ok(c.jeton, 'POST', `/chauffeur/offres/${e.offre.id}/accepter`);
    const code = (await ok(p.jeton, 'GET', `/missions/${m.id}`)).code_depart as string;
    for (const [nom, chemin, corps] of [['sur_place', 'sur-place', undefined], ['en_route', 'demarrer', { code }], ['arrivee', 'arriver', {}], ['payee', 'payee', undefined]] as const) {
      if (jusque === 'acceptee') break;
      await ok(c.jeton, 'POST', `/chauffeur/missions/${m.id}/${chemin}`, corps);
      if (nom === jusque) break;
    }
    return { id: m.id as string, code, prix: m.prix as number };
  }
  /** Les chauffeurs d'un test ne doivent pas répondre aux courses du suivant. */
  async function calme() {
    await bd.exec(`update chauffeurs set en_ligne = false`);
    await bd.exec(`update offres set reponse = 'retiree' where reponse = 'attente'`);
    await bd.exec(`update missions set etat = 'annulee' where etat in ('recherche', 'sans_chauffeur')`);
  }
  return { calme, base, app, bd, rep, config, api, ok, entrer, passager, operateur, chauffeurNu, dossier, chauffeur, commander, etat, mener,
    messages: app.get(Messages), paiements: app.get(Paiements), reglages: app.get(Reglages), fermer: () => app.close() };
}
export type Banc = Awaited<ReturnType<typeof banc>>;
export const attendre = async <T>(f: () => T | undefined | Promise<T | undefined>, ms = 4000): Promise<T> => {
  const fin = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v; if (Date.now() > fin) throw new Error('Rien reçu à temps'); await new Promise((r) => setTimeout(r, 25)); }
};
