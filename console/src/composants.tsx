import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, fichier } from './api';
import { ETATS, km, tel } from './outils';

export interface Point { lat: number; lon: number }
export interface Lieu extends Point { nom: string }
export const Contexte = createContext<{ config: any; moi: any; dire: (t: string, mal?: boolean) => void }>({ config: null, moi: null, dire: () => undefined });
export const useContexte = () => useContext(Contexte);

const ETAPES = ['recherche', 'acceptee', 'sur_place', 'en_route', 'arrivee', 'payee'];
/** La route : où en est la course, d'un coup d'œil. */
export function Voie({ etat }: { etat: string }) {
  const mal = ['sans_chauffeur', 'litige', 'annulee'].includes(etat), i = etat === 'sans_chauffeur' ? 0 : etat === 'litige' ? 4 : ETAPES.indexOf(etat);
  return <span className={`voie ${mal ? 'mal' : ''} ${etat === 'annulee' ? 'eteinte' : ''}`} aria-hidden="true"><i style={{ width: `${(Math.max(i, 0) / 5) * 100}%` }} /><b style={{ left: `${(Math.max(i, 0) / 5) * 100}%` }} /></span>;
}
export const Etat = ({ etat }: { etat: string }) => <span className={`etat e-${etat}`}>{ETATS[etat]}</span>;
export const Appeler = ({ t }: { t?: string | null }) => (t ? <a className="appeler" href={`tel:${t}`}>{tel(t)}</a> : null);
export const Vide = ({ children }: { children: ReactNode }) => <p className="vide">{children}</p>;
export const Erreur = ({ e, refaire }: { e: string; refaire?: () => void }) => <div className="erreur" role="alert"><p>{e}</p>{refaire && <button className="b clair" onClick={refaire}>Réessayer</button>}</div>;
export const Page = ({ titre, droite, children }: { titre: string; droite?: ReactNode; children: ReactNode }) => <><header className="entete"><h1>{titre}</h1>{droite}</header>{children}</>;

/** Bouton qui s'éteint pendant l'action et affiche l'erreur du serveur. */
export function Action({ faire, children, genre = 'clair', fait, ...p }: { faire: () => Promise<unknown>; children: ReactNode; genre?: string; fait?: string; disabled?: boolean; type?: 'button' | 'submit' }) {
  const [occupe, setOccupe] = useState(false), { dire } = useContexte();
  return <button {...p} type={p.type ?? 'button'} className={`b ${genre}`} disabled={occupe || p.disabled} aria-busy={occupe}
    onClick={async () => { setOccupe(true); try { await faire(); if (fait) dire(fait); } catch (e) { dire((e as Error).message, true); } finally { setOccupe(false); } }}>{children}</button>;
}

/** Demande un motif avant une action qui compte. */
export function AvecMotif({ titre, bouton, valider, genre = 'clair', suggestions = [], facultatif, faire }: { titre: string; bouton: string; valider?: string; genre?: string; suggestions?: string[]; facultatif?: boolean; faire: (motif: string) => Promise<unknown> }) {
  const d = useRef<HTMLDialogElement>(null), [motif, setMotif] = useState(''), id = useId();
  return <><button type="button" className={`b ${genre}`} onClick={() => { setMotif(''); d.current?.showModal(); }}>{bouton}</button>
    <dialog ref={d} aria-labelledby={id}><h2 id={id}>{titre}</h2>
      {suggestions.length > 0 && <div className="puces">{suggestions.map((s) => <button type="button" key={s} className="puce" aria-pressed={motif === s} onClick={() => setMotif(s)}>{s}</button>)}</div>}
      <label>Motif{facultatif && ' (facultatif)'}<textarea rows={2} value={motif} onChange={(e) => setMotif(e.target.value)} /></label>
      <div className="fin"><button type="button" className="b clair" onClick={() => d.current?.close()}>Retour</button>
        <Action genre="noir" disabled={!facultatif && motif.trim().length < 3} faire={async () => { await faire(motif.trim()); d.current?.close(); }}>{valider ?? bouton}</Action></div></dialog></>;
}

