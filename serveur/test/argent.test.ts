import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { banc, type Banc } from './outils.js';

// Faux pawaPay, faux WhatsApp et faux Twilio : on vérifie ce qui part vraiment sur le réseau.
type Appel = { methode: string; url: string; auth?: string; corps: any };
const appels: Appel[] = [];
let reponse: (a: Appel) => { s: number; c: object } = () => ({ s: 200, c: {} });
let serveur: Server, b: Banc, admin: { jeton: string };
before(async () => {
  serveur = createServer((q, r) => { let t = ''; q.on('data', (d) => (t += d)); q.on('end', () => {
    const a = { methode: q.method!, url: q.url!, auth: q.headers.authorization, corps: q.headers['content-type']?.includes('json') ? JSON.parse(t || '{}') : Object.fromEntries(new URLSearchParams(t)) };
    appels.push(a); const x = reponse(a); r.writeHead(x.s, { 'content-type': 'application/json' }).end(JSON.stringify(x.c)); }); });
  await new Promise<void>((r) => serveur.listen(0, r));
  const url = `http://localhost:${(serveur.address() as AddressInfo).port}`;
  b = await banc({ PAWAPAY_JETON: 'jeton-pawapay', PAWAPAY_URL: url });
  admin = await b.operateur();
});
after(async () => { await b.fermer(); serveur.close(); });
const solde = async (id: string) => (await b.bd.un<{ s: number }>('select solde($1) as s', id))!.s;
const reveiller = () => b.bd.exec(`update recharges set prochaine_le = now() where etat = 'attente'`);

test('recharge pawaPay : demande exacte, crédit après confirmation, une seule fois', async () => {
  const c = await b.chauffeur(admin, null); appels.length = 0;
  let etat: object = { status: 'FOUND', data: { status: 'PROCESSING' } };
  reponse = (a) => ({ s: 200, c: a.methode === 'POST' ? { depositId: a.corps.depositId, status: 'ACCEPTED' } : etat });
  const r = await b.ok(c.jeton, 'POST', '/chauffeur/recharges', { operateur: 'mtn', telephone: '06 400 00 01', montant: 5000 });
  assert.equal(r.etat, 'attente');
  assert.deepEqual(appels[0], { methode: 'POST', url: '/v2/deposits', auth: 'Bearer jeton-pawapay', corps: { depositId: r.id, amount: '5000', currency: 'XAF', customerMessage: 'Recharge solde',
    payer: { type: 'MMO', accountDetails: { phoneNumber: '242064000001', provider: 'MTN_MOMO_COG' } } } });
  assert.equal((await b.api(c.jeton, 'POST', '/chauffeur/recharges', { operateur: 'mtn', telephone: '064000001', montant: 5000 })).c.code, 'recharge_en_cours');
  // Une fausse notification « payé » envoyée par n'importe qui ne crédite rien : on redemande à pawaPay.
  await b.ok(null, 'POST', '/paiements/pawapay', { depositId: r.id, status: 'COMPLETED', amount: '5000' });
  await b.paiements.verifierEnAttente();
  assert.equal(await solde(c.id), 1000);
  etat = { status: 'FOUND', data: { status: 'COMPLETED', amount: '5000' } };
  await b.ok(null, 'POST', '/paiements/pawapay', { depositId: r.id });
  await Promise.all([b.paiements.verifierEnAttente(), b.paiements.verifierEnAttente()]);
  await Promise.all([1, 2, 3].map(() => b.paiements.conclure(r.id, { etat: 'reussie', montant: 5000 })));
  assert.equal(await solde(c.id), 6000);
});

test('recharge refusée : motif clair, aucun crédit', async () => {
  const c = await b.chauffeur(admin, null);
  reponse = () => ({ s: 200, c: { status: 'REJECTED', failureReason: { failureCode: 'PAYER_NOT_FOUND' } } });
  const r = await b.ok(c.jeton, 'POST', '/chauffeur/recharges', { operateur: 'airtel', telephone: '05 500 00 01', montant: 2000 });
  assert.equal(r.etat, 'echouee'); assert.match(r.motif, /pas de compte Mobile Money/); assert.equal(await solde(c.id), 1000);
  assert.equal(appels.at(-1)!.corps.payer.accountDetails.provider, 'AIRTEL_COG');
  assert.equal((await b.api(c.jeton, 'POST', '/chauffeur/recharges', { operateur: 'mtn', telephone: '064000001', montant: 200 })).c.code, 'montant');
});

test('panne pendant la demande : on ne conclut pas à un échec, l’argent est retrouvé', async () => {
  const c = await b.chauffeur(admin, null);
  reponse = () => ({ s: 500, c: { failureReason: { failureCode: 'UNKNOWN_ERROR' } } });
  const r = await b.ok(c.jeton, 'POST', '/chauffeur/recharges', { operateur: 'mtn', telephone: '064000001', montant: 3000 });
  assert.equal(r.etat, 'attente');
  await reveiller(); await b.paiements.verifierEnAttente(); assert.equal((await b.ok(c.jeton, 'GET', `/chauffeur/recharges/${r.id}`)).etat, 'attente');
  reponse = () => ({ s: 200, c: { status: 'FOUND', data: { status: 'COMPLETED', amount: '3000' } } });
  await reveiller(); await b.paiements.verifierEnAttente(); assert.equal(await solde(c.id), 4000);
});

