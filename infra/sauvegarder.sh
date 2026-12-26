#!/usr/bin/env bash
# Copie la base et les documents. Sans argument : une fois. Avec « boucle » : chaque nuit à 2 h UTC.
set -euo pipefail
umask 077
D=${DOSSIER_SAUVEGARDES:-/sauvegardes}; F=${DOSSIER_DONNEES:-/donnees}; JOURS=${JOURS_GARDES:-14}

une() {
  local j; j=$(date -u +%Y-%m-%d_%H%M)
  pg_dump -Fc -f "$D/.en-cours.dump"
  # Une copie illisible ne sert à rien : on la relit avant de la garder.
  pg_restore -l "$D/.en-cours.dump" | grep -q 'TABLE DATA public missions'
  mv "$D/.en-cours.dump" "$D/base-$j.dump"
  if [ -d "$F" ]; then tar -C "$F" -czf "$D/fichiers-$j.tgz" .; fi
  find "$D" -maxdepth 1 -type f \( -name 'base-*.dump' -o -name 'fichiers-*.tgz' \) -mtime "+$JOURS" -delete
  echo "Sauvegarde faite : base-$j.dump ($(du -h "$D/base-$j.dump" | cut -f1))"
}

if [ "${1:-}" != boucle ]; then une; exit; fi
while true; do
  maintenant=$(date -u +%s); cible=$(date -u -d '02:00' +%s); [ "$cible" -le "$maintenant" ] && cible=$((cible + 86400))
  sleep $((cible - maintenant))
  une || echo "ÉCHEC DE LA SAUVEGARDE" >&2
done