export function Champ({ libelle, aide, ...p }: { libelle: string; aide?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label>{libelle}<input {...p} />{aide && <small>{aide}</small>}</label>;
}
export function Formulaire({ envoyer, children, bouton, className }: { envoyer: () => Promise<unknown>; children: ReactNode; bouton: string; className?: string }) {
  const [e, setE] = useState<string | null>(null), [o, setO] = useState(false);
  return <form className={className} onSubmit={async (x: FormEvent) => { x.preventDefault(); setO(true); setE(null); try { await envoyer(); } catch (y) { setE((y as Error).message); } finally { setO(false); } }}>
    {children}{e && <p className="faute" role="alert">{e}</p>}<button className="b mangue" disabled={o} aria-busy={o}>{bouton}</button></form>;
}

/** Recherche d'un lieu connu, ou point posé sur la carte. */
export function ChoixLieu({ libelle, valeur, changer, pres, ville }: { libelle: string; valeur: Lieu | null; changer: (l: Lieu | null) => void; pres?: Point | null; ville: string }) {
  const [q, setQ] = useState(''), [l, setL] = useState<any[]>([]), [ouvert, setOuvert] = useState(false), [i, setI] = useState(0), [carte, setCarte] = useState(false), id = useId();
  useEffect(() => {
    if (!ouvert || valeur) return;
    const t = setTimeout(() => { api('GET', `/reperes?q=${encodeURIComponent(q)}&ville=${ville}${pres ? `&lat=${pres.lat}&lon=${pres.lon}` : ''}`).then((r) => { setL(r); setI(0); }).catch(() => setL([])); }, 150);
    return () => clearTimeout(t);
  }, [q, ouvert, valeur, ville]);
  const prendre = (r: any) => { changer({ nom: r.nom, ...r.point }); setOuvert(false); setQ(''); };
  if (valeur) return <div className="lieu-pris"><span className="lab">{libelle}</span><b>{valeur.nom}</b><button type="button" className="lien" onClick={() => { changer(null); setCarte(false); setOuvert(true); }}>Changer</button></div>;
  return <div className="lieu"><label htmlFor={id}>{libelle}</label>
    <input id={id} role="combobox" aria-expanded={ouvert && l.length > 0} aria-controls={id + 'l'} aria-activedescendant={l[i] ? `${id}-${i}` : undefined} autoComplete="off" placeholder="Marché, rond-point, quartier…" value={q}
      onChange={(e) => { setQ(e.target.value); setOuvert(true); }} onFocus={() => setOuvert(true)} onBlur={() => setTimeout(() => setOuvert(false), 180)}
      onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(l.length - 1, x + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } else if (e.key === 'Enter' && ouvert && l[i]) { e.preventDefault(); prendre(l[i]); } else if (e.key === 'Escape') setOuvert(false); }} />
    {ouvert && <ul className="propositions" id={id + 'l'} role="listbox">
      {l.map((r, n) => <li key={r.id} id={`${id}-${n}`} role="option" aria-selected={n === i} onMouseDown={(e) => { e.preventDefault(); prendre(r); }} onMouseEnter={() => setI(n)}><span>{r.nom}</span><small>{r.distance_m != null ? km(r.distance_m) : r.quartier ? `vers ${r.quartier}` : ''}</small></li>)}
      {q && !l.length && <li className="rien">Aucun lieu trouvé. Essayez un autre nom ou posez le point sur la carte.</li>}</ul>}
    <button type="button" className="lien" onClick={() => setCarte(!carte)}>{carte ? 'Fermer la carte' : 'Poser le point sur la carte'}</button>
    {carte && <Carte hauteur={260} ville={ville} surClic={(p) => changer({ nom: q.trim() || 'Point sur la carte', ...p })} />}</div>;
}

