import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { WebSocket } from 'ws';
import { attendre, banc, JPEG, LUMUMBA, type Banc } from './outils.js';

let b: Banc, admin: { jeton: string; tel: string };
before(async () => { b = await banc(); admin = await b.operateur(); });
after(() => b.fermer());
beforeEach(() => b.calme());

test('connexion : code faux, cinq essais, code à usage unique', async () => {
  const tel = '066123456', demander = () => b.ok(null, 'POST', '/auth/code', { telephone: tel, application: 'passager' });
  const { code_demo } = await demander();
  assert.equal((await b.api(null, 'POST', '/auth/code', { telephone: tel, application: 'passager' })).s, 429, 'pas deux codes en 40 secondes');
  const verifier = (code: string, application = 'passager') => b.api(null, 'POST', '/auth/verifier', { telephone: tel, application, code });
  const faux = code_demo === '000000' ? '111111' : '000000';
  assert.equal((await verifier(code_demo, 'chauffeur')).s, 401, 'un code vaut pour une seule application');
  for (let i = 0; i < 5; i++) assert.equal((await verifier(faux)).s, 401);
  assert.equal((await verifier(code_demo)).s, 401, 'bloqué après cinq essais');
  await b.bd.exec(`update codes_connexion set cree_le = cree_le - interval '1 minute'`);
  const neuf = (await demander()).code_demo;
  assert.equal((await verifier(neuf)).s, 200); assert.equal((await verifier(neuf)).s, 401, 'ne sert qu’une fois');
});

test('les codes et jetons ne sont jamais en clair dans la base', async () => {
  const p = await b.passager();
  await b.messages.envoyerEnAttente();
  const tout = JSON.stringify([await b.bd.tous('select * from sessions'), await b.bd.tous('select * from codes_connexion'), await b.bd.tous(`select * from messages where modele = 'code_connexion' and etat = 'envoye'`)]);
  assert.equal(tout.includes(p.jeton), false); assert.equal(/votre code est \d/.test(tout), false);
});

test('la console n’est ouverte qu’à l’équipe, et sans révéler qui en fait partie', async () => {
  await b.passager();
  const r = await b.ok(null, 'POST', '/auth/code', { telephone: '066000001', application: 'console' }).catch((e) => e);
  assert.ok(r.attente_s, 'même réponse que pour un vrai membre');
  assert.equal((await b.api(null, 'POST', '/auth/verifier', { telephone: '066000001', application: 'console', code: r.code_demo })).s, 401);
});

test('chaque application reste à sa place', async () => {
  const p = await b.passager(), c = await b.chauffeur(admin), op = await b.operateur('operateur');
  const interdits: [string, string, string, object?][] = [
    [p.jeton, 'GET', '/chauffeur/etat'], [p.jeton, 'GET', '/console/courses'], [c.jeton, 'GET', '/console/chauffeurs'], [c.jeton, 'GET', '/missions'], [c.jeton, 'POST', '/devis', {}],
    [op.jeton, 'GET', '/console/equipe'], [op.jeton, 'PUT', '/console/reglages', { taux_commission: 0 }], [op.jeton, 'PUT', '/console/tarifs', {}], [op.jeton, 'GET', '/console/journal'],
    [op.jeton, 'POST', `/console/chauffeurs/${c.id}/ecritures`, { type: 'bonus', montant: 5000, cle: 'bonus-0001' }]];
  for (const [j, m, u, corps] of interdits) assert.equal((await b.api(j, m, u, corps)).s, 403, `${m} ${u}`);
  for (const u of ['/moi', '/missions', '/console/courses', '/chauffeur/etat', '/reperes']) assert.equal((await b.api(null, 'GET', u)).s, 401, u);
  assert.equal((await b.api('faux', 'GET', '/moi')).s, 401);
});

test('retirer quelqu’un de l’équipe coupe sa session tout de suite', async () => {
  const op = await b.operateur('operateur');
  const id = (await b.ok(op.jeton, 'GET', '/moi')).id;
  await b.ok(admin.jeton, 'DELETE', `/console/equipe/${id}`);
  assert.equal((await b.api(op.jeton, 'GET', '/console/courses')).s, 401);
  assert.equal((await b.api(admin.jeton, 'DELETE', `/console/equipe/${(await b.ok(admin.jeton, 'GET', '/moi')).id}`)).s, 409, 'on ne se retire pas soi-même');
});

