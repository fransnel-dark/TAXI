const { jouer, paire, toucher, voir, photo, ecrire, trajet, code } = require('./outils.js');

// Une course entière entre les deux applis, de la commande à la note.
jouer('course', async (b) => {
  const [pa, ch] = await paire(b, 'Marie', '05 000 00 11', -4.786, 11.867);
  await trajet(pa, 'aeropor', /Aéroport Agostinho-Neto/); await photo(pa, 'prix');
  await ecrire(pa, /Où exactement/, 'Portail vert'); await toucher(pa, /Commander pour/); await voir(pa, 'On cherche votre taxi');
  await voir(ch, 'Course pour vous'); await photo(ch, 'offre'); await toucher(ch, 'Accepter'); await voir(ch, /Allez chercher/); await voir(pa, /Votre taxi arrive/); await photo(pa, 'approche');
  await toucher(ch, 'Je suis au point de départ'); await voir(pa, 'Votre taxi est là');
  await ecrire(ch, /Code du client/, await code(pa)); await toucher(ch, 'Démarrer la course'); await voir(ch, /Conduisez/); await voir(pa, 'En route');
  await toucher(ch, 'Nous y sommes'); await voir(pa, 'Vous y êtes'); await toucher(ch, /ai reçu l.argent/);
  await voir(pa, 'Merci, bonne journée'); await toucher(pa, '5 étoiles'); await toucher(pa, 'Envoyer la note'); await voir(pa, 'Où allez-vous ?');
});
