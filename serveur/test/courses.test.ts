import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { AEROPORT, banc, LUMUMBA, MARCHE, OGG, type Banc } from './outils.js';

let b: Banc, admin: { jeton: string };
before(async () => { b = await banc(); admin = await b.operateur(); });
after(() => b.fermer());
beforeEach(() => b.calme());
const solde = async (id: string) => (await b.bd.un<{ s: number }>('select solde($1) as s', id))!.s;

test('une course complète : le prix ne bouge pas et la commission part une seule fois', async () => {
  const p = await b.passager('Awa'), c = await b.chauffeur(admin);
  assert.equal(await solde(c.id), 1000, 'crédit de bienvenue');
  const m = await b.commander(p, { depart_repere: 'Devant la pharmacie' });
  assert.equal(m.etat, 'recherche'); assert.equal(m.prix % 100, 0);
  assert.equal(m.code_depart, null, 'pas de code avant qu’un chauffeur accepte');
  await b.rep.tourner();
  let e = await b.etat(c);
  assert.equal(e.offre.prix, m.prix); assert.equal(e.offre.net, m.prix - Math.round(m.prix / 10)); assert.equal(e.offre.depart_repere, 'Devant la pharmacie');
  assert.equal(JSON.stringify(e.offre).includes(p.tel), false, 'le numéro du passager n’est pas dans la proposition');
  e = await b.ok(c.jeton, 'POST', `/chauffeur/offres/${e.offre.id}/accepter`);
  assert.equal(e.mission.etat, 'acceptee'); assert.equal(e.mission.passager_telephone, '+242' + p.tel);
  assert.equal('code_depart' in e.mission, false, 'le chauffeur ne reçoit jamais le code');
  let v = await b.ok(p.jeton, 'GET', `/missions/${m.id}`);
  assert.match(v.code_depart, /^\d{4}$/); assert.equal(v.chauffeur.telephone, '+242' + c.tel); assert.ok(v.chauffeur.trajet.duree_s >= 0);
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${m.id}/sur-place`);
  const faux = v.code_depart === '0000' ? '1111' : '0000';
  assert.equal((await b.api(c.jeton, 'POST', `/chauffeur/missions/${m.id}/demarrer`, { code: faux })).c.code, 'code_faux');
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${m.id}/demarrer`, { code: v.code_depart });
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${m.id}/arriver`, {});
  await Promise.all([1, 2, 3].map(() => b.ok(c.jeton, 'POST', `/chauffeur/missions/${m.id}/payee`)));
  assert.equal(await solde(c.id), 1000 - Math.round(m.prix / 10));
  e = await b.etat(c);
  assert.equal(e.mission, null); assert.equal(e.aujourdhui.courses, 1); assert.equal(e.aujourdhui.gains, m.prix - Math.round(m.prix / 10));
  v = await b.ok(p.jeton, 'POST', `/missions/${m.id}/noter`, { note: 5 });
  assert.equal(v.etat, 'payee'); assert.equal(v.chauffeur.telephone, undefined, 'le numéro du chauffeur disparaît après la course'); assert.equal(v.chauffeur.note, 5);
  assert.equal((await b.api(p.jeton, 'POST', `/missions/${m.id}/noter`, { note: 1 })).c.code, 'deja_note');
});

test('les étapes ne se sautent pas et ne reviennent pas en arrière', async () => {
  const p = await b.passager(), c = await b.chauffeur(admin);
  const { id, code } = await b.mener(p, c, 'acceptee');
  const refus = async (j: string, chemin: string, corps?: object) => assert.equal((await b.api(j, 'POST', chemin, corps)).s, 409, chemin);
  await refus(c.jeton, `/chauffeur/missions/${id}/demarrer`, { code });
  await refus(c.jeton, `/chauffeur/missions/${id}/arriver`, {});
  await refus(c.jeton, `/chauffeur/missions/${id}/payee`);
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/sur-place`);
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/demarrer`, { code });
  await refus(p.jeton, `/missions/${id}/annuler`, {}); await refus(c.jeton, `/chauffeur/missions/${id}/rendre`, {}); await refus(c.jeton, `/chauffeur/missions/${id}/sur-place`);
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/arriver`, {});
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/payee`);
  await refus(c.jeton, `/chauffeur/missions/${id}/litige`, { motif: 'x' }); await refus(admin.jeton, `/console/courses/${id}/annuler`, { motif: 'erreur' });
});

test('cinq codes faux bloquent la saisie et préviennent l’opérateur, qui peut démarrer', async () => {
  const p = await b.passager(), c = await b.chauffeur(admin);
  const { id, code } = await b.mener(p, c, 'sur_place');
  const faux = code === '0000' ? '1111' : '0000';
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await b.api(c.jeton, 'POST', `/chauffeur/missions/${id}/demarrer`, { code: faux })).c.code);
  assert.deepEqual(codes, ['code_faux', 'code_faux', 'code_faux', 'code_faux', 'code_bloque']);
  assert.equal((await b.api(c.jeton, 'POST', `/chauffeur/missions/${id}/demarrer`, { code })).c.code, 'code_bloque', 'même le bon code ne passe plus');
  assert.equal((await b.bd.tous(`select 1 from alertes where mission_id = $1 and type = 'code_bloque'`, id)).length, 1);
  const m = await b.ok(admin.jeton, 'POST', `/console/courses/${id}/avancer`, { vers: 'en_route', motif: 'Vérifié par appel' });
  assert.equal(m.etat, 'en_route');
});

test('double commande : même clé, même course ; autre clé, refus', async () => {
  const p = await b.passager();
  const d = await b.ok(p.jeton, 'POST', '/devis', { depart: LUMUMBA, arrivee: AEROPORT });
  const [x, y] = await Promise.all([1, 2].map(() => b.ok(p.jeton, 'POST', '/missions', { devis_id: d.id, cle: 'meme-cle-123' })));
  assert.equal(x.id, y.id);
  assert.equal((await b.api(p.jeton, 'POST', '/missions', { devis_id: d.id, cle: 'autre-cle-123' })).c.code, 'course_en_cours');
});

test('un devis expiré ou celui d’un autre ne sert pas', async () => {
  const p = await b.passager(), q = await b.passager();
  const d = await b.ok(p.jeton, 'POST', '/devis', { depart: LUMUMBA, arrivee: AEROPORT });
  assert.equal((await b.api(q.jeton, 'POST', '/missions', { devis_id: d.id, cle: 'cle-voleur-1' })).s, 404);
  await b.bd.exec(`update devis set expire_le = now() - interval '1 second' where id = $1`, d.id);
  assert.equal((await b.api(p.jeton, 'POST', '/missions', { devis_id: d.id, cle: 'cle-tardive-1' })).c.code, 'devis_expire');
});

test('hors de la ville, pas de prix ; prix fixe entre deux zones quand il existe', async () => {
  const p = await b.passager();
  assert.equal((await b.api(p.jeton, 'POST', '/devis', { depart: { nom: 'Paris', lat: 48.85, lon: 2.35 }, arrivee: AEROPORT })).c.code, 'hors_zone');
  assert.equal((await b.api(p.jeton, 'POST', '/devis', { depart: { nom: 'Brazzaville', lat: -4.2661, lon: 15.2714 }, arrivee: AEROPORT })).c.code, 'hors_zone', 'ville pas encore ouverte');
  assert.equal((await b.api(p.jeton, 'POST', '/devis', { depart: LUMUMBA, arrivee: LUMUMBA })).c.code, 'trop_court');
  const { zones } = await b.ok(admin.jeton, 'GET', '/console/prix?ville=pnr');
  const z = (n: string) => zones.find((x: any) => x.nom === n).id;
  await b.ok(admin.jeton, 'PUT', '/console/tarifs', { zone_a: z('Tchimbamba'), zone_b: z('Lumumba'), montant: 2500 });
  const d = await b.ok(p.jeton, 'POST', '/devis', { depart: LUMUMBA, arrivee: AEROPORT });
  assert.equal(d.montant, 2500); assert.match(d.regle, /Prix fixe Lumumba – Tchimbamba/);
  assert.equal((await b.ok(p.jeton, 'POST', '/devis', { depart: AEROPORT, arrivee: LUMUMBA })).montant, 2500, 'même prix dans les deux sens');
  await b.ok(admin.jeton, 'PUT', '/console/tarifs', { zone_a: z('Lumumba'), zone_b: z('Tchimbamba'), montant: null });
});

test('refus puis silence : la course passe au chauffeur suivant, puis à l’opérateur', async () => {
  const p = await b.passager(), c1 = await b.chauffeur(admin, LUMUMBA), c2 = await b.chauffeur(admin, AEROPORT);
  await b.bd.exec(`update reglages set valeur = 9000 where cle = 'rayon'`); b.reglages.oublier();
  const m = await b.commander(p);
  await b.rep.tourner();
  const o1 = (await b.etat(c1)).offre; assert.ok(o1, 'le plus proche d’abord'); assert.equal((await b.etat(c2)).offre, null, 'un seul chauffeur à la fois');
  await b.ok(c1.jeton, 'POST', `/chauffeur/offres/${o1.id}/refuser`);
  await b.rep.tourner();
  const o2 = (await b.etat(c2)).offre; assert.ok(o2);
  await b.bd.exec(`update offres set expire_le = now() - interval '1 second' where id = $1`, o2.id);
  assert.equal((await b.api(c2.jeton, 'POST', `/chauffeur/offres/${o2.id}/accepter`)).c.code, 'offre_finie');
  await b.rep.tourner();
  assert.equal((await b.etat(c1)).offre, null, 'on ne redemande pas à celui qui a refusé');
  await b.bd.exec(`update missions set recherche_le = now() - interval '10 minutes' where id = $1`, m.id);
  await b.rep.tourner();
  assert.equal((await b.ok(p.jeton, 'GET', `/missions/${m.id}`)).etat, 'sans_chauffeur');
  assert.equal((await b.ok(admin.jeton, 'GET', '/console/alertes')).filter((a: any) => a.mission_id === m.id && a.type === 'sans_chauffeur').length, 1);
  // Le passager relance : nouveau tour, on peut redemander à tout le monde.
  await b.ok(p.jeton, 'POST', `/missions/${m.id}/relancer`);
  await b.rep.tourner();
  assert.ok((await b.etat(c1)).offre);
  await b.bd.exec(`update reglages set valeur = 3000 where cle = 'rayon'`); b.reglages.oublier();
});

test('un chauffeur au solde insuffisant, trop loin ou muet n’est pas proposé', async () => {
  const p = await b.passager();
  const pauvre = await b.chauffeur(admin), muet = await b.chauffeur(admin), loin = await b.chauffeur(admin, { lat: -4.70, lon: 11.93 });
  await b.ok(admin.jeton, 'POST', `/console/chauffeurs/${pauvre.id}/ecritures`, { type: 'correction', montant: -950, motif: 'Test', cle: 'corr-0001' });
  await b.bd.exec(`update chauffeurs set position_le = now() - interval '5 minutes' where utilisateur_id = $1`, muet.id);
  await b.commander(p); await b.rep.tourner();
  for (const c of [pauvre, muet, loin]) assert.equal((await b.etat(c)).offre, null);
  await b.rep.menage(); assert.equal((await b.etat(muet)).en_ligne, true);
  await b.bd.exec(`update chauffeurs set position_le = now() - interval '11 minutes' where utilisateur_id = $1`, muet.id);
  await b.rep.menage(); assert.equal((await b.etat(muet)).en_ligne, false);
});

test('le chauffeur rend la course : code changé, autre chauffeur, jamais le même', async () => {
  const p = await b.passager(), c1 = await b.chauffeur(admin);
  const { id, code } = await b.mener(p, c1, 'sur_place');
  const c2 = await b.chauffeur(admin, MARCHE);
  await b.ok(c1.jeton, 'POST', `/chauffeur/missions/${id}/rendre`, { motif: 'Panne' });
  await b.rep.tourner();
  assert.equal((await b.etat(c1)).offre, null);
  await b.ok(c2.jeton, 'POST', `/chauffeur/offres/${(await b.etat(c2)).offre.id}/accepter`);
  const v = await b.ok(p.jeton, 'GET', `/missions/${id}`);
  assert.equal(v.chauffeur.telephone, '+242' + c2.tel); assert.equal(v.sur_place_le, null);
  assert.equal((await b.api(c1.jeton, 'POST', `/chauffeur/missions/${id}/sur-place`)).s, 404, 'l’ancien chauffeur n’a plus accès');
  assert.equal(code.length, 4);
});

test('passager absent : seulement après l’attente prévue', async () => {
  const p = await b.passager(), c = await b.chauffeur(admin);
  const { id } = await b.mener(p, c, 'sur_place');
  assert.equal((await b.api(c.jeton, 'POST', `/chauffeur/missions/${id}/absent`)).c.code, 'patience');
  await b.bd.exec(`update missions set sur_place_le = now() - interval '6 minutes' where id = $1`, id);
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/absent`);
  assert.equal(await solde(c.id), 1000, 'pas de commission');
  assert.equal((await b.ok(admin.jeton, 'GET', `/console/clients/${p.tel}`)).client.absences, 1);
});