test('la course d’un autre est introuvable', async () => {
  const p = await b.passager(), q = await b.passager(), c = await b.chauffeur(admin), d = await b.chauffeur(admin, null);
  const { id } = await b.mener(p, c, 'acceptee');
  assert.equal((await b.api(q.jeton, 'GET', `/missions/${id}`)).s, 404); assert.equal((await b.api(q.jeton, 'POST', `/missions/${id}/annuler`, {})).s, 404); assert.equal((await b.api(q.jeton, 'POST', `/missions/${id}/sos`, {})).s, 404);
  assert.equal((await b.api(d.jeton, 'POST', `/chauffeur/missions/${id}/sur-place`)).s, 404);
  await b.ok(p.jeton, 'POST', `/missions/${id}/sos`, { point: { lat: LUMUMBA.lat, lon: LUMUMBA.lon } });
  const a = (await b.ok(admin.jeton, 'GET', '/console/alertes'))[0];
  assert.equal(a.type, 'sos'); assert.equal(a.passager_telephone, '+242' + p.tel); assert.ok(Math.abs(a.point.lat - LUMUMBA.lat) < 1e-6);
  await b.ok(p.jeton, 'POST', `/missions/${id}/annuler`, {});
});

test('dossier du chauffeur : complet, vérifié, puis en ligne', async () => {
  const c = await b.chauffeurNu();
  assert.equal((await b.api(c.jeton, 'POST', '/chauffeur/ligne', { en_ligne: true, position: LUMUMBA })).c.code, 'dossier');
  assert.equal((await b.api(c.jeton, 'POST', '/chauffeur/pieces/permis', JPEG)).c.code, 'date');
  assert.equal((await b.api(c.jeton, 'POST', '/chauffeur/pieces/permis?expire_le=2020-01-01', JPEG)).c.code, 'date');
  await b.dossier(c);
  assert.equal((await b.etat(c)).statut, 'a_verifier');
  const voir = await b.ok(admin.jeton, 'GET', `/console/chauffeurs/${c.id}`);
  assert.equal((await b.api(admin.jeton, 'GET', `/fichiers/${voir.pieces[0].fichier_id}`)).s, 200);
  assert.equal((await b.api((await b.passager()).jeton, 'GET', `/fichiers/${voir.pieces[0].fichier_id}`)).s, 404, 'les papiers restent privés');
  assert.equal((await b.api(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/statut`, { statut: 'valide' })).c.code, 'dossier', 'pas de validation sans pièces acceptées');
  await b.ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/pieces/permis`, { statut: 'refusee', motif: 'Photo floue' });
  let e = await b.etat(c); assert.equal(e.statut, 'incomplet'); assert.equal(e.pieces.find((p: any) => p.type === 'permis').motif, 'Photo floue');
  await b.ok(c.jeton, 'POST', '/chauffeur/pieces/permis?expire_le=2030-01-01', JPEG);
  for (const t of ['permis', 'carte_grise', 'assurance', 'identite', 'photo_vehicule']) await b.ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/pieces/${t}`, { statut: 'acceptee' });
  await b.ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/statut`, { statut: 'valide' });
  await b.ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/statut`, { statut: 'suspendu', motif: 'Plainte' });
  await b.ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/statut`, { statut: 'valide' });
  e = await b.etat(c); assert.equal(e.solde, 1000, 'un seul crédit de bienvenue');
  assert.equal((await b.ok(c.jeton, 'POST', '/chauffeur/ligne', { en_ligne: true, position: LUMUMBA })).en_ligne, true);
  await b.bd.exec(`update pieces set expire_le = current_date - 1 where chauffeur_id = $1 and type = 'assurance'`, c.id);
  await b.rep.menage();
  assert.equal((await b.etat(c)).en_ligne, false, 'assurance expirée : hors ligne');
  assert.equal((await b.api(c.jeton, 'POST', '/chauffeur/ligne', { en_ligne: true, position: LUMUMBA })).c.code, 'piece_expiree');
  const d = await b.chauffeurNu();
  assert.equal((await b.api(d.jeton, 'PUT', '/chauffeur/dossier', { nom: 'Copieur', ville_id: 'pnr', plaque: voir.plaque.toLowerCase(), modele: 'Toyota', couleur: 'bleu' })).c.code, 'plaque');
});

