/** Page d'accueil de la démonstration : par où commencer, sur n'importe quel téléphone. N'existe pas en production. */
export const pageDemo = (apk: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Essayer Nazoya</title><style>
:root{--encre:#1c1a16;--mangue:#ffb814;--gris:#6b6558;--trait:#e5dfd0}
*{box-sizing:border-box}body{margin:0;font:17px/1.5 system-ui,sans-serif;color:var(--encre);background:#fff}
header{background:var(--mangue);padding:28px 20px 24px;border-bottom:10px solid #26231e}header>div,main{max-width:560px;margin:auto}main{padding:8px 20px 40px}
h1{font-size:30px;line-height:1.15;margin:0 0 8px}h2{font-size:21px;margin:28px 0 4px}p{margin:0 0 12px}small{color:var(--gris);font-size:15px}
a.b{display:block;background:var(--encre);color:#fff;text-decoration:none;font-weight:700;text-align:center;padding:15px;border-radius:12px;margin:10px 0 6px}a.c{background:#fff;color:var(--encre);box-shadow:inset 0 0 0 2px var(--encre)}
a:focus-visible{outline:3px solid #1f5fbf;outline-offset:3px}section{border-bottom:1px solid var(--trait);padding-bottom:18px}code{font:inherit;font-weight:700;overflow-wrap:anywhere}
</style></head><body><header><div><h1>Essayer Nazoya</h1><p style="margin:0">Tout est fictif : aucun vrai taxi ne vient et aucun argent ne bouge. N’écrivez pas de vraies informations personnelles.</p></div></header><main>
<section><h2>Commander un taxi</h2><p>Entrez un numéro au choix, par exemple 06 600 00 01. Le code s’affiche à l’écran.</p><a class="b" href="/passager/">Ouvrir l’appli passager</a><small>Seul devant votre téléphone ? Des chauffeurs virtuels acceptent vos courses. Prenez un départ à Pointe-Noire.</small></section>
<section><h2>Conduire</h2><p>Sur un deuxième téléphone, entrez 05 000 00 11, puis passez en ligne. Les courses de Pointe-Noire vous sont proposées, où que vous soyez.</p><a class="b" href="/chauffeur/">Ouvrir l’appli chauffeur</a></section>
<section><h2>Suivre depuis le bureau</h2><p>Sur un ordinateur de préférence, entrez 06 000 00 01.</p><a class="b" href="/console/">Ouvrir la console</a></section>
${apk ? `<section><h2>Installer sur Android</h2><p>Au premier lancement, l’appli demande l’adresse du serveur : <code id="h"></code></p><a class="b c" href="${apk}/Nazoya-passager.apk">Télécharger l’appli passager</a><a class="b c" href="${apk}/Nazoya-chauffeur.apk">Télécharger l’appli chauffeur</a><small>Android demandera d’autoriser l’installation depuis le navigateur. Sur iPhone, utilisez les boutons du haut.</small></section><script>document.getElementById('h').textContent=location.host</script>` : ''}
</main></body></html>`;
