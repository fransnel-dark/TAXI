// Chauffeurs virtuels de démonstration : ils passent par la même API que l'application.
// Usage : npm run robots [nombre] [vitesse]      (vitesse 10 = dix fois plus vite que la réalité)
import { WebSocket } from 'ws';

const base = process.env.URL_API ?? 'http://localhost:3000', nombre = Math.min(5, Number(process.argv[2] ?? 3)), vitesse = Number(process.argv[3] ?? 10);
const { demo } = await (await fetch(`${base}/api/config`)).json() as { demo: boolean };
if (!demo) { console.error('Les robots ne conduisent qu’en mode démonstration.'); process.exit(1); }
const DEPARTS = [[-4.7868, 11.8662], [-4.7985, 11.8470], [-4.7915, 11.8830], [-4.8092, 11.8625], [-4.7672, 11.8730]] as const;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function robot(i: number) {
  const telephone = `05000001${i + 1}`, dire = (t: string) => console.log(`[chauffeur ${i + 1}] ${t}`);
  let jeton = '';
  const api = async (m: string, u: string, corps?: unknown) => {
    const r = await fetch(`${base}/api${u}`, { method: m, headers: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), 'content-type': 'application/json' }, body: corps ? JSON.stringify(corps) : undefined });
    const j = await r.json() as any;
    if (!r.ok) throw new Error(j.message);
    return j;
  };
  const { code_demo } = await api('POST', '/auth/code', { telephone, application: 'chauffeur' });
  jeton = (await api('POST', '/auth/verifier', { telephone, application: 'chauffeur', code: code_demo })).jeton;
  let [lat, lon] = DEPARTS[i]! as unknown as [number, number], arrive = false;
  await api('POST', '/chauffeur/ligne', { en_ligne: true, position: { lat, lon } });
  dire('en ligne');
  const w = new WebSocket(base.replace('http', 'ws') + '/temps-reel');
  w.on('open', () => w.send(JSON.stringify({ type: 'bonjour', jeton }))); w.on('error', () => undefined);
  const pas = (22 / 3.6) * 2 * vitesse / 111_000; // degrés parcourus en deux secondes
  const avancer = (v: { lat: number; lon: number }) => {
    const d = Math.hypot(v.lat - lat, v.lon - lon);
    if (d <= pas) { lat = v.lat; lon = v.lon; return true; }
    lat += (v.lat - lat) / d * pas; lon += (v.lon - lon) / d * pas; return false;
  };
  for (;;) {
    try {
      const e = await api('GET', '/chauffeur/etat'), m = e.mission;
      if (!e.en_ligne) await api('POST', '/chauffeur/ligne', { en_ligne: true, position: { lat, lon } });
      if (e.offre) { await dormir(2500); await api('POST', `/chauffeur/offres/${e.offre.id}/accepter`); dire(`accepte ${e.offre.depart_nom} → ${e.offre.arrivee_nom}, ${e.offre.prix} F`); }
      else if (m?.etat === 'acceptee' && avancer(m.depart_point)) { await api('POST', `/chauffeur/missions/${m.id}/sur-place`); dire('au point de départ'); }
      else if (m?.etat === 'sur_place') {
        // Le robot ne connaît pas le code : le passager le donne dans la vraie vie. En démonstration, il part après 8 secondes grâce à l'opérateur.
        await dormir(8000); await parOperateur(m.id, 'en_route'); arrive = false; dire('démarre');
      }
      else if (m?.etat === 'en_route' && avancer(m.arrivee_point) && !arrive) { arrive = true; if (m.type === 'colis') await parOperateur(m.id, 'arrivee'); else await api('POST', `/chauffeur/missions/${m.id}/arriver`, {}); dire('arrivé'); }
      else if (m?.etat === 'arrivee') { await dormir(4000); await api('POST', `/chauffeur/missions/${m.id}/payee`); dire(`payé ${m.prix} F`); }
    } catch (x) { dire((x as Error).message); await dormir(2000); }
    await api('POST', '/chauffeur/position', { lat, lon }).catch(() => undefined);
    await dormir(2000);
  }
}
let jetonOperateur = '';
async function parOperateur(id: string, vers: string) {
  const p = (u: string, corps: unknown) => fetch(`${base}/api${u}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(jetonOperateur ? { authorization: `Bearer ${jetonOperateur}` } : {}) }, body: JSON.stringify(corps) }).then(async (r) => { const j = await r.json() as any; if (!r.ok) throw new Error(j.message); return j; });
  if (!jetonOperateur) {
    const { code_demo } = await p('/auth/code', { telephone: '060000003', application: 'console' });
    jetonOperateur = (await p('/auth/verifier', { telephone: '060000003', application: 'console', code: code_demo })).jeton;
  }
  await p(`/console/courses/${id}/avancer`, { vers, motif: 'Démonstration : départ donné au robot' });
}
await Promise.all(Array.from({ length: nombre }, (_, i) => robot(i)));
