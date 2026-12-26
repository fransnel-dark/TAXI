# Architecture technique

Application de commande de taxi pour le Congo-Brazzaville. Nom de travail : **Nazoya**.

Ce document sert de référence au développement. Il décrit ce qui sera construit : à ce jour, seule la maquette `prototype/index.html` existe.

## 1. Principes

1. **Un seul serveur, découpé en modules.** Un développeur seul ne peut pas exploiter dix services. Les modules ont des frontières nettes et pourront être séparés plus tard.
2. **Le serveur décide.** Prix, commission, état de la course et solde sont calculés côté serveur. Les applications affichent et demandent.
3. **Le réseau coupe.** Chaque action peut être renvoyée sans être exécutée deux fois (clé d'idempotence). L'application redemande l'état complet de la course à la reconnexion.
4. **L'argent ne s'efface pas.** Le solde d'un chauffeur est la somme de lignes jamais modifiées ni supprimées.
5. **Une course est une mission.** Le même moteur servira aux colis en phase 2.

## 2. Vue d'ensemble

```mermaid
flowchart TB
  P[App passager<br/>Flutter, Android] --> S
  C[App chauffeur<br/>Flutter, Android] --> S
  T[Appel ou WhatsApp] --> O[Console opérateur<br/>web]
  O --> S[Serveur NestJS<br/>API REST + WebSocket]
  S --> DB[(PostgreSQL + PostGIS)]
  S --> R[(Redis<br/>positions, files)]
  S --> F[(Fichiers<br/>voix, pièces)]
  S --> M[OSRM<br/>distances]
  S --> W[WhatsApp, SMS en secours]
  S --> N[Firebase Cloud Messaging]
  S --> A[MTN MoMo, Airtel Money<br/>recharge des soldes]
```

| Élément | Choix | Raison |
| --- | --- | --- |
| Applications | Flutter, Android d'abord | Un code pour deux applications, iPhone possible ensuite |
| Serveur | TypeScript, NestJS | Modules clairs, types partagés avec la console |
| Console | React, TypeScript | Écrans de gestion, tableau en direct |
| Base | PostgreSQL + PostGIS | Transactions fiables, recherche par distance |
| Temps réel | WebSocket, Redis | Positions et offres en direct |
| Carte | OpenStreetMap, OSRM auto-hébergé | Pas de facture à la requête |
| Hébergement | Un serveur, Docker Compose | Suffisant pour le pilote, simple à sauvegarder |

## 3. Modules du serveur

| Module | Responsabilité |
| --- | --- |
| `comptes` | Connexion par code WhatsApp (SMS en secours), rôles, appareils |
| `chauffeurs` | Dossier, pièces, validation, véhicule, mise en ligne |
| `lieux` | Repères connus, zones, notes vocales, adresses favorites |
| `prix` | Grille par zone et par horaire, devis valable 5 minutes |
| `attribution` | Choix du chauffeur, offres successives, délais |
| `missions` | États de la course, code de départ, annulation, reçu |
| `soldes` | Recharge, commission, bonus, corrections |
| `secours` | SOS, partage du trajet, incidents |
| `messages` | WhatsApp, SMS, notifications, modèles par langue |
| `operateur` | Commande par téléphone, suivi, réglages, journal d'audit |

## 4. États d'une course

```mermaid
stateDiagram-v2
  [*] --> demandee
  demandee --> proposee: chauffeur trouvé
  proposee --> proposee: refus ou délai, suivant
  proposee --> sans_chauffeur: plus personne
  sans_chauffeur --> proposee: relance par l'opérateur
  sans_chauffeur --> annulee
  proposee --> acceptee: « j'arrive »
  acceptee --> sur_place
  sur_place --> en_route: code correct
  en_route --> arrivee
  arrivee --> payee: argent reçu
  arrivee --> litige: désaccord
  litige --> payee: décision de l'opérateur
  litige --> annulee: décision de l'opérateur
  demandee --> annulee
  proposee --> annulee
  acceptee --> annulee
  sur_place --> annulee
  payee --> [*]
  annulee --> [*]
```

Règles :

- Une transition passe par une seule fonction, dans une transaction, avec verrou sur la mission.
- Deux chauffeurs ne peuvent pas accepter la même course : la mise à jour exige l'état `proposee` et le bon chauffeur.
- Chaque transition écrit une ligne dans `mission_evenements` (qui, quand, où).
- Cinq codes de départ faux bloquent la saisie et préviennent l'opérateur.
- La commission est prélevée au passage à `payee`, dans la même transaction, une seule fois.

## 5. Attribution

1. Prendre les chauffeurs en ligne, libres, position de moins de 60 secondes, dans un rayon de 3 km.
2. Écarter ceux dont le solde ne couvre pas la commission.
3. Calculer le temps d'arrivée avec OSRM pour les 10 plus proches.
4. Proposer au premier pendant 20 secondes, puis au suivant.
5. Après 5 refus ou 2 minutes, élargir à 6 km et prévenir l'opérateur.

Ces valeurs sont des réglages de départ, modifiables dans la console et à ajuster pendant le pilote.

## 6. Données principales

| Table | Champs essentiels |
| --- | --- |
| `utilisateurs` | id, telephone (unique), nom, role, langue, statut |
| `chauffeurs` | utilisateur_id, statut_dossier, note_moyenne, ville_id |
| `vehicules` | chauffeur_id, plaque, modele, couleur, numero_municipal |
| `pieces` | chauffeur_id, type, fichier, expire_le, verifie_par |
| `villes`, `zones` | nom, contour (polygone), actif |
| `reperes` | nom, autres_noms, point, zone_id, verifie |
| `tarifs` | ville_id, zone_depart, zone_arrivee, plage_horaire, montant |
| `missions` | id, type (`course` ou `colis`), canal (`appli` ou `telephone`), passager_id, chauffeur_id, depart, repere_depart, voix_depart, arrivee, prix, taux_commission, mode_paiement, code_depart_hache, etat |
| `mission_evenements` | mission_id, etat, auteur_id, position, cree_le |
| `offres` | mission_id, chauffeur_id, envoyee_le, reponse |
| `ecritures` | chauffeur_id, type (`recharge`, `commission`, `bonus`, `correction`), montant signé, mission_id, reference_externe (unique), cree_le |
| `recharges` | chauffeur_id, operateur (`mtn` ou `airtel`), montant, etat, reference |
| `alertes` | mission_id, auteur_id, position, traitee_par, traitee_le |
| `journal` | auteur_id, action, objet, avant, apres, cree_le |

Montants : entiers en francs CFA, jamais de décimales flottantes. Le taux de commission est copié sur la mission au moment du devis, pour qu'un changement de réglage ne touche pas les courses en cours.

## 7. API, premières routes

```text
POST /auth/code                    demander un code de connexion
POST /auth/verifier                échanger le code contre une session
GET  /lieux?q=                     chercher un repère
POST /devis                        prix fixe pour un trajet
POST /missions                     commander (en-tête Idempotency-Key)
GET  /missions/:id                 état complet, utilisé à la reconnexion
POST /missions/:id/annuler
POST /offres/:id/accepter          chauffeur
POST /offres/:id/refuser           chauffeur
POST /missions/:id/sur-place       chauffeur
POST /missions/:id/demarrer        chauffeur, avec le code
POST /missions/:id/arrivee         chauffeur
POST /missions/:id/argent-recu     chauffeur
POST /missions/:id/note            passager
POST /missions/:id/sos             passager ou chauffeur
GET  /moi/solde                    chauffeur
POST /moi/recharges                chauffeur
POST /paiements/:operateur/retour  notification de l'opérateur, signature vérifiée
POST /operateur/missions           commande par téléphone
PATCH /operateur/chauffeurs/:id    valider ou suspendre un dossier
```

WebSocket : `position` (chauffeur vers serveur, toutes les 5 à 15 s selon l'état), `offre`, `mission`, `solde`, `alerte`.

## 8. Paiement

- **Première version :** le passager paie le chauffeur, en espèces ou par Mobile Money. Le serveur ne touche pas cet argent.
- **Solde du chauffeur :** il recharge par MTN MoMo ou Airtel Money. Le crédit n'est écrit qu'après confirmation de l'opérateur, et une référence ne peut servir qu'une fois.
- **Recharge restée « en attente » :** une tâche redemande l'état à l'opérateur, puis alerte la console.
- **Plus tard :** paiement dans l'application, après étude des frais et des autorisations.

## 9. Sécurité et données personnelles

- Codes de connexion et codes de départ : hachés, durée courte, nombre d'essais limité.
- Numéros de téléphone masqués entre passager et chauffeur quand la solution d'appel le permet.
- Pièces des chauffeurs : stockage privé, liens temporaires, accès journalisé.
- Positions précises conservées 30 jours, notes vocales 7 jours : durées proposées, à confirmer avec la loi congolaise.
- Rôles séparés : passager, chauffeur, opérateur, administrateur.
- Secrets dans l'environnement du serveur, jamais dans le dépôt.
- Sauvegarde chiffrée de la base chaque nuit, restauration testée avant le pilote.

## 10. Organisation prévue du dépôt

```text
prototype/        maquette cliquable (existe)
docs/             ce document (existe)
serveur/          API NestJS, migrations, tests
console/          interface de l'opérateur
applis/passager/  application Flutter
applis/chauffeur/ application Flutter
applis/commun/    code partagé des deux applications
infra/            Docker Compose, sauvegardes
```

## 11. Ordre de construction

| Étape | Dates visées | Terminé quand |
| --- | --- | --- |
| Socle : comptes, prix, missions, soldes, console | 28 déc. au 17 janv. | Une course créée dans la console va jusqu'à `payee` et la commission est exacte |
| Applications passager et chauffeur | 11 janv. au 14 févr. | Une course complète entre deux vrais téléphones, avec une coupure réseau au milieu |
| Test fermé | 15 févr. au 14 mars | 12 testeurs pendant 14 jours, aucun écart de solde |
| Pilote | 15 mars au 16 mai | Autorisation écrite reçue, 8 demandes sur 10 servies en moins de 10 minutes |
| Toute la ville | À partir du 17 mai | |

Tests à écrire en premier : transitions interdites, double acceptation, commission prélevée une seule fois, recharge notifiée deux fois.

## 12. Questions ouvertes

- Ville du pilote : Pointe-Noire recommandée, à confirmer sur place.
- Prix affichable légalement : l'arrêté de 1994 mentionne 700 F, l'usage est de 1 000 F.
- Régime applicable à une plateforme : réponse écrite attendue des transports terrestres.
- Recharge : comptes marchands directs MTN et Airtel, ou agrégateur.
