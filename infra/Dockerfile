# À construire depuis la racine du dépôt : docker build -f infra/Dockerfile -t nazoya .
FROM node:22-slim AS serveur
WORKDIR /src/serveur
COPY serveur/package*.json ./
RUN npm ci
COPY serveur/ ./
RUN npm run build && rm -rf dist/test && npm prune --omit=dev

FROM node:22-slim AS console
WORKDIR /src/console
COPY console/package*.json ./
RUN npm ci
COPY console/ ./
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production DOSSIER_FICHIERS=/donnees/fichiers DOSSIER_WEB=/app/web
WORKDIR /app/serveur
# Les versions web des applis passager et chauffeur, si elles ont été construites avant (l'intégration continue le fait).
COPY we[b]/ /app/web/
COPY --from=console /src/web/console /app/web/console
COPY --from=serveur /src/serveur/node_modules ./node_modules
COPY --from=serveur /src/serveur/dist ./dist
COPY serveur/package.json ./
COPY serveur/migrations ./migrations
RUN mkdir -p /donnees/fichiers && chown -R node:node /donnees
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/sante').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/src/main.js"]
