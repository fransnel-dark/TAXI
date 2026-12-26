const { jouer, ouvrir, entrer, toucher, voir, ecrire, numero, etape, fautes, jetonDe, H } = require('./outils.js');

// Un nouveau chauffeur envoie son dossier ; le bureau le valide dans la console ; le chauffeur passe en ligne.
jouer('inscription', async (b) => {
  const chef = await jetonDe('06 000 00 01', 'console'), nom = 'Essai ' + Date.now().toString(36);
  const nv = await ouvrir(b, 'chauffeur', -4.79, 11.86); await entrer(nv, numero('05')); await voir(nv, 'Vous et votre taxi'); await ecrire(nv, 'Nom et prénom', nom); await ecrire(nv, /^Plaque/, 'T' + String(Date.now()).slice(-6)); await ecrire(nv, /Modèle/, 'Toyota Corolla'); await ecrire(nv, /Couleur/, 'bleu et blanc'); await toucher(nv, 'Continuer'); await voir(nv, 'Vos documents');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  for (const n of ['Permis de conduire', 'Carte grise', 'Assurance', 'Pièce d’identité', 'Photo de la voiture']) {
    await nv.getByRole('button', { name: n }).first().click(); if (/Permis|Assurance/.test(n)) { await ecrire(nv, /Date d.expiration/, '31122028'); await toucher(nv, 'Continuer'); }
    const fc = nv.waitForEvent('filechooser', { timeout: 9000 }); await toucher(nv, 'Choisir une image déjà prise'); await (await fc).setFiles({ name: 'p.png', mimeType: 'image/png', buffer: png }); await nv.waitForTimeout(700);
  }
  await voir(nv, 'Dossier envoyé'); etape('dossier complet envoyé');
  // le bureau ouvre la console, regarde la pièce et valide
  const co = await b.newPage({ viewport: { width: 1360, height: 860 } }); co.on('pageerror', (e) => fautes.push('console ' + e.message)); co.setDefaultTimeout(9000);
  await co.addInitScript((j) => localStorage.setItem('nazoya-console', j), chef);
  await co.goto(H + '/console/#/chauffeurs'); await co.getByText(nom).first().click(); await co.waitForTimeout(900); 
  for (let i = 0; i < 5; i++) { await co.getByRole('button', { name: /^Accepter/ }).first().click(); await co.waitForTimeout(500); }
  await co.getByRole('button', { name: /^Valider/ }).first().click(); await co.waitForTimeout(500); const oui = co.getByRole('dialog').getByRole('button').last(); if (await oui.count()) await oui.click().catch(() => {});
  await voir(nv, 'Vous êtes hors ligne'); etape('validé par le bureau, le chauffeur le voit tout seul');
  await toucher(nv, 'Passer en ligne'); await voir(nv, 'Vous êtes en ligne'); await toucher(nv, 'Passer hors ligne'); await voir(nv, 'Vous êtes hors ligne'); etape('nouveau chauffeur en ligne puis hors ligne');
});