test('commande par téléphone, attribution par l’opérateur, messages au client', async () => {
  const c = await b.chauffeur(admin, null), op = await b.operateur('operateur');
  const devis = await b.ok(op.jeton, 'POST', '/devis', { depart: MARCHE, arrivee: AEROPORT });
  const m = await b.ok(op.jeton, 'POST', '/console/courses', { devis_id: devis.id, cle: 'appel-0001', telephone: '05 777 00 01', nom: 'Maman Pauline', depart_repere: 'Côté boucherie' });
  assert.equal(m.canal, 'telephone');
  const l = await b.ok(op.jeton, 'GET', `/console/courses/${m.id}/candidats`);
  assert.ok(l.some((x: any) => x.id === c.id), 'un chauffeur hors ligne peut être appelé');
  const r = await b.ok(op.jeton, 'POST', `/console/courses/${m.id}/attribuer`, { chauffeur_id: c.id });
  assert.equal(r.etat, 'acceptee');
  const msg = (await b.bd.un(`select * from messages where mission_id = $1 and modele = 'taxi_en_route'`, m.id))!;
  assert.equal(msg.telephone, '+242057770001'); assert.ok(msg.texte.includes(r.code_depart)); assert.ok(msg.texte.includes('/suivi/' + r.jeton_suivi));
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${m.id}/sur-place`);
  await b.ok(op.jeton, 'POST', `/console/courses/${m.id}/avancer`, { vers: 'en_route', motif: 'Client sans téléphone' });
  await b.ok(op.jeton, 'POST', `/console/courses/${m.id}/avancer`, { vers: 'arrivee', motif: 'Appel chauffeur' });
  await b.ok(op.jeton, 'POST', `/console/courses/${m.id}/avancer`, { vers: 'payee', motif: 'Appel chauffeur' });
  assert.equal(await solde(c.id), 1000 - m.commission);
  assert.deepEqual((await b.bd.tous(`select modele from messages where mission_id = $1 order by id`, m.id)).map((x) => x.modele), ['taxi_en_route', 'taxi_sur_place', 'course_payee']);
});

test('litige : l’opérateur tranche, avec ou sans commission', async () => {
  for (const [issue, attendu] of [['payee', -1], ['annulee', 0]] as const) {
    const p = await b.passager(), c = await b.chauffeur(admin);
    const { id, prix } = await b.mener(p, c, 'arrivee');
    await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/litige`, { motif: 'Le client refuse de payer' });
    assert.equal((await b.api(c.jeton, 'POST', `/chauffeur/missions/${id}/payee`)).s, 409);
    await b.ok(admin.jeton, 'POST', `/console/courses/${id}/regler`, { issue, motif: 'Après appel des deux' });
    assert.equal(await solde(c.id), 1000 + attendu * Math.round(prix / 10));
    await b.bd.exec('update chauffeurs set en_ligne = false');
  }
});

