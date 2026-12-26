/** Page publique du lien « Suivre » : tient dans un seul fichier de quelques Ko, marche sur un vieux téléphone. */
export const PAGE_SUIVI = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Suivre le trajet – Nazoya</title><style>
:root{--encre:#1c1a14;--mangue:#ffb800;--fond:#fff;--gris:#6b6558;--trait:#e5dfd0}
*{box-sizing:border-box}body{margin:0;font:17px/1.5 system-ui,sans-serif;color:var(--encre);background:var(--fond)}
header{background:var(--mangue);padding:18px 20px}header b{font-size:21px}main{max-width:520px;margin:auto;padding:24px 20px}
h1{font-size:28px;line-height:1.2;margin:0 0 4px}p{margin:0 0 16px}.g{color:var(--gris)}
.plaque{display:inline-block;border:2px solid var(--encre);border-radius:6px;padding:4px 12px;font-weight:700;font-size:21px;letter-spacing:.04em}
dl{margin:24px 0 0;border-top:1px solid var(--trait)}dl div{display:flex;gap:16px;padding:12px 0;border-bottom:1px solid var(--trait)}dt{width:96px;color:var(--gris);flex:none}dd{margin:0}
a{color:inherit}
</style></head><body><header><b>Nazoya</b></header><main id="m" aria-live="polite"><p>Chargement du trajet…</p></main><script>
var m=document.getElementById('m'),j=location.pathname.split('/').pop();
var T={recherche:'Recherche d’un taxi',sans_chauffeur:'Recherche d’un taxi',acceptee:'Le taxi arrive au départ',sur_place:'Le taxi est au point de départ',en_route:'En route',arrivee:'Arrivé à destination',payee:'Trajet terminé',annulee:'Trajet annulé',litige:'Trajet suivi par notre équipe'};
function e(t,c,x){var n=document.createElement(t);if(c)n.className=c;if(x!=null)n.textContent=x;return n}
function l(d,a,b){var v=e('div');v.appendChild(e('dt','',a));v.appendChild(typeof b==='string'?e('dd','',b):b);d.appendChild(v)}
function voir(d){m.textContent='';m.appendChild(e('h1','',d.type==='colis'&&d.etat==='en_route'?'Votre colis est en route':T[d.etat]));var c=d.chauffeur;
if(c&&c.trajet)m.appendChild(e('p','g','Environ '+Math.max(1,Math.round(c.trajet.duree_s/60))+' min'));
if(c){var p=e('p');p.appendChild(e('span','plaque',c.plaque));m.appendChild(p)}
var q=e('dl');l(q,'Départ',d.depart_nom);l(q,'Arrivée',d.arrivee_nom);if(c){l(q,'Chauffeur',c.nom);l(q,'Voiture',c.modele+' '+c.couleur);
if(c.point){var w=e('dd'),a=e('a','','Voir la position sur la carte');a.href='https://www.openstreetmap.org/?mlat='+c.point.lat+'&mlon='+c.point.lon+'#map=16/'+c.point.lat+'/'+c.point.lon;a.rel='noreferrer';w.appendChild(a);l(q,'Position',w)}}
m.appendChild(q)}
function tour(){fetch('/api/suivi/'+encodeURIComponent(j)).then(function(r){if(r.status===404){m.textContent='';m.appendChild(e('h1','','Ce lien n’est plus actif'));m.appendChild(e('p','g','Le trajet est terminé depuis plus d’une heure, ou l’adresse est incomplète.'));return}
if(!r.ok)throw 0;return r.json().then(function(d){voir(d);if(['payee','annulee'].indexOf(d.etat)<0)setTimeout(tour,10000)})}).catch(function(){setTimeout(tour,15000)})}
tour();</script></body></html>`;
