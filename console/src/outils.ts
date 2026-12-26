export const F = (n: number) => n.toLocaleString('fr-FR').replace(/ | /g, ' ') + ' F';
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Brazzaville', ...o });
const H = fmt({ hour: '2-digit', minute: '2-digit' }), JH = fmt({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), J = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
export const heure = (d?: string | null) => (d ? H.format(new Date(d)) : '');
export const jourHeure = (d?: string | null) => (d ? JH.format(new Date(d)) : '');
export const jour = (d?: string | null) => (d ? J.format(new Date(d)) : '');
export const tel = (t?: string | null) => (t ? t.replace(/^\+242(\d\d)(\d{3})(\d\d)(\d\d)$/, '$1 $2 $3 $4') : '');
export const duree = (s?: number | null) => (s == null ? '–' : s < 60 ? `${Math.max(0, Math.round(s))} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`);
export const depuis = (d?: string | null) => (d ? duree((Date.now() - Date.parse(d)) / 1000) : '–');
export const km = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

export const ETATS: Record<string, string> = { recherche: 'Recherche', sans_chauffeur: 'Sans chauffeur', acceptee: 'En approche', sur_place: 'Au départ', en_route: 'En route', arrivee: 'À payer', payee: 'Payée', litige: 'Litige', annulee: 'Annulée' };
export const STATUTS: Record<string, string> = { incomplet: 'Dossier incomplet', a_verifier: 'À vérifier', valide: 'Validé', suspendu: 'Suspendu' };
export const PIECES: Record<string, string> = { permis: 'Permis', carte_grise: 'Carte grise', assurance: 'Assurance', identite: 'Pièce d’identité', photo_vehicule: 'Photo du véhicule' };
export const ALERTES: Record<string, string> = { sos: 'SOS', code_bloque: 'Code bloqué', sans_chauffeur: 'Aucun chauffeur', litige: 'Litige', recharge: 'Recharge à vérifier' };
export const PAIEMENTS: Record<string, string> = { especes: 'Espèces', mtn: 'MTN MoMo', airtel: 'Airtel Money' };
export const ECRITURES: Record<string, string> = { recharge: 'Recharge', caisse: 'Dépôt au bureau', commission: 'Commission', bienvenue: 'Bienvenue', bonus: 'Bonus', correction: 'Correction' };
export const CATEGORIES: Record<string, string> = { quartier: 'Quartier', marche: 'Marché', rond_point: 'Rond-point', sante: 'Santé', ecole: 'École', administration: 'Administration', station: 'Station-service', gare: 'Gare ou arrêt', aeroport: 'Aéroport', stade: 'Stade', place: 'Place', commerce: 'Commerce', eglise: 'Église' };
