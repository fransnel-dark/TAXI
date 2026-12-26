// Compare les distances par les rues (OSRM) avec l'estimation utilisée quand OSRM est absent ou en panne.
// Usage : OSRM_URL=http://localhost:5000 node essais/itineraires.mjs   (après « npm run build » dans serveur/)
import { Itineraires, trajetEstime } from '../serveur/dist/src/itineraires.js';
const VILLES = {
  'Pointe-Noire': [[-4.7877, 11.865], [-4.8157, 11.8854], [-4.7859, 11.867], [-4.7915, 11.883], [-4.7985, 11.847], [-4.76, 11.87], [-4.775, 11.9]],
  Brazzaville: [[-4.2694, 15.2832], [-4.2517, 15.253], [-4.26, 15.265], [-4.235, 15.275], [-4.285, 15.245], [-4.22, 15.255]],
};
const it = new Itineraires({ OSRM_URL: process.env.OSRM_URL }, { valeurs: async () => ({ vitesse_ville: 22 }) });
for (const [ville, brut] of Object.entries(VILLES)) {
  const pts = brut.map(([lat, lon]) => ({ lat, lon })), rd = [], rt = [];
  for (const b of pts) {
    const autres = pts.filter((p) => p !== b), rues = await it.vers(autres, b);
    autres.forEach((a, i) => { const e = trajetEstime(a, b); rd.push(rues[i].distance_m / e.distance_m); rt.push(rues[i].duree_s / e.duree_s); });
  }
  const m = (l) => [...l].sort((a, b) => a - b), f = (l) => `médiane ${m(l)[l.length >> 1].toFixed(2)}, de ${m(l)[0].toFixed(2)} à ${m(l).at(-1).toFixed(2)}`;
  console.log(`${ville}, ${rd.length} trajets. Rues / estimation : distance ${f(rd)} ; durée ${f(rt)}`);
  if (rd.every((x) => Math.abs(x - 1) < 0.001)) { console.error('OSRM n’a pas répondu : seule l’estimation a servi.'); process.exit(1); }
}
