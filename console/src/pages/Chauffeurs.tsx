import { useEffect, useState } from 'react';
import { api, cle, fichier, useDonnees } from '../api';
import { Action, Appeler, AvecMotif, Champ, Erreur, Etat, Formulaire, Page, useContexte, Vide } from '../composants';
import { depuis, ECRITURES, F, jour, jourHeure, PIECES, STATUTS, tel } from '../outils';

const VUES = [['tous', 'Tous'], ['a_verifier', 'À vérifier'], ['en_ligne', 'En ligne'], ['valide', 'Validés'], ['incomplet', 'Incomplets'], ['suspendu', 'Suspendus']];
const expire = (d?: string | null) => { if (!d) return null; const j = Math.ceil((Date.parse(d) - Date.now()) / 86_400_000); return j < 0 ? 'expiré' : j <= 30 ? `expire dans ${j} j` : null; };

export function Chauffeurs({ id }: { id?: string }) {
  const [statut, setStatut] = useState('tous'), [q, setQ] = useState('');
  const { donnees: l, erreur, recharger } = useDonnees<any[]>(id ? null : `/console/chauffeurs?statut=${statut}&q=${encodeURIComponent(q)}`, ['profil', 'mission']);
  if (id) return <Dossier id={id} />;
  return <Page titre="Chauffeurs"><div className="filtres"><div className="puces" role="group" aria-label="Chauffeurs affichés">{VUES.map(([c, n]) => <button key={c} className="puce" aria-pressed={statut === c} onClick={() => setStatut(c!)}>{n}</button>)}</div><input type="search" aria-label="Chercher un chauffeur" placeholder="Nom, téléphone ou plaque" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {erreur ? <Erreur e={erreur} refaire={recharger} /> : !l ? <Vide>Chargement…</Vide> : !l.length ? <Vide>Aucun chauffeur ici. Un chauffeur s’inscrit lui-même dans son application ; son dossier arrive ensuite dans « À vérifier ».</Vide> :
      <div className="defile"><table><thead><tr><th>Nom</th><th>Véhicule</th><th>Statut</th><th>Présence</th><th className="n">Courses</th><th className="n">Note</th><th className="n">Solde</th></tr></thead><tbody>
        {l.map((c) => <tr key={c.id} className="clic" onClick={() => { location.hash = `#/chauffeurs/${c.id}`; }}><td><a href={`#/chauffeurs/${c.id}`}>{c.nom || 'Sans nom'}</a><br /><small>{tel(c.telephone)}</small></td><td>{c.plaque ? <><span className="plaque">{c.plaque}</span><br /><small>{c.modele} {c.couleur}</small></> : <small>Pas encore renseigné</small>}</td>
          <td><span className={`etat e-${c.statut}`}>{STATUTS[c.statut]}</span>{expire(c.prochaine_expiration) && <><br /><small className="faute">Pièce {expire(c.prochaine_expiration)}</small></>}</td><td>{c.en_ligne ? 'En ligne' : c.position_le ? <small>Vu il y a {depuis(c.position_le)}</small> : <small>Jamais vu</small>}</td><td className="n">{c.courses}</td><td className="n">{c.note?.toFixed(1).replace('.', ',') ?? '–'}</td><td className="n">{F(c.solde)}</td></tr>)}</tbody></table></div>}</Page>;
}