test('temps réel : jeton exigé, événements et position au bon passager seulement', async () => {
  const p = await b.passager(), q = await b.passager(), c = await b.chauffeur(admin);
  const ouvrir = (jeton: string) => { const w = new WebSocket(b.base.replace('http', 'ws') + '/temps-reel'), recus: any[] = []; w.on('open', () => w.send(JSON.stringify({ type: 'bonjour', jeton }))); w.on('message', (m) => recus.push(JSON.parse(String(m)))); return { w, recus }; };
  const refuse = ouvrir('faux'); const code = await new Promise((r) => refuse.w.on('close', r)); assert.equal(code, 4401);
  const wp = ouvrir(p.jeton), wq = ouvrir(q.jeton), wc = ouvrir(c.jeton), wa = ouvrir(admin.jeton);
  await attendre(() => [wp, wq, wc, wa].every((x) => x.recus.some((m) => m.type === 'bienvenue')));
  const m = await b.commander(p); await b.rep.tourner();
  const o = await attendre(() => wc.recus.find((x) => x.type === 'offre' && x.id));
  await b.ok(c.jeton, 'POST', `/chauffeur/offres/${o.id}/accepter`);
  await attendre(() => wp.recus.find((x) => x.type === 'mission' && x.id === m.id && x.etat === 'acceptee'));
  await attendre(() => wa.recus.find((x) => x.type === 'mission' && x.id === m.id && x.etat === 'acceptee'));
  wc.w.send(JSON.stringify({ type: 'position', lat: -4.79, lon: 11.866, cap: 90 }));
  assert.deepEqual(await attendre(() => wp.recus.find((x) => x.type === 'position')), { type: 'position', mission_id: m.id, lat: -4.79, lon: 11.866, cap: 90 });
  assert.equal(wq.recus.length, 1, 'l’autre passager n’a rien reçu');
  for (const x of [wp, wq, wc, wa]) x.w.close();
});

test('supprimer son compte efface l’identité et les papiers, pas la comptabilité', async () => {
  const c = await b.chauffeur(admin), p = await b.passager();
  const { id } = await b.mener(p, c, 'arrivee');
  assert.equal((await b.api(c.jeton, 'DELETE', '/moi')).c.code, 'course_en_cours');
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/payee`);
  const fichiers = () => readdirSync(b.config.DOSSIER_FICHIERS, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
  const avant = fichiers();
  await b.ok(c.jeton, 'DELETE', '/moi');
  assert.equal(fichiers(), avant - 5); assert.equal((await b.api(c.jeton, 'GET', '/moi')).s, 401);
  assert.equal((await b.bd.tous('select 1 from ecritures where chauffeur_id = $1', c.id)).length, 2);
  assert.equal((await b.bd.tous('select 1 from utilisateurs where telephone = $1', '+242' + c.tel)).length, 0);
});

test('recherche de lieux : accents oubliés et fautes de frappe', async () => {
  const { jeton } = await b.passager();
  const noms = async (q: string) => (await b.ok(jeton, 'GET', '/reperes?q=' + encodeURIComponent(q))).map((r: any) => r.nom);
  assert.equal((await noms('rond point lumumba'))[0], 'Rond-point Lumumba'); assert.ok((await noms('lumunba')).includes('Rond-point Lumumba')); assert.ok((await noms('tie tie')).some((n: string) => n.includes('Tié-Tié')));
  assert.ok((await noms('aeroport'))[0].startsWith('Aéroport')); assert.deepEqual(await noms(`'; drop table missions; --`), []);
  assert.equal((await b.ok(jeton, 'GET', `/reperes?lat=${LUMUMBA.lat}&lon=${LUMUMBA.lon}`))[0].distance_m < 50, true);
});

test('démonstration : page d’accueil, et un testeur éloigné conduit depuis Pointe-Noire', async () => {
  const page = await (await fetch(`${b.base}/`)).text();
  assert.match(page, /Essayer Nazoya/); assert.equal(page.includes('.apk'), false, 'pas de lien mort sans APK_URL');
  const c = await b.chauffeur(admin, { lat: 48.85, lon: 2.35 });
  const vu = (await b.ok(admin.jeton, 'GET', '/console/carte')).chauffeurs.find((x: any) => x.id === c.id);
  assert.ok(Math.abs(vu.point.lat + 4.7868) < 1e-4 && Math.abs(vu.point.lon - 11.8662) < 1e-4);
});
