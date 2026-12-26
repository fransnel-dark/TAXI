import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lireConfig } from '../src/config.js';
import { typeReel } from '../src/fichiers.js';
import { trajetEstime } from '../src/itineraires.js';
import { estNuit, prixDistance } from '../src/lieux.js';
import { normaliserTelephone } from '../src/securite.js';

test('les numéros congolais sont reconnus sous toutes leurs formes', () => {
  for (const v of ['064000000', '06 400 00 00', '+242 06 400 00 00', '00242064000000', '242064000000']) assert.equal(normaliserTelephone(v), '+242064000000');
  for (const v of ['', '64000000', '074000000', '0640000001', '+33612345678', 'abc']) assert.equal(normaliserTelephone(v), undefined, v);
});
test('le prix à la distance est arrondi à la centaine du dessus', () => {
  const v = { prix_base: 1000, km_inclus: 5, prix_km_sup: 200 };
  assert.equal(prixDistance(v, 1200), 1000);
  assert.equal(prixDistance(v, 5000), 1000);
  assert.equal(prixDistance(v, 5010), 1100);
  assert.equal(prixDistance(v, 8000), 1600);
});
test('la nuit peut passer minuit', () => {
  const v = { nuit_debut: 22, nuit_fin: 5 };
  assert.deepEqual([21, 22, 0, 4, 5, 12].map((h) => estNuit(v, h)), [false, true, true, true, false, false]);
  assert.equal(estNuit({ nuit_debut: 0, nuit_fin: 0 }, 3), false);
});
test('distance estimée entre Lumumba et l’aéroport', () => {
  const t = trajetEstime({ lat: -4.7876967, lon: 11.8650165 }, { lat: -4.8157476, lon: 11.8853861 });
  assert.ok(t.distance_m > 5000 && t.distance_m < 5800, String(t.distance_m)); // 3,85 km à vol d'oiseau × 1,4
});
test('le type d’un fichier se lit dans son contenu', () => {
  assert.equal(typeReel(Buffer.from('<html><script>alert(1)</script></html>')), undefined);
  assert.equal(typeReel(Buffer.concat([Buffer.from('%PDF-1.7'), Buffer.alloc(20)])), 'application/pdf');
});
test('la production refuse de démarrer mal configurée', () => {
  const bon = { MODE: 'production', DATABASE_URL: 'postgres://x', SECRET: 's'.repeat(40), URL_PUBLIQUE: 'https://exemple.cg', WHATSAPP_JETON: 'x', WHATSAPP_NUMERO_ID: '1' };
  assert.equal(lireConfig(bon).demo, false);
  assert.equal(lireConfig({ ...bon, MODE: undefined }).demo, false, 'sans MODE, on est en production');
  for (const m of [{ WHATSAPP_JETON: '' }, { SECRET: 's'.repeat(20) }, { URL_PUBLIQUE: 'http://exemple.cg' }, { DATABASE_URL: '' }]) assert.throws(() => lireConfig({ ...bon, ...m }));
});