function Dossier({ id }: { id: string }) {
  const { donnees: c, erreur, recharger, setDonnees } = useDonnees<any>(`/console/chauffeurs/${id}`, ['profil', 'mission']), { moi } = useContexte();
  if (erreur) return <Erreur e={erreur} refaire={recharger} />;
  if (!c) return <Vide>Chargement…</Vide>;
  const statut = (s: string) => async (motif = '') => setDonnees(await api('POST', `/console/chauffeurs/${id}/statut`, { statut: s, motif }));
  const manque = Object.keys(PIECES).filter((t) => c.pieces.find((p: any) => p.type === t)?.statut !== 'acceptee');
  return <Page titre={c.nom || 'Chauffeur sans nom'} droite={<a href="#/chauffeurs">Tous les chauffeurs</a>}><div className="duo"><section>
    <p><span className={`etat e-${c.statut}`}>{STATUTS[c.statut]}</span>{c.motif && ` : ${c.motif}`}. {c.en_ligne ? 'En ligne.' : 'Hors ligne.'} <Appeler t={c.telephone} /></p>
    {c.plaque && <p><span className="plaque">{c.plaque}</span> {c.modele} {c.couleur}{c.numero_municipal && `, numéro municipal ${c.numero_municipal}`}</p>}
    <div className="gestes">{c.statut !== 'valide' && <Action genre="mangue" disabled={manque.length > 0 || !c.plaque} faire={() => statut('valide')()} fait="Chauffeur validé.">Valider le chauffeur</Action>}{c.statut === 'valide' && <AvecMotif titre={`Suspendre ${c.nom} ?`} bouton="Suspendre" suggestions={['Plainte d’un passager', 'Document à refaire', 'Véhicule non conforme']} faire={statut('suspendu')} />}</div>
    {c.statut !== 'valide' && manque.length > 0 && <p className="g">Avant de valider, acceptez : {manque.map((t) => PIECES[t]!.toLowerCase()).join(', ')}.</p>}
    <h3>Pièces</h3><div className="pieces">{Object.entries(PIECES).map(([t, n]) => <Piece key={t} nom={n} p={c.pieces.find((x: any) => x.type === t)} juger={async (s, motif) => setDonnees(await api('POST', `/console/chauffeurs/${id}/pieces/${t}`, { statut: s, motif }))} />)}</div>
    <h3>Dernières courses</h3>{c.courses.length ? <div className="defile"><table><tbody>{c.courses.slice(0, 20).map((m: any) => <tr key={m.id}><td><a href={`#/courses/${m.id}`}>{m.numero}</a></td><td>{jourHeure(m.cree_le)}</td><td>{m.depart_nom} vers {m.arrivee_nom}</td><td><Etat etat={m.etat} /></td><td className="n">{F(m.prix)}</td></tr>)}</tbody></table></div> : <Vide>Pas encore de course.</Vide>}
  </section><aside><div className="prix-dit"><span>Solde</span><b>{F(c.solde)}</b></div><Ecrire id={id} admin={moi.role === 'admin'} fait={setDonnees} />
    {c.recharges.some((r: any) => r.etat !== 'reussie') && <><h3>Recharges non abouties</h3><table><tbody>{c.recharges.filter((r: any) => r.etat !== 'reussie').slice(0, 5).map((r: any) => <tr key={r.id}><td>{jourHeure(r.cree_le)}<br /><small>{r.operateur === 'mtn' ? 'MTN' : 'Airtel'}, {r.etat === 'attente' ? 'en attente' : r.motif}</small></td><td className="n">{F(r.montant)}</td></tr>)}</tbody></table></>}
    <h3>Écritures</h3><table><tbody>{c.ecritures.map((e: any) => <tr key={e.id}><td>{ECRITURES[e.type]}<br /><small>{jourHeure(e.cree_le)}, {e.motif}{e.auteur && `, par ${e.auteur}`}</small></td><td className="n">{e.montant > 0 ? '+' : ''}{F(e.montant)}</td></tr>)}</tbody></table></aside></div></Page>;
}

function Piece({ nom, p, juger }: { nom: string; p?: any; juger: (s: string, motif?: string) => Promise<unknown> }) {
  const [f, setF] = useState<{ url: string; type: string } | null>(null);
  useEffect(() => { let vif = true, u = ''; setF(null); if (p) fichier(p.fichier_id).then((x) => { u = x.url; if (vif) setF(x); else URL.revokeObjectURL(u); }).catch(() => undefined); return () => { vif = false; if (u) URL.revokeObjectURL(u); }; }, [p?.fichier_id]);
  return <div className="piece"><b>{nom}</b>{!p ? <div className="cadre">Pas encore reçue</div> : !f ? <div className="cadre">Chargement…</div> : f.type.startsWith('image/') ? <a href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={`${nom} envoyé par le chauffeur, ouvrir en grand`} /></a> : <a className="cadre" href={f.url} target="_blank" rel="noreferrer">Ouvrir le PDF</a>}
    {p && <><small>Reçue le {jour(p.cree_le)}{p.expire_le && <>, valable jusqu’au {jour(p.expire_le)}</>}</small>{p.statut === 'refusee' && <small className="faute">Refusée : {p.motif}</small>}
      <div className="gestes" style={{ margin: 0 }}>{p.statut === 'acceptee' ? <span className="etat e-valide">Acceptée</span> : <Action faire={() => juger('acceptee')}>Accepter</Action>}{p.statut !== 'refusee' && <AvecMotif titre={`Refuser : ${nom.toLowerCase()}`} bouton="Refuser" suggestions={['Photo floue', 'Document expiré', 'Nom différent']} faire={(m) => juger('refusee', m)} />}</div></>}</div>;
}

function Ecrire({ id, admin, fait }: { id: string; admin: boolean; fait: (d: any) => void }) {
  const [type, setType] = useState('caisse'), [m, setM] = useState(''), [motif, setMotif] = useState(''), [k, setK] = useState(cle), { dire } = useContexte();
  return <><h3>Ajouter une écriture</h3><Formulaire bouton="Enregistrer" envoyer={async () => { fait(await api('POST', `/console/chauffeurs/${id}/ecritures`, { type, montant: Number(m), motif, cle: k })); setM(''); setMotif(''); setK(cle()); dire('Écriture enregistrée.'); }}>
    {admin && <label>Nature<select value={type} onChange={(e) => setType(e.target.value)}><option value="caisse">Dépôt au bureau</option><option value="bonus">Bonus</option><option value="correction">Correction (+ ou –)</option></select></label>}
    <Champ libelle={admin ? 'Montant en francs' : 'Argent déposé au bureau, en francs'} required type="number" step="1" value={m} onChange={(e) => setM(e.target.value)} />{type !== 'caisse' && <Champ libelle="Motif" required={type === 'correction'} value={motif} onChange={(e) => setMotif(e.target.value)} />}</Formulaire></>;
}
