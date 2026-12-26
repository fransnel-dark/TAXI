import { useEffect, useState } from 'react';
import { api, cle, useDonnees } from '../api';
import { Action, Appeler, AvecMotif, Carte, Champ, ChoixLieu, Ecouter, Erreur, Etat, Formulaire, Page, useContexte, Vide, Voie, type Lieu, type Marque } from '../composants';
import { ALERTES, depuis, duree, F, heure, jourHeure, km, PAIEMENTS } from '../outils';

const URGENT = ['sans_chauffeur', 'litige'];

export function Courses({ id }: { id?: string }) {
  const [vue, setVue] = useState<'actives' | 'toutes'>('actives'), [q, setQ] = useState(''), [jour, setJour] = useState(''), [carte, setCarte] = useState(false);
  const toutes = vue === 'toutes', chemin = `/console/courses?vue=${vue}${toutes && q ? `&q=${encodeURIComponent(q)}` : ''}${toutes && jour ? `&jour=${jour}` : ''}`;
  const { donnees: l, erreur, recharger } = useDonnees<any[]>(chemin, ['mission', 'courses', 'alerte']);
  const [, tic] = useState(0); useEffect(() => { const t = setInterval(() => tic((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  const triees = l && !toutes ? [...l].sort((a, b) => Number(URGENT.includes(b.etat) || b.alertes > 0) - Number(URGENT.includes(a.etat) || a.alertes > 0)) : l;
  return <Page titre="Courses" droite={<a className="b mangue" style={{ color: 'inherit', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }} href="#/courses/nouvelle">Nouvelle course par téléphone</a>}>
    <div className="duo"><section>
      <div className="filtres"><div className="puces" role="group" aria-label="Courses affichées"><button className="puce" aria-pressed={!toutes} onClick={() => setVue('actives')}>En cours</button><button className="puce" aria-pressed={toutes} onClick={() => setVue('toutes')}>Toutes</button><button className="puce" aria-pressed={carte} onClick={() => setCarte(!carte)}>Carte</button></div>
        {toutes && <><input type="search" aria-label="Chercher une course" placeholder="Numéro, nom, téléphone, plaque" value={q} onChange={(e) => setQ(e.target.value)} /><input type="date" aria-label="Jour" value={jour} onChange={(e) => setJour(e.target.value)} /></>}</div>
      {carte && <CarteDirect />}
      {erreur ? <Erreur e={erreur} refaire={recharger} /> : !l ? <Vide>Chargement…</Vide> : !l.length ? <Vide>{toutes ? 'Aucune course ne correspond.' : 'Aucune course en cours. Quand un client commande par l’application ou par téléphone, sa course apparaît ici.'}</Vide>
        : <ul className="courses">{triees!.map((m) => <li key={m.id} className={URGENT.includes(m.etat) || m.alertes ? 'urgent' : ''}><a href={`#/courses/${m.id}`} aria-current={m.id === id || undefined}>
          <span className="num">{m.numero}</span>
          <span className="trajet"><b>{m.depart_nom}</b> vers <b>{m.arrivee_nom}</b><small>{m.passager_nom || 'Client'}{m.canal === 'telephone' ? ', par téléphone' : ''}{m.type === 'colis' ? ', colis' : ''}{m.chauffeur_nom ? `. ${m.chauffeur_nom}, ${m.plaque}` : ''}</small></span>
          <span className="suite"><Etat etat={m.etat} /><Voie etat={m.etat} /></span>
          <span className="droite"><b>{F(m.prix)}</b><small>{toutes ? jourHeure(m.cree_le) : depuis(m.cree_le)}</small></span></a></li>)}</ul>}
    </section>
    {id && <aside>{id === 'nouvelle' ? <Nouvelle /> : <Fiche key={id} id={id} />}</aside>}</div></Page>;
}

function CarteDirect() {
  const { donnees } = useDonnees<any>('/console/carte', ['mission', 'courses', 'profil']), { config } = useContexte();
  const marques: Marque[] = [...(donnees?.courses ?? []).map((c: any) => ({ cle: c.id, ...c.depart_point, texte: `Course ${c.numero}, ${c.depart_nom}`, genre: c.etat === 'sans_chauffeur' ? 'alerte' : 'client', clic: () => { location.hash = `#/courses/${c.id}`; } })),
    ...(donnees?.chauffeurs ?? []).map((c: any) => ({ cle: c.id, ...c.point, texte: `${c.nom}, ${c.plaque}${c.course ? `, course ${c.course}` : ', libre'}`, genre: c.course ? 'taxi' : 'libre', clic: () => { location.hash = `#/chauffeurs/${c.id}`; } }))];
  return <><Carte hauteur={380} ville={config.villes[0]?.id ?? 'pnr'} marques={marques} />
    <p className="legende"><span style={{ '--c': '#fff' } as any}>Taxi libre</span><span style={{ '--c': 'var(--mangue)' } as any}>Taxi en course</span><span className="rond" style={{ '--c': 'var(--bleu)' } as any}>Client qui attend</span><span className="rond" style={{ '--c': 'var(--laterite)' } as any}>Client sans chauffeur</span></p></>;
}

function Nouvelle() {
  const { config, dire } = useContexte(), ville = config.villes[0]?.id ?? 'pnr';
  const [t, setT] = useState(''), [nom, setNom] = useState(''), [client, setClient] = useState<any>(null), [depart, setDepart] = useState<Lieu | null>(null), [arrivee, setArrivee] = useState<Lieu | null>(null);
  const [repere, setRepere] = useState(''), [devis, setDevis] = useState<any>(null), [faute, setFaute] = useState(''), [mode, setMode] = useState('especes'), [colis, setColis] = useState<any>(null), [k, setK] = useState(cle);
  useEffect(() => { setClient(null); if (t.replace(/\D/g, '').length < 9) return; api('GET', `/console/clients/${encodeURIComponent(t)}`).then((r) => { setClient(r.client); if (r.client?.nom) setNom(r.client.nom); }).catch(() => undefined); }, [t]);
  const chiffrer = async () => { if (!depart || !arrivee) return setDevis(null); setFaute(''); try { setDevis(await api('POST', '/devis', { depart, arrivee })); } catch (e) { setDevis(null); setFaute((e as Error).message); } };
  useEffect(() => { void chiffrer(); }, [depart, arrivee]);
  return <div className="fiche"><h2>Nouvelle course par téléphone</h2>
    <Formulaire bouton={devis ? `Envoyer un taxi pour ${F(devis.montant)}` : 'Envoyer un taxi'} envoyer={async () => {
      if (!devis) throw new Error('Choisissez le départ et la destination.');
      try { const m = await api('POST', '/console/courses', { devis_id: devis.id, cle: k, telephone: t, nom, depart_repere: repere, mode_paiement: mode, colis }); dire(`Course ${m.numero} envoyée.`); location.hash = `#/courses/${m.id}`; }
      catch (e: any) { if (e.code === 'devis_expire') { await chiffrer(); throw new Error('Le prix avait expiré, il vient d’être recalculé. Vérifiez-le puis renvoyez.'); } setK(cle()); throw e; } }}>
      <Champ libelle="Téléphone du client" type="tel" inputMode="tel" autoFocus required value={t} onChange={(e) => setT(e.target.value)} placeholder="06 400 00 00" aide={client ? `Déjà client : ${client.courses} course${client.courses > 1 ? 's' : ''}${client.absences ? `, absent ${client.absences} fois` : ''}.` : undefined} />
      <Champ libelle="Nom" value={nom} onChange={(e) => setNom(e.target.value)} />
      {client?.lieux?.length > 0 && !depart && <div><span className="lab">Départs habituels</span><div className="puces">{client.lieux.map((l: any) => <button type="button" key={l.nom} className="puce" onClick={() => { setDepart({ nom: l.nom, ...l.point }); setRepere(l.repere); }}>{l.nom}</button>)}</div></div>}
      <ChoixLieu libelle="Départ" valeur={depart} changer={setDepart} ville={ville} />
      <Champ libelle="Repère précis" value={repere} onChange={(e) => setRepere(e.target.value)} placeholder="Portail vert à côté de la pharmacie" maxLength={200} aide="Le chauffeur lit cette phrase telle quelle." />
      <ChoixLieu libelle="Destination" valeur={arrivee} changer={setArrivee} ville={ville} />
      <label>Paiement au chauffeur<select value={mode} onChange={(e) => setMode(e.target.value)}>{Object.entries(PAIEMENTS).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
      {config.colis && <label className="coche"><input type="checkbox" checked={!!colis} onChange={(e) => setColis(e.target.checked ? { contenu: '', destinataire_nom: '', destinataire_telephone: '' } : null)} />C’est un colis</label>}
      {colis && <div className="pile"><Champ libelle="Contenu" required value={colis.contenu} onChange={(e) => setColis({ ...colis, contenu: e.target.value })} /><Champ libelle="Qui le reçoit" required value={colis.destinataire_nom} onChange={(e) => setColis({ ...colis, destinataire_nom: e.target.value })} /><Champ libelle="Son téléphone" required type="tel" value={colis.destinataire_telephone} onChange={(e) => setColis({ ...colis, destinataire_telephone: e.target.value })} /></div>}
      {faute && <p className="faute" role="alert">{faute}</p>}
      {devis && <div className="prix-dit"><span>{devis.regle}<br /><small style={{ color: 'inherit' }}>{km(devis.distance_m)}, environ {duree(devis.duree_s)}. {devis.chauffeurs_proches ? `${devis.chauffeurs_proches} taxi${devis.chauffeurs_proches > 1 ? 's' : ''} libre${devis.chauffeurs_proches > 1 ? 's' : ''} autour` : 'Aucun taxi libre autour'}</small></span><b>{F(devis.montant)}</b></div>}
    </Formulaire></div>;
}

const AUTEUR: Record<string, string> = { passager: 'passager', chauffeur: 'chauffeur', operateur: 'opérateur', systeme: 'système' };
const REPONSES: Record<string, string> = { attente: 'attend sa réponse', acceptee: 'accepte', refusee: 'refuse', expiree: 'n’a pas répondu', retiree: 'proposition retirée' };

function Fiche({ id }: { id: string }) {
  const { donnees: m, erreur, recharger, setDonnees } = useDonnees<any>(`/console/courses/${id}`, ['mission', 'alerte']), { config } = useContexte(), [choix, setChoix] = useState(false);
  if (erreur) return <Erreur e={erreur} refaire={recharger} />;
  if (!m) return <Vide>Chargement…</Vide>;
  const faire = (chemin: string, corps: object = {}) => async () => { setDonnees(await api('POST', `/console/courses/${id}/${chemin}`, corps)); setChoix(false); };
  const est = (...e: string[]) => e.includes(m.etat);
  const marques: Marque[] = [{ cle: 'd', ...m.depart_point, texte: `Départ : ${m.depart_nom}`, genre: 'depart' }, { cle: 'a', ...m.arrivee_point, texte: `Destination : ${m.arrivee_nom}`, genre: 'arrivee' }, ...(m.chauffeur_point && est('acceptee', 'sur_place', 'en_route', 'arrivee') ? [{ cle: 'c', ...m.chauffeur_point, texte: `${m.chauffeur_nom}, ${m.plaque}`, genre: 'taxi' as const }] : [])];
  return <div className="fiche"><div className="tete"><h2>Course {m.numero}{m.type === 'colis' && ' (colis)'}</h2><Etat etat={m.etat} /></div><Voie etat={m.etat} />
    {m.alertes.filter((a: any) => !a.traitee_le).map((a: any) => <p key={a.id} className="faute">{ALERTES[a.type]} : {a.detail} <a href="#/alertes">Traiter</a></p>)}
    <dl><dt>Client</dt><dd>{m.passager_nom || 'Sans nom'}<br /><Appeler t={m.passager_telephone} /></dd>
      <dt>Départ</dt><dd>{m.depart_nom}{m.depart_repere && <><br /><span className="g">{m.depart_repere}</span></>}</dd><dt>Destination</dt><dd>{m.arrivee_nom}</dd>
      {m.type === 'colis' && <><dt>Colis</dt><dd>{m.contenu}<br />Pour {m.destinataire_nom} <Appeler t={m.destinataire_telephone} /></dd></>}
      <dt>Prix</dt><dd>{F(m.prix)}, {PAIEMENTS[m.mode_paiement]}<br /><span className="g">Commission {F(m.commission)}</span></dd>
      {m.chauffeur_nom && <><dt>Chauffeur</dt><dd><a href={`#/chauffeurs/${m.chauffeur_id}`}>{m.chauffeur_nom}</a>, {m.modele} {m.couleur} <span className="plaque">{m.plaque}</span><br /><Appeler t={m.chauffeur_telephone} /></dd></>}
      {est('acceptee', 'sur_place') && <><dt>Code de départ</dt><dd><b>{m.code_depart}</b>, à donner au client seulement</dd></>}
      {m.motif && <><dt>Motif</dt><dd>{m.motif}</dd></>}{m.note && <><dt>Note</dt><dd>{m.note} sur 5{m.commentaire && ` : ${m.commentaire}`}</dd></>}</dl>
    {m.voix_id && <Ecouter id={m.voix_id} />}
    <div className="gestes">
      {est('sans_chauffeur') && <Action genre="mangue" faire={faire('relancer')}>Relancer la recherche</Action>}
      {est('recherche', 'sans_chauffeur', 'acceptee', 'sur_place') && <button className="b clair" aria-expanded={choix} onClick={() => setChoix(!choix)}>{m.chauffeur_id ? 'Changer de chauffeur' : 'Choisir un chauffeur'}</button>}
      {est('sur_place') && <AvecMotif titre="Démarrer sans le code ?" bouton="Démarrer sans code" valider="Démarrer" suggestions={['Vérifié avec le client par appel', 'Client sans téléphone']} faire={(motif) => faire('avancer', { vers: 'en_route', motif })()} />}
      {est('en_route') && <AvecMotif titre="Marquer la course arrivée ?" bouton="Marquer arrivée" suggestions={['Confirmé par le chauffeur', 'Confirmé par le client']} faire={(motif) => faire('avancer', { vers: 'arrivee', motif })()} />}
      {est('arrivee') && <AvecMotif titre="Marquer la course payée ?" bouton="Marquer payée" suggestions={['Confirmé par le chauffeur', 'Confirmé par le client']} faire={(motif) => faire('avancer', { vers: 'payee', motif })()} />}
      {est('en_route', 'arrivee') && <AvecMotif titre="Ouvrir un litige" bouton="Ouvrir un litige" faire={(motif) => faire('litige', { motif })()} />}
      {est('litige') && <><AvecMotif titre="Régler en « payée »" bouton="Régler : payée" genre="mangue" valider="Payée, commission prélevée" faire={(motif) => faire('regler', { issue: 'payee', motif })()} /><AvecMotif titre="Régler en « annulée »" bouton="Régler : annulée" valider="Annulée, sans commission" faire={(motif) => faire('regler', { issue: 'annulee', motif })()} /></>}
      {est('recherche', 'sans_chauffeur', 'acceptee', 'sur_place') && <AvecMotif titre="Annuler la course ?" bouton="Annuler la course" valider="Annuler la course" suggestions={['Demandé par le client', 'Client injoignable', 'Aucun chauffeur disponible']} faire={(motif) => faire('annuler', { motif })()} />}
    </div>
    {choix && <Candidats id={id} prendre={(c) => faire('attribuer', { chauffeur_id: c })()} />}
    <Carte hauteur={230} ville={m.ville_id ?? config.villes[0]?.id} marques={marques} trace={m.trace} cadrer />
    <h3>Ce qui s’est passé</h3><ol className="fil">{fil(m).map((x, i) => <li key={i}><time>{heure(x.le)}</time><span>{x.t}</span></li>)}</ol></div>;
}

function fil(m: any) {
  const T: Record<string, string> = { recherche: 'Recherche d’un chauffeur', sans_chauffeur: 'Aucun chauffeur trouvé', acceptee: 'Course attribuée', sur_place: 'Chauffeur au point de départ', en_route: 'Départ', arrivee: 'Arrivée', payee: 'Payée', litige: 'Litige ouvert', annulee: 'Annulée' };
  return [...m.evenements.map((e: any) => ({ le: e.cree_le, t: `${T[e.etat]} (${AUTEUR[e.par]}${e.nom && e.par === 'operateur' ? ` ${e.nom}` : ''})${e.detail ? ` : ${e.detail}` : ''}` })),
    ...m.offres.filter((o: any) => o.reponse !== 'acceptee').map((o: any) => ({ le: o.repondue_le ?? o.envoyee_le, t: `${o.nom} ${REPONSES[o.reponse]}` }))].sort((a, b) => a.le.localeCompare(b.le));
}

function Candidats({ id, prendre }: { id: string; prendre: (c: string) => Promise<unknown> }) {
  const { donnees: l, erreur } = useDonnees<any[]>(`/console/courses/${id}/candidats`);
  if (erreur) return <Erreur e={erreur} />;
  if (!l) return <Vide>Recherche des chauffeurs…</Vide>;
  if (!l.length) return <Vide>Aucun chauffeur validé n’est libre.</Vide>;
  return <><h3>Appelez-le d’abord, puis attribuez</h3><ul className="candidats">{l.map((c) => <li key={c.id}><span><b>{c.nom}</b> <Appeler t={c.telephone} /><br /><small>{c.en_ligne ? 'En ligne' : 'Hors ligne'}{c.duree_s != null ? `, à ${duree(c.duree_s)}` : ''}{c.reponse ? `, ${REPONSES[c.reponse]}` : ''}{c.solde < c.commission ? `, solde trop bas (${F(c.solde)})` : ''}</small></span><Action faire={() => prendre(c.id)} disabled={c.solde < c.commission} fait="Course attribuée.">Attribuer</Action></li>)}</ul></>;
}
