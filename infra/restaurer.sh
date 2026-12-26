#!/usr/bin/env bash
# Remet la base et les documents d'une sauvegarde : ./restaurer.sh 2027-01-31_0200
set -euo pipefail
cd "$(dirname "$0")"
j=${1:?Indiquez la date, par exemple : ./restaurer.sh $(ls sauvegardes 2>/dev/null | sed -n 's/^base-\(.*\)\.dump$/\1/p' | tail -1)}
[ -f "sauvegardes/base-$j.dump" ] || { echo "sauvegardes/base-$j.dump n'existe pas."; exit 1; }
if [ "${2:-}" != --oui ]; then read -rp "Remplacer TOUTES les données actuelles par celles du $j ? Tapez oui : " r; [ "$r" = oui ] || exit 1; fi
docker compose stop serveur
docker compose exec -T base bash -c 'dropdb -U nazoya --force --if-exists nazoya && createdb -U nazoya nazoya'
docker compose exec -T base pg_restore -U nazoya -d nazoya --no-owner --exit-on-error < "sauvegardes/base-$j.dump"
if [ -f "sauvegardes/fichiers-$j.tgz" ]; then docker compose run --rm -T --no-deps --user root --entrypoint tar serveur -C /donnees -xzf - < "sauvegardes/fichiers-$j.tgz"; fi
docker compose up -d serveur
echo "Données du $j remises en place."