export interface Marque extends Point { cle: string; texte: string; genre: 'taxi' | 'libre' | 'client' | 'alerte' | 'depart' | 'arrivee'; clic?: () => void }
/** Carte Leaflet. Sans serveur de tuiles, elle montre les repères connus sur fond uni : on se situe quand même. */
export function Carte({ hauteur, ville, marques = [], trace, surClic, cadrer }: { hauteur: number | string; ville: string; marques?: Marque[]; trace?: Point[]; surClic?: (p: Point) => void; cadrer?: boolean }) {
  const boite = useRef<HTMLDivElement>(null), carte = useRef<L.Map | null>(null), couche = useRef<L.LayerGroup | null>(null), clic = useRef(surClic), { config } = useContexte();
  clic.current = surClic;
  useEffect(() => {
    const v = config.villes.find((x: any) => x.id === ville) ?? config.villes[0];
    const c = (carte.current = L.map(boite.current!, { attributionControl: true, zoomControl: true, zoomAnimation: false, fadeAnimation: false }).setView([v?.centre.lat ?? -4.79, v?.centre.lon ?? 11.86], 14));
    c.attributionControl.setPrefix(false); c.attributionControl.addAttribution((config.carte_url ? '© OpenMapTiles ' : '') + '© contributeurs OpenStreetMap');
    if (config.carte_url) L.tileLayer(config.carte_url, { maxZoom: 19 }).addTo(c);
    else api('GET', `/console/reperes?ville=${v?.id ?? ville}`).then((r: any[]) => {
      if (carte.current !== c) return;
      const fond = L.layerGroup().addTo(c), poser = () => { if (carte.current !== c) return; fond.clearLayers(); const pris: L.Point[] = [];
        for (const x of [...r].sort((a, b) => Number(b.categorie === 'rond_point' || b.categorie === 'marche') - Number(a.categorie === 'rond_point' || a.categorie === 'marche'))) { const p = c.latLngToContainerPoint([x.point.lat, x.point.lon]); if (pris.some((q) => Math.abs(q.x - p.x) < 120 && Math.abs(q.y - p.y) < 22)) continue; pris.push(p);
          L.marker([x.point.lat, x.point.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'repere-fond', html: '', iconSize: [6, 6] }) }).bindTooltip(document.createTextNode(x.nom) as any, { permanent: true, direction: 'right', className: 'nom-fond', offset: [4, 0] }).addTo(fond); } };
      poser(); c.on('zoomend moveend', poser);
    }).catch(() => undefined);
    couche.current = L.layerGroup().addTo(c);
    c.on('click', (e) => clic.current?.({ lat: e.latlng.lat, lon: e.latlng.lng }));
    return () => { c.remove(); carte.current = null; };
  }, [ville, config.carte_url]);
  const sig = JSON.stringify([marques.map((m) => [m.cle, m.lat, m.lon, m.genre, m.texte]), trace?.length]), cadre = useRef(false);
  useEffect(() => {
    const g = couche.current, c = carte.current; if (!g || !c) return;
    g.clearLayers();
    if (trace && trace.length > 1) L.polyline(trace.map((p) => [p.lat, p.lon] as [number, number]), { color: '#1c5bb8', weight: 4 }).addTo(g);
    for (const m of marques) { const x = L.marker([m.lat, m.lon], { icon: L.divIcon({ className: `marque m-${m.genre}`, html: '', iconSize: [18, 18] }), title: m.texte, alt: m.texte }).addTo(g); x.bindTooltip(document.createTextNode(m.texte) as any, { direction: 'top', offset: [0, -8] }); if (m.clic) x.on('click', m.clic); }
    if (cadrer && marques.length && !cadre.current) { cadre.current = true; c.fitBounds(L.latLngBounds(marques.map((m) => [m.lat, m.lon])), { padding: [36, 36], maxZoom: 16, animate: false }); }
  }, [sig, ville]);
  return <div className="carte" ref={boite} style={{ height: hauteur }} />;
}

export function Ecouter({ id }: { id: string }) {
  const [u, setU] = useState<string | null>(null);
  return u ? <audio controls autoPlay src={u} /> : <Action faire={async () => setU((await fichier(id)).url)}>Écouter le message vocal</Action>;
}
