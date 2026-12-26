#!/usr/bin/env bash
# Lance toute la démonstration sur cet ordinateur, avec Docker seul. N'utilise ni ne touche une installation réelle.
#   ./demo.sh          démarrer        ./demo.sh robots   ajouter 3 chauffeurs virtuels
#   ./demo.sh stop     arrêter         ./demo.sh effacer  arrêter et effacer les données de démonstration
set -euo pipefail
cd "$(dirname "$0")"
F=.env.local; PORT=${PORT:-8080}
C=(docker compose -p nazoya-demo --env-file $F)
alea() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
if [ ! -f $F ]; then
  printf 'FICHIER_ENV=%s\nIMAGE=nazoya-demo\nMODE=demo\nCODES_SANS_LIMITE=oui\nDOMAINE=http://localhost\nURL_PUBLIQUE=http://localhost:%s\nPORT_HTTP=%s\nPORT_HTTPS=%s\nMOT_DE_PASSE_BASE=%s\nSECRET=%s\n' \
    $F "$PORT" "$PORT" "$((PORT + 363))" "$(alea)" "$(alea)" > $F
fi
case "${1:-}" in
  stop) "${C[@]}" stop; exit ;;
  effacer) "${C[@]}" down -v; rm -f $F; exit ;;
  robots) exec "${C[@]}" exec serveur node dist/src/robots.js 3 ;;
esac
for a in passager chauffeur; do
  [ -f ../web/$a/index.html ] || { echo "Il manque web/$a : téléchargez « web » depuis l'onglet Actions de GitHub et décompressez-le dans le dossier web/ du projet."; exit 1; }
done
"${C[@]}" up -d --build base serveur entree
U=$(sed -n 's/^URL_PUBLIQUE=//p' $F)
for _ in $(seq 60); do curl -sf "$U/api/sante" > /dev/null && break; sleep 1; done
"${C[@]}" exec -T serveur node dist/src/demo.js
echo "
Passager   $U/passager/    un numéro au choix, par exemple 06 600 00 01
Chauffeur  $U/chauffeur/   05 000 00 11 (jusqu'à 05 000 00 15)
Console    $U/console/     06 000 00 01"
