#!/bin/sh
# Prépare la base de démonstration, lance le serveur, puis trois chauffeurs virtuels qui acceptent les courses.
set -e
export URL_PUBLIQUE="${URL_PUBLIQUE:-${RENDER_EXTERNAL_URL:-http://localhost:$PORT}}" URL_API="http://127.0.0.1:$PORT"
node dist/src/demo.js
(
  until node -e 'fetch(process.env.URL_API + "/api/sante").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))'; do sleep 2; done
  while :; do node dist/src/robots.js 3 || true; sleep 5; done
) &
exec node dist/src/main.js
