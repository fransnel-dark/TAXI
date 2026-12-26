import { useCallback, useEffect, useRef, useState } from 'react';

const CLE = 'nazoya-console';
let jeton = localStorage.getItem(CLE);
const surSortie = new Set<() => void>();

export class Refus extends Error { constructor(readonly code: string, message: string, readonly statut: number) { super(message); } }
export const connecte = () => !!jeton;
export function entrer(j: string) { jeton = j; localStorage.setItem(CLE, j); }
export function sortir() { jeton = null; localStorage.removeItem(CLE); prise?.close(); surSortie.forEach((f) => f()); }
export function quandSortie(f: () => void) { surSortie.add(f); return () => { surSortie.delete(f); }; }

async function requete(methode: string, chemin: string, corps?: unknown) {
  let r: Response;
  try {
    r = await fetch('/api' + chemin, { method: methode, headers: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(corps !== undefined ? { 'content-type': 'application/json' } : {}) }, body: corps !== undefined ? JSON.stringify(corps) : undefined });
  } catch { throw new Refus('reseau', 'Pas de connexion au serveur. Vérifiez internet puis réessayez.', 0); }
  if (r.ok) return r;
  const e = await r.json().catch(() => ({ code: 'interne', message: `Le serveur a répondu ${r.status}.` }));
  if (r.status === 401 && jeton) sortir();
  throw new Refus(e.code, e.message, r.status);
}
export async function api<T = any>(methode: string, chemin: string, corps?: unknown): Promise<T> { return (await requete(methode, chemin, corps)).json(); }
export async function fichier(id: string) { const b = await (await requete('GET', `/fichiers/${id}`)).blob(); return { url: URL.createObjectURL(b), type: b.type }; }
export const cle = () => crypto.randomUUID?.() ?? String(Date.now()) + Math.random();

// ------------------------------------------------------------ Temps réel
export interface Evenement { type: string; id?: string; etat?: string }
let prise: WebSocket | null = null;
const oreilles = new Set<(e: Evenement) => void>(), temoins = new Set<(ok: boolean) => void>();
let essais = 0, enLigne = false;
const dire = (ok: boolean) => { enLigne = ok; temoins.forEach((f) => f(ok)); };
export function ouvrirDirect() {
  if (!jeton || (prise && prise.readyState <= 1)) return;
  const w = (prise = new WebSocket(location.origin.replace(/^http/, 'ws') + '/temps-reel'));
  w.onopen = () => w.send(JSON.stringify({ type: 'bonjour', jeton }));
  w.onmessage = (m) => {
    const e = JSON.parse(m.data) as Evenement;
    if (e.type === 'bienvenue') { essais = 0; dire(true); oreilles.forEach((f) => f({ type: 'reprise' })); } else oreilles.forEach((f) => f(e));
  };
  w.onclose = () => { if (prise === w) { prise = null; dire(false); if (jeton) setTimeout(ouvrirDirect, Math.min(15_000, 1000 * 2 ** essais++)); } };
}
export function useDirect(f: (e: Evenement) => void) {
  const r = useRef(f); r.current = f;
  useEffect(() => { const g = (e: Evenement) => r.current(e); oreilles.add(g); return () => { oreilles.delete(g); }; }, []);
}
export function useEnLigne() { const [v, s] = useState(enLigne); useEffect(() => { s(enLigne); temoins.add(s); return () => { temoins.delete(s); }; }, []); return v; }

/** Charge une adresse, la recharge quand un événement la concerne et toutes les 20 s par sécurité. */
export function useDonnees<T = any>(chemin: string | null, types: string[] = []) {
  const [donnees, setDonnees] = useState<T | null>(null), [erreur, setErreur] = useState<string | null>(null);
  const tour = useRef(0), types_ = types.join();
  const recharger = useCallback(async () => {
    if (!chemin) return;
    const n = ++tour.current;
    try { const d = await api<T>('GET', chemin); if (n === tour.current) { setDonnees(d); setErreur(null); } } catch (e) { if (n === tour.current) setErreur((e as Error).message); }
  }, [chemin]);
  useEffect(() => { setDonnees(null); setErreur(null); void recharger(); return () => { tour.current++; }; }, [recharger]);
  useEffect(() => { if (!types_) return; const t = setInterval(recharger, 20_000); return () => clearInterval(t); }, [recharger, types_]);
  useDirect((e) => { if (e.type === 'reprise' || types_.split(',').includes(e.type)) void recharger(); });
  return { donnees, erreur, recharger, setDonnees };
}
