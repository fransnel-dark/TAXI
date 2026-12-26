import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/lexend/index.css';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, connecte, entrer, ouvrirDirect, quandSortie, sortir, useDirect, useDonnees, useEnLigne } from './api';
import { Champ, Contexte, Erreur, Formulaire, Vide } from './composants';
import { Chauffeurs } from './pages/Chauffeurs';
import { Courses } from './pages/Courses';
import { Prix, Reglages, Reperes } from './pages/Gestion';
import { Alertes, Messages, Tableau } from './pages/Suivi';
import './style.css';

const lire = () => { const [page = 'courses', id] = location.hash.replace(/^#\/?/, '').split('/'); return { page: page || 'courses', id: id || undefined }; };
const MENU: [string, string, boolean?][] = [['courses', 'Courses'], ['alertes', 'Alertes'], ['chauffeurs', 'Chauffeurs'], ['activite', 'Activité'], ['prix', 'Prix'], ['reperes', 'Repères'], ['messages', 'Messages'], ['reglages', 'Réglages', true]];

/** Deux notes brèves ; trois séries pour un SOS. */
function sonner(fort: boolean) {
  try {
    const c = new AudioContext();
    for (let i = 0; i < (fort ? 6 : 2); i++) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = i % 2 ? 660 : 880; g.gain.value = 0.18; o.connect(g).connect(c.destination); o.start(c.currentTime + i * 0.22); o.stop(c.currentTime + i * 0.22 + 0.16); }
    setTimeout(() => void c.close(), 2500);
  } catch { /* le navigateur refuse le son avant le premier clic : l'alerte reste visible */ }
}

function Console() {
  const [r, setR] = useState(lire), [toast, setToast] = useState<{ t: string; mal?: boolean } | null>(null), { donnees: config, erreur: e1, recharger } = useDonnees<any>('/config'), { donnees: moi, erreur: e2 } = useDonnees<any>('/moi'), enLigne = useEnLigne();
  const { donnees: alertes, recharger: revoir } = useDonnees<any[]>('/console/alertes', ['alerte', 'mission']), ouvertes = alertes?.filter((a) => !a.traitee_le) ?? [], connues = useRef<Set<string> | null>(null);
  useEffect(() => { const f = () => { setR(lire()); scrollTo(0, 0); }; addEventListener('hashchange', f); ouvrirDirect(); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.mal ? 6000 : 3000); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { if (!alertes) return; const n = ouvertes.filter((a) => connues.current && !connues.current.has(a.id)); if (n.length) sonner(n.some((a) => a.type === 'sos')); connues.current = new Set(alertes.map((a) => a.id)); document.title = ouvertes.length ? `(${ouvertes.length}) Console Nazoya` : 'Console Nazoya'; }, [alertes]);
  useDirect((e) => { if (e.type === 'alerte') void revoir(); });
  useEffect(() => { document.querySelector('nav [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [r.page, !config, !moi]);
  if (e1 || e2) return <main><Erreur e={(e1 ?? e2)!} refaire={recharger} /></main>;
  if (!config || !moi) return <main><Vide>Chargement…</Vide></main>;
  return <Contexte.Provider value={{ config, moi, dire: (t, mal) => setToast({ t, mal }) }}><div className="app">
    <nav aria-label="Menu"><div className="mot"><img src="./icone.svg" alt="" /><span>Nazoya</span></div>{MENU.filter((m) => !m[2] || moi.role === 'admin').map(([c, n]) => <a key={c} href={`#/${c}`} aria-current={r.page === c ? 'page' : undefined}>{n}{c === 'alertes' && ouvertes.length > 0 && <span className="compte" aria-label={`${ouvertes.length} à traiter`}>{ouvertes.length}</span>}</a>)}
      <div className="pied"><div className={`lampe ${enLigne ? '' : 'non'}`}>{enLigne ? 'En direct' : 'Reconnexion…'}</div>{moi.nom}<br /><button onClick={() => { void api('POST', '/auth/sortir').catch(() => undefined).finally(sortir); }}>Se déconnecter</button></div></nav>
    <div>{config.demo && <div className="demo">Mode démonstration : aucun message ne part et aucun argent ne bouge.</div>}<main>
      {r.page === 'courses' && <Courses id={r.id} />}{r.page === 'alertes' && <Alertes />}{r.page === 'chauffeurs' && <Chauffeurs id={r.id} />}{r.page === 'activite' && <Tableau />}{r.page === 'prix' && <Prix />}{r.page === 'reperes' && <Reperes />}{r.page === 'messages' && <Messages />}{r.page === 'reglages' && moi.role === 'admin' && <Reglages />}
    </main></div></div><div aria-live="polite">{toast && <div className={`toast ${toast.mal ? 'mal' : ''}`}>{toast.t}</div>}</div></Contexte.Provider>;
}

function Porte({ ouvrir }: { ouvrir: () => void }) {
  const [t, setT] = useState(''), [code, setCode] = useState(''), [envoye, setEnvoye] = useState<{ code_demo?: string } | null>(null);
  return <div className="porte"><Formulaire key={envoye ? 2 : 1} bouton={envoye ? 'Entrer' : 'Recevoir un code'} envoyer={async () => {
    if (!envoye) return setEnvoye(await api('POST', '/auth/code', { telephone: t, application: 'console' }));
    entrer((await api('POST', '/auth/verifier', { telephone: t, application: 'console', code })).jeton); ouvrir(); }}>
    <div className="mot"><img src="./icone.svg" alt="" />Console Nazoya</div>
    {!envoye ? <Champ libelle="Votre téléphone" type="tel" required autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder="06 400 00 00" aide="Le code arrive par WhatsApp ou SMS, si votre numéro fait partie de l’équipe." />
      : <><Champ libelle={`Code reçu au ${t}`} required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aide={envoye.code_demo ? `Démonstration : le code est ${envoye.code_demo}` : undefined} /><button type="button" className="lien" style={{ justifySelf: 'start' }} onClick={() => { setEnvoye(null); setCode(''); }}>Changer de numéro</button></>}
  </Formulaire></div>;
}

function Racine() {
  const [ok, setOk] = useState(connecte);
  useEffect(() => quandSortie(() => setOk(false)), []);
  return ok ? <Console /> : <Porte ouvrir={() => setOk(true)} />;
}
createRoot(document.getElementById('racine')!).render(<Racine />);