test('demande jamais arrivée : abandonnée après deux minutes ; montant différent : alerte', async () => {
  const c = await b.chauffeur(admin, null);
  reponse = (a) => a.methode === 'POST' ? { s: 500, c: {} } : { s: 200, c: { status: 'NOT_FOUND' } };
  const r = await b.ok(c.jeton, 'POST', '/chauffeur/recharges', { operateur: 'mtn', telephone: '064000001', montant: 3000 });
  await reveiller(); await b.paiements.verifierEnAttente(); assert.equal((await b.ok(c.jeton, 'GET', `/chauffeur/recharges/${r.id}`)).etat, 'attente');
  await b.bd.exec(`update recharges set cree_le = now() - interval '3 minutes', prochaine_le = now() where id = $1`, r.id);
  await b.paiements.verifierEnAttente(); assert.equal((await b.ok(c.jeton, 'GET', `/chauffeur/recharges/${r.id}`)).etat, 'echouee');
  reponse = (a) => ({ s: 200, c: a.methode === 'POST' ? { status: 'ACCEPTED' } : { status: 'FOUND', data: { status: 'COMPLETED', amount: '100' } } });
  const x = await b.ok(c.jeton, 'POST', '/chauffeur/recharges', { operateur: 'mtn', telephone: '064000001', montant: 3000 });
  await reveiller(); await b.paiements.verifierEnAttente(); await new Promise((f) => setTimeout(f, 100));
  assert.equal(await solde(c.id), 1000); assert.ok((await b.ok(admin.jeton, 'GET', '/console/alertes')).some((a: any) => a.type === 'recharge' && a.detail.includes(x.id)));
});

test('le livre de comptes ne se modifie pas, même en SQL', async () => {
  const c = await b.chauffeur(admin, null);
  await assert.rejects(b.bd.exec('update ecritures set montant = 99999 where chauffeur_id = $1', c.id), /ne se modifie pas/);
  await assert.rejects(b.bd.exec('delete from ecritures where chauffeur_id = $1', c.id), /ne se modifie pas/);
  const depot = { type: 'caisse', montant: 2000, cle: 'depot-0001' };
  await Promise.all([1, 2, 3].map(() => b.ok(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/ecritures`, depot)));
  assert.equal(await solde(c.id), 3000, 'triple clic, un seul dépôt');
  assert.equal((await b.api(admin.jeton, 'POST', `/console/chauffeurs/${c.id}/ecritures`, { type: 'caisse', montant: -2000, cle: 'depot-0002' })).s, 400);
});

test('WhatsApp puis SMS en secours, en mode production', async () => {
  const url = b.config.PAWAPAY_URL;
  await b.fermer();
  b = await banc({ MODE: 'production', SECRET: 's'.repeat(40), URL_PUBLIQUE: 'https://exemple.cg', WHATSAPP_JETON: 'wa', WHATSAPP_NUMERO_ID: '123', WHATSAPP_URL: url, TWILIO_SID: 'AC1', TWILIO_JETON: 'tw', TWILIO_EXPEDITEUR: 'Nazoya', TWILIO_URL: url });
  appels.length = 0; reponse = () => ({ s: 200, c: {} });
  const r = await b.ok(null, 'POST', '/auth/code', { telephone: '06 611 11 11', application: 'passager' });
  assert.equal('code_demo' in r, false, 'jamais de code dans la réponse en production');
  await b.messages.envoyerEnAttente();
  const w = appels[0]!; assert.equal(w.url, '/123/messages'); assert.equal(w.auth, 'Bearer wa');
  const code = w.corps.template.components[0].parameters[0].text; assert.match(code, /^\d{6}$/);
  assert.deepEqual(w.corps, { messaging_product: 'whatsapp', to: '242066111111', type: 'template', template: { name: 'code_connexion', language: { code: 'fr' }, components: [
    { type: 'body', parameters: [{ type: 'text', text: code }] }, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }] } });
  assert.equal((await b.api(null, 'POST', '/auth/verifier', { telephone: '066111111', application: 'passager', code })).s, 200);
  appels.length = 0; reponse = (a) => a.url.startsWith('/2010') ? { s: 201, c: {} } : { s: 400, c: { error: { message: 'numéro sans WhatsApp' } } };
  await b.ok(null, 'POST', '/auth/code', { telephone: '06 622 22 22', application: 'passager' }); await b.messages.envoyerEnAttente();
  assert.equal(appels[1]!.url, '/2010-04-01/Accounts/AC1/Messages.json'); assert.equal(appels[1]!.corps.To, '+242066222222'); assert.match(appels[1]!.corps.Body, /votre code est \d{6}/);
  assert.equal((await b.bd.un(`select canal from messages where telephone = '+242066222222'`))!.canal, 'sms');
  assert.equal((await b.ok(null, 'GET', '/config')).mobile_money, false, 'sans pawaPay, la recharge reste fermée');
});
