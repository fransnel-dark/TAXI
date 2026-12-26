const { jouer, paire, toucher, voir, trajet, etape, api, jetonDe } = require('./outils.js');

// Le réseau coupe au pire moment, puis SOS, annulation et recharge.
jouer('coupures', async (b) => {
  const admin = await jetonDe('06 000 00 01', 'console'), [pa, ch] = await paire(b, 'Awa', '05 000 00 13', -4.7915, 11.883);
  await trajet(pa, 'lumumba', /Rond-point Lumumba/);
  await toucher(pa, 'Expliquer avec ma voix'); await pa.waitForTimeout(1500); await toucher(pa, /Terminer/); await voir(pa, 'Message vocal joint');
  await toucher(pa, /Commander pour/); await voir(pa, 'On cherche votre taxi'); await pa.context().setOffline(true);
  await toucher(ch, 'Accepter'); await voir(ch, /Allez chercher/); await voir(pa, /Réseau coupé/, 30000); etape('le passager sait que le réseau est coupé');
  await pa.context().setOffline(false); await voir(pa, /Votre taxi arrive/, 25000); etape('course retrouvée');
  const audio = ch.waitForResponse((r) => r.url().includes('/api/fichiers/')); await toucher(ch, 'Écouter le message vocal'); if ((await audio).status() !== 200) throw new Error('message vocal illisible');
  await ch.context().setOffline(true); await toucher(ch, 'Je suis au point de départ'); await voir(ch, /Pas de réseau/); await ch.context().setOffline(false); await ch.waitForTimeout(1000);
  await toucher(ch, 'Je suis au point de départ'); await voir(ch, /Attendez Awa/); await voir(pa, 'Votre taxi est là'); etape('geste du chauffeur repris');
  await toucher(pa, /SOS/); await toucher(pa, 'Alerter maintenant'); await voir(pa, /Alerte envoyée/); if (!(await api(admin, '/console/alertes')).some((a) => a.type === 'sos')) throw new Error('SOS absent de la console');
  await pa.waitForTimeout(700); await toucher(pa, 'Annuler la course'); await toucher(pa, /changé d.avis/); await voir(pa, 'Course annulée'); await voir(ch, 'Vous êtes en ligne'); etape('annulation connue des deux côtés');
  await ch.getByRole('tab', { name: /Argent/ }).or(ch.getByText('Argent')).first().click(); await voir(ch, 'Votre solde'); await toucher(ch, 'Recharger'); await toucher(ch, 'Envoyer la demande'); await voir(ch, /Validez/); await voir(ch, /reçue/, 15000); etape('recharge créditée');
});
