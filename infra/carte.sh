#!/usr/bin/env bash
# Prépare le fond de carte et les itinéraires du Congo à partir d'OpenStreetMap. À relancer tous les deux ou trois mois.
# Demande environ 4 Go de mémoire et 6 Go de disque pendant la préparation.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p carte; cd carte
curl -fL --retry 3 -o congo.osm.pbf https://download.geofabrik.de/africa/congo-brazzaville-latest.osm.pbf
osrm() { docker run --rm -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend:latest "$@"; }
osrm osrm-extract -p /opt/car.lua /data/congo.osm.pbf
osrm osrm-partition /data/congo.osrm
osrm osrm-customize /data/congo.osrm
docker run --rm -e JAVA_TOOL_OPTIONS=-Xmx2g -v "$PWD:/data" ghcr.io/onthegomap/planetiler:latest \
  --osm-path=/data/congo.osm.pbf --download --output=/data/congo.mbtiles --force
echo "Carte prête. Remplissez CARTE_URL et OSRM_URL dans infra/.env, puis : docker compose --profile carte up -d"
