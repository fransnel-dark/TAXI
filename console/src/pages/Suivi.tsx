import { useState } from 'react';
import { api, useDonnees } from '../api';
import { Appeler, AvecMotif, Erreur, Page, Vide } from '../composants';
import { ALERTES, depuis, duree, ETATS, F, jourHeure, tel } from '../outils';

export function Alertes() {
  const { donnees: l, erreur, recharger } = useDonnees<any[]>('/console/alertes', ['alerte', 'mission']);
  if (erreur) return <Erreur e={erreur} refaire={recharger} />;
  const ouvertes = l?.filter((a) => !a.traitee_le) ?? [], closes = l?.filter((a) => a.traitee_le) ?? [];
  return <Page titre="Alertes">{!l ? <Vide>Chargement…</Vide> : !ouvertes.length ? <Vide>Rien à traiter. Un SOS, un code bloqué ou une course sans chauffeur s’affiche ici avec un signal sonore.</Vide> :
    <ul className="alertes">{ouvertes.map((a) => <li key={a.id} className={a.type === 'sos' ? 'sos' : ''}><div><h2>{ALERTES[a.type]}</h2><p>{a.detail}</p>
      {a.mission_id && <p><a href={`#/courses/${a.mission_id}`}>Course {a.numero}</a>, {ETATS[a.etat]?.toLowerCase()}. {a.passager_telephone && <>Client {a.passager_nom} <Appeler t={a.passager_telephone} />. </>}{a.chauffeur_telephone && <>Chauffeur {a.chauffeur_nom} <Appeler t={a.chauffeur_telephone} />.</>}</p>}
      {a.type === 'recharge' && a.auteur_telephone && <p>Chauffeur {a.auteur_nom} <Appeler t={a.auteur_telephone} /></p>}
      {a.point && <p><a target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${a.point.lat}&mlon=${a.point.lon}#map=17/${a.point.lat}/${a.point.lon}`}>Position envoyée par le téléphone</a></p>}</div>
      <div style={{ textAlign: 'right' }}><p className="g">il y a {depuis(a.cree_le)}</p><AvecMotif titre="Qu’avez-vous fait ?" bouton="Marquer traitée" genre="noir" facultatif={a.type !== 'sos'} faire={async (suite) => { await api('POST', `/console/alertes/${a.id}/traiter`, { suite }); await recharger(); }} /></div></li>)}</ul>}
    {closes.length > 0 && <><h3>Déjà traitées</h3><div className="defile"><table><tbody>{closes.map((a) => <tr key={a.id}><td>{jourHeure(a.cree_le)}</td><td>{ALERTES[a.type]}</td><td>{a.numero && <a href={`#/courses/${a.mission_id}`}>Course {a.numero}</a>}</td><td>{a.suite || <small>Sans note</small>}</td><td><small>{a.traitee_par}</small></td></tr>)}</tbody></table></div></>}</Page>;
}

const CANAUX: Record<string, string> = { whatsapp: 'WhatsApp', sms: 'SMS', demo: 'Démonstration' };
export function Messages() {
  const { donnees: l, erreur, recharger } = useDonnees<any[]>('/console/messages', ['mission']);
  return <Page titre="Messages envoyés">{erreur ? <Erreur e={erreur} refaire={recharger} /> : !l ? <Vide>Chargement…</Vide> : !l.length ? <Vide>Aucun message pour l’instant.</Vide> : <div className="defile"><table><thead><tr><th>Heure</th><th>Numéro</th><th>Message</th><th>État</th></tr></thead><tbody>
    {l.map((m) => <tr key={m.id}><td style={{ whiteSpace: 'nowrap' }}>{jourHeure(m.cree_le)}</td><td style={{ whiteSpace: 'nowrap' }}>{tel(m.telephone)}</td><td>{m.texte}{m.erreur && <><br /><small className="faute">{m.erreur}</small></>}</td><td style={{ whiteSpace: 'nowrap' }}>{m.etat === 'envoye' ? `Parti, ${CANAUX[m.canal] ?? m.canal}` : m.etat === 'attente' ? 'En attente' : <span className="faute">Non parti</span>}</td></tr>)}</tbody></table></div>}</Page>;
}

export function Tableau() {
  const [jours, setJours] = useState(7), { donnees: t, erreur, recharger } = useDonnees<any>(`/console/tableau?jours=${jours}`, ['mission']), [vu, setVu] = useState<number | null>(null);
  const max = Math.max(1, ...(t?.par_jour ?? []).map((j: any) => j.payees)), part = (n: number) => (t.commandes ? `${Math.round((n / t.commandes) * 100)} % des commandes` : '');
  const joli = (j: string) => j.slice(8) + '/' + j.slice(5, 7);
  return <Page titre="Activité" droite={<div className="puces" role="group" aria-label="Période">{[[1, 'Aujourd’hui'], [7, '7 jours'], [30, '30 jours']].map(([n, l]) => <button key={n} className="puce" aria-pressed={jours === n} onClick={() => setJours(n as number)}>{l}</button>)}</div>}>
    {erreur ? <Erreur e={erreur} refaire={recharger} /> : !t ? <Vide>Chargement…</Vide> : <>
      <dl className="chiffres"><div><dt>Courses payées</dt><dd>{t.payees}</dd><small>sur {t.commandes} commandes</small></div><div><dt>Commissions</dt><dd>{F(t.commissions)}</dd><small>sur {F(t.volume)} de courses</small></div><div><dt>Sans chauffeur</dt><dd>{t.sans_chauffeur}</dd><small>{part(t.sans_chauffeur)}</small></div><div><dt>Annulées</dt><dd>{t.annulees}</dd><small>{part(t.annulees)}</small></div>
        <div><dt>Pour trouver un taxi</dt><dd>{duree(t.acceptation_s)}</dd><small>temps médian</small></div><div><dt>Pour arriver au client</dt><dd>{duree(t.approche_s)}</dd><small>temps médian</small></div><div><dt>Par téléphone</dt><dd>{t.telephone}</dd><small>{part(t.telephone)}</small></div><div><dt>Note moyenne</dt><dd>{t.note?.toFixed(1).replace('.', ',') ?? '–'}</dd><small>sur 5</small></div>
        <div><dt>Chauffeurs validés</dt><dd>{t.chauffeurs.valides}</dd><small>{t.chauffeurs.en_ligne} en ligne</small></div><div><dt>Dossiers à vérifier</dt><dd>{t.chauffeurs.a_verifier}</dd></div><div><dt>Soldes sous 500 F</dt><dd>{t.chauffeurs.solde_bas}</dd><small>chauffeurs à relancer</small></div></dl>
      {jours > 1 && <><h2 id="g">Courses payées par jour</h2><div className="barres" role="group" aria-labelledby="g">{t.par_jour.map((j: any, i: number) => <button key={j.jour} aria-label={`${joli(j.jour)} : ${j.payees} courses payées`} onMouseEnter={() => setVu(i)} onMouseLeave={() => setVu(null)} onFocus={() => setVu(i)} onBlur={() => setVu(null)}><i style={{ height: `${(j.payees / max) * 78}%` }} />{jours <= 7 && <em style={{ bottom: `calc(${(j.payees / max) * 78}% + 4px)` }}>{j.payees}</em>}{vu === i && <span className="bulle"><b>{j.payees} payée{j.payees > 1 ? 's' : ''}</b> sur {j.commandes}<br />{F(j.commissions)} de commission</span>}</button>)}</div>
        <div className="jours" aria-hidden="true">{t.par_jour.map((j: any, i: number) => <span key={j.jour}>{jours <= 7 || i % 5 === 0 ? joli(j.jour) : ''}</span>)}</div>
        <details style={{ marginTop: 14 }}><summary>Voir les chiffres</summary><table style={{ maxWidth: 560 }}><thead><tr><th>Jour</th><th className="n">Commandes</th><th className="n">Payées</th><th className="n">Commissions</th></tr></thead><tbody>{t.par_jour.map((j: any) => <tr key={j.jour}><td>{joli(j.jour)}</td><td className="n">{j.commandes}</td><td className="n">{j.payees}</td><td className="n">{F(j.commissions)}</td></tr>)}</tbody></table></details></>}
      {t.annulations.length > 0 && <><h3>Pourquoi les courses sont annulées</h3><table style={{ maxWidth: 560 }}><tbody>{t.annulations.map((a: any) => <tr key={a.motif + a.par}><td>{a.motif}<br /><small>par le {a.par === 'operateur' ? 'bureau' : a.par}</small></td><td className="n">{a.n}</td></tr>)}</tbody></table></>}</>}</Page>;
}
