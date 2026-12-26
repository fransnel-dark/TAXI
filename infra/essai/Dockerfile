# Serveur d'essai, pour un hébergement gratuit (render.yaml). À construire depuis la racine : docker build -f infra/essai/Dockerfile .
# Les versions web des applis viennent de la dernière version d'essai publiée par l'intégration continue.
FROM node:22-slim AS construction
WORKDIR /src
COPY serveur/ serveur/
COPY console/ console/
RUN cd serveur && npm ci && npm run build && rm -rf dist/test && npm prune --omit=dev
RUN cd console && npm ci && npm run build
ARG WEB=https://github.com/fransnel-dark/taxi/releases/download/essai/web.tar.gz
ADD ${WEB} /tmp/web.tar.gz
RUN tar xzf /tmp/web.tar.gz -C web

FROM node:22-slim
ENV NODE_ENV=production DOSSIER_FICHIERS=/donnees/fichiers DOSSIER_WEB=/app/web PORT=10000
WORKDIR /app/serveur
COPY --from=construction /src/web /app/web
COPY --from=construction /src/serveur/node_modules ./node_modules
COPY --from=construction /src/serveur/dist ./dist
COPY serveur/package.json infra/essai/demarrer.sh ./
COPY serveur/migrations ./migrations
RUN mkdir -p /donnees/fichiers && chown -R node:node /donnees
USER node
CMD ["sh", "demarrer.sh"]
