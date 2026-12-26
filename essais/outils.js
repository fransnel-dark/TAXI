// Outils communs : ouvre les vraies applis dans Chromium et les pilote par leur arbre d'accessibilité.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const D = path.join(__dirname, 'captures/'), H = process.env.URL_ESSAI || 'http://localhost:3000';
fs.mkdirSync(D, { recursive: true });
exports.D = D; exports.H = H;
exports.lancer = () => chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
exports.fautes = [];
exports.ouvrir = async (b, nom, lat, lon) => {
  const c = await b.newContext({ ignoreHTTPSErrors: H.startsWith('https://localhost'), viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, geolocation: { latitude: lat, longitude: lon }, permissions: ['geolocation', 'microphone', 'clipboard-read', 'clipboard-write'], locale: 'fr-FR' });
  const p = await c.newPage(); p.nom = nom; p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => exports.fautes.push(nom + ' ' + (e.stack || e.message).slice(0, 700)));
  p.on('console', (m) => m.type() === 'error' && exports.fautes.push(nom + ' ' + m.text().slice(0, 500)));
  await p.goto(`${H}/${nom}/`); return p;
};
// Flutter expose les textes et boutons dans l'arbre d'accessibilité.
exports.bouton = (p, t) => p.getByRole('button', { name: t }).first();
exports.toucher = async (p, t) => { const l = exports.bouton(p, t); await l.waitFor({ state: 'attached', timeout: 12000 }); await l.click({ timeout: 8000 }); };
exports.voir = (p, t, ms = 12000) => p.waitForFunction(([s, r]) => { const f = r ? (x) => new RegExp(s).test(x) : (x) => x.includes(s);
  return [...document.querySelectorAll('flt-semantics-host [aria-label], flt-semantics-host span, flt-semantics-host :is(h1, h2, h3, h4, h5, h6), flt-semantics-host flt-semantics')].some((e) => f(e.getAttribute('aria-label') || '') || f(e.children.length ? '' : e.textContent)); }, t instanceof RegExp ? [t.source, true] : [t, false], { timeout: ms, polling: 100 }).catch(() => { throw new Error(p.nom + ' : jamais vu ' + t); });
exports.photo = async (p, n) => { await p.waitForTimeout(450); await p.screenshot({ path: `${D}${n}.png` }); };
exports.ecrire = async (p, label, v) => { const l = p.getByLabel(label).first(); await l.waitFor({ state: 'attached', timeout: 8000 }); await l.focus(); await p.waitForTimeout(150); await p.keyboard.type(v, { delay: 15 }); };
exports.entrer = async (p, tel) => {
  await exports.voir(p, 'Votre numéro', 20000); await exports.ecrire(p, /Téléphone/, tel); await exports.toucher(p, 'Recevoir le code');
  const code = await exports.texte(p, /le code est (\d{6})/); await exports.ecrire(p, /Code à 6 chiffres/, code); await exports.toucher(p, 'Entrer');
};
exports.texte = async (p, r) => { await exports.voir(p, r); return p.evaluate((s) => { for (const e of document.querySelectorAll('flt-semantics-host [aria-label], flt-semantics-host span, flt-semantics-host :is(h1, h2, h3, h4, h5, h6)')) { const m = new RegExp(s).exec((e.getAttribute('aria-label') || '') + ' ' + e.textContent); if (m) return m[1] ?? m[0]; } }, r.source); };

const t0 = Date.now();
exports.etape = (t) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5) + ' s  ' + t);
const deux = () => String(Math.floor(Math.random() * 100)).padStart(2, '0');
exports.numero = (prefixe) => `${prefixe} ${String(Date.now() % 1000).padStart(3, '0')} ${deux()} ${deux()}`;
exports.api = async (jeton, u, corps, m = corps ? 'POST' : 'GET') => (await fetch(H + '/api' + u, { method: m, headers: { 'content-type': 'application/json', ...(jeton ? { authorization: 'Bearer ' + jeton } : {}) }, body: corps ? JSON.stringify(corps) : undefined })).json();
// Des scénarios lancés ensemble demandent un code au même numéro : le dernier annule les autres, donc on insiste.
exports.jetonDe = async (telephone, application) => {
  for (let i = 0; i < 12; i++) {
    const { code_demo } = await exports.api(null, '/auth/code', { telephone, application }), { jeton } = await exports.api(null, '/auth/verifier', { telephone, application, code: code_demo });
    if (jeton) return jeton;
    await new Promise((r) => setTimeout(r, 100 + Math.random() * 400));
  }
  throw new Error('connexion impossible pour ' + telephone);
};
/** Ouvre les deux applis, chacune connectée, le chauffeur en ligne. */
exports.paire = async (b, prenom, chauffeur, lat, lon) => {
  const [pa, ch] = await Promise.all([exports.ouvrir(b, 'passager', lat, lon), exports.ouvrir(b, 'chauffeur', lat + 0.0005, lon)]);
  await Promise.all([
    exports.entrer(pa, exports.numero('06')).then(async () => { await exports.voir(pa, 'Comment vous appelez-vous ?'); await exports.ecrire(pa, 'Votre nom', prenom); await exports.toucher(pa, 'Continuer'); await exports.voir(pa, 'Où allez-vous ?'); }),
    exports.entrer(ch, chauffeur).then(() => exports.toucher(ch, 'Passer en ligne')).then(() => exports.voir(ch, 'Vous êtes en ligne'))]);
  return [pa, ch];
};
exports.trajet = async (pa, vers, nom) => { await exports.toucher(pa, /Choisir le départ/); await exports.toucher(pa, /Ma position/); await exports.toucher(pa, /Choisir l.arrivée/); await exports.ecrire(pa, /Marché, rond-point/, vers); await pa.waitForTimeout(600); await exports.toucher(pa, nom); await exports.voir(pa, /libre/); };
exports.code = async (pa) => (await exports.texte(pa, /Code (\d \d \d \d)/)).replace(/\D/g, '');
/** Joue un scénario : code de sortie 1 et captures d'écran s'il échoue ou si une appli a levé une erreur. */
exports.jouer = async (nom, f) => {
  const b = await exports.lancer(); let rate = false;
  try { await f(b); exports.etape(nom + ' : réussi'); }
  catch (e) { rate = true; console.error(nom + ' : ÉCHEC\n' + String(e.message).slice(0, 700)); let i = 0; for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${D}echec-${nom}-${i++}.png` }).catch(() => {}); }
  const graves = exports.fautes.filter((x) => !/ERR_INTERNET_DISCONNECTED/.test(x)); if (graves.length) { rate = true; console.error(graves); }
  await b.close(); process.exit(rate ? 1 : 0);
};
