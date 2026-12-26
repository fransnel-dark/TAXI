# TAXI

Commande de taxi et livraison de colis pour le Congo-Brazzaville. Nom de travail : **Nazoya** (« j'arrive » en lingala).

| Dossier | Contenu |
| --- | --- |
| [`serveur/`](serveur) | API, attribution des courses, soldes, temps réel (NestJS, PostgreSQL) |
| [`console/`](console) | Site de l'opérateur : commandes par téléphone, chauffeurs, alertes, prix |
| [`applis/`](applis) | Applications passager et chauffeur (Flutter), et leur code commun |
| [`essais/`](essais) | Parcours complets joués dans un navigateur |
| [`infra/`](infra) | Installation sur un serveur, sauvegarde, restauration, carte |
| [`docs/architecture.md`](docs/architecture.md) | Comment le système fonctionne, et pourquoi |
| [`docs/essai.md`](docs/essai.md) | L'essayer sur de vrais téléphones, gratuitement |
| [`docs/mise-en-service.md`](docs/mise-en-service.md) | Lancer la démonstration, installer, ouvrir au public |
| [`prototype/`](prototype/index.html) | Maquette cliquable du départ |

## Essayer

Suivre [« Voir le système sur un ordinateur »](docs/mise-en-service.md#1-voir-le-système-sur-un-ordinateur).

## Vérifier

```bash
(cd serveur && npm test)                       # demande PostgreSQL, voir le guide
(cd applis/commun && flutter test)             # idem dans passager et chauffeur
(cd essais && npm install && node lancer.js)   # serveur de démonstration lancé sur le port 3000
```

## État au 26 décembre 2026

Le système fonctionne de bout en bout en mode démonstration. Avant d'ouvrir au public, il reste à brancher les vrais comptes WhatsApp et pawaPay, à essayer les applis sur de vrais téléphones, et à obtenir l'autorisation des transports. La liste complète est dans le guide de mise en service.
