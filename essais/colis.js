const { jouer, paire, toucher, voir, photo, ecrire, trajet, code, api, jetonDe } = require('./outils.js');

// Livraison d'un colis, avec le code de remise. Ouvre le service le temps de l'essai.
jouer('colis', async (b) => {
  const chef = await jetonDe('06 000 00 01', 'console'), avant = (await api(chef, '/console/reglages')).find((r) => r.cle === 'colis_actif').valeur;
  await api(chef, '/console/reglages', { colis_actif: 1 }, 'PUT');
  try {
    const [pa, ch] = await paire(b, 'Paul', '05 000 00 12', -4.7985, 11.847);
    await toucher(pa, 'Un colis'); await trajet(pa, 'lumumba', /Rond-point Lumumba/);
    await ecrire(pa, /Contenu/, 'Un carton'); await ecrire(pa, /Qui le reçoit/, 'Rose'); await ecrire(pa, /Son téléphone/, '06 611 44 55'); await toucher(pa, /Commander pour/);
    await voir(ch, 'Colis pour vous'); await toucher(ch, 'Accepter'); await toucher(ch, 'Je suis au point de départ'); await voir(pa, 'Votre taxi est là');
    await ecrire(ch, /Code du client/, await code(pa)); await toucher(ch, 'Partir avec le colis'); await voir(ch, 'Livrez le colis'); await voir(pa, 'Votre colis est en route'); await photo(ch, 'livrer');
    await ecrire(ch, /Code de remise/, await code(pa)); await toucher(ch, 'Colis remis'); await toucher(ch, /ai reçu l.argent/); await voir(pa, /Merci/);
  } finally { await api(chef, '/console/reglages', { colis_actif: avant }, 'PUT'); }
});