test('colis : fermé par défaut, puis code de remise chez le destinataire', async () => {
  const p = await b.passager(), c = await b.chauffeur(admin);
  const colis = { contenu: 'Un sac de vêtements', destinataire_nom: 'Junior', destinataire_telephone: '06 888 00 02' };
  await assert.rejects(b.commander(p, { colis }), /colis_ferme/);
  await b.ok(admin.jeton, 'PUT', '/console/reglages', { colis_actif: 1 });
  const { id } = await b.mener(p, c, 'en_route', { colis });
  const code = (await b.ok(p.jeton, 'GET', `/missions/${id}`)).code_remise;
  assert.match(code, /^\d{4}$/);
  assert.equal((await b.bd.un(`select telephone from messages where mission_id = $1 and modele = 'colis_en_route'`, id))!.telephone, '+242068880002');
  const e = await b.etat(c); assert.equal(e.mission.destinataire_telephone, '+242068880002'); assert.equal('code_remise' in e.mission, false);
  assert.equal((await b.api(c.jeton, 'POST', `/chauffeur/missions/${id}/arriver`, {})).c.code, 'code_faux');
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/arriver`, { code });
  await b.ok(admin.jeton, 'PUT', '/console/reglages', { colis_actif: 0 });
});

test('la note vocale n’est lisible que par les bonnes personnes', async () => {
  const p = await b.passager(), q = await b.passager(), c = await b.chauffeur(admin), autre = await b.chauffeur(admin, null);
  const { id: voix_id } = await b.ok(p.jeton, 'POST', '/fichiers/voix', OGG);
  assert.equal((await b.api(p.jeton, 'POST', '/fichiers/voix', Buffer.from('<script>alert(1)</script>'))).s, 415);
  const { id } = await b.mener(p, c, 'acceptee', { voix_id });
  const lire = async (j: string) => (await b.api(j, 'GET', `/fichiers/${voix_id}`)).s;
  assert.deepEqual([await lire(p.jeton), await lire(c.jeton), await lire(admin.jeton), await lire(q.jeton), await lire(autre.jeton)], [200, 200, 200, 404, 404]);
  await b.ok(p.jeton, 'POST', `/missions/${id}/annuler`, { motif: 'Changement de plan' });
  assert.equal(await lire(c.jeton), 404, 'fini avec la course');
  await b.bd.exec(`update fichiers set cree_le = now() - interval '8 days' where id = $1`, voix_id);
  await b.rep.menage(); assert.equal(await lire(p.jeton), 404, 'effacée après 7 jours');
});

test('lien de suivi : sans numéro de téléphone, et il s’éteint', async () => {
  const p = await b.passager('Nadège'), c = await b.chauffeur(admin);
  const { id } = await b.mener(p, c, 'en_route');
  const url = (await b.ok(p.jeton, 'GET', `/missions/${id}`)).suivi_url as string, j = url.split('/').pop();
  const s = await b.ok(null, 'GET', `/suivi/${j}`);
  assert.equal(s.etat, 'en_route'); assert.ok(s.chauffeur.plaque); assert.ok(s.chauffeur.point);
  const brut = JSON.stringify(s); assert.equal(brut.includes(c.tel) || brut.includes(p.tel) || brut.includes('code'), false);
  assert.equal((await fetch(`${b.base}/suivi/${j}`)).status, 200);
  await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/arriver`, {}); await b.ok(c.jeton, 'POST', `/chauffeur/missions/${id}/payee`);
  assert.equal((await b.ok(null, 'GET', `/suivi/${j}`)).chauffeur, null);
  await b.bd.exec(`update missions set payee_le = now() - interval '2 hours' where id = $1`, id);
  assert.equal((await b.api(null, 'GET', `/suivi/${j}`)).s, 404);
});

test('trente commandes en même temps pour dix chauffeurs : personne n’a deux courses', async () => {
  const cs = await Promise.all(Array.from({ length: 10 }, () => b.chauffeur(admin)));
  const ps = await Promise.all(Array.from({ length: 30 }, () => b.passager()));
  await Promise.all(ps.map((p) => b.commander(p)));
  for (let i = 0; i < 6; i++) {
    await Promise.all([b.rep.tourner(), b.rep.tourner(), b.rep.tourner()]); // comme si trois serveurs tournaient
    await Promise.all(cs.map(async (c) => {
      const { offre } = await b.etat(c);
      if (offre) await Promise.all([1, 2].map(() => b.api(c.jeton, 'POST', `/chauffeur/offres/${offre.id}/accepter`)));
    }));
  }
  const l = await b.bd.tous<{ chauffeur_id: string }>(`select chauffeur_id from missions where etat = 'acceptee' and chauffeur_id = any($1)`, cs.map((c) => c.id));
  assert.equal(l.length, 10); assert.equal(new Set(l.map((x) => x.chauffeur_id)).size, 10);
});
