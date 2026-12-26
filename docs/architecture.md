# Architecture technique

Application de commande de taxi pour le Congo-Brazzaville. Nom de travail : **Nazoya**.

Ce document décrit le système tel qu'il est écrit dans ce dépôt au 26 décembre 2026.

## 1. Principes

1. **Un seul serveur, découpé en modules.** Un développeur seul ne peut pas exploiter dix services. Il n'y a qu'un programme et une base de données à surveiller.
2. **Le serveur décide.** Prix, commission, état de la course et solde sont calculés côté serveur. Les applications affichent et demandent.
3. **La base protège les règles.** Deux courses à la fois, deux commissions, un crédit en double : la base elle-même les refuse, même si le code se trompe.
4. **Le réseau coupe.** Une commande peut être renvoyée sans être créée deux fois. L'application redemande l'état complet dès qu'elle retrouve le réseau.
5. **L'argent ne s'efface pas.** Le solde d'un chauffeur est la somme de lignes que la base interdit de modifier ou de supprimer.
6. **Une course est une mission.** Le même moteur sert aux colis.

## 2. Vue d'ensemble

```mermaid
flowchart TB
  P[App passager<br/>Flutter] --> S
  C[App chauffeur<br/>Flutter] --> S
  T[Appel ou WhatsApp] --> O[Console opérateur<br/>web]
  O --> S[Serveur NestJS<br/>API + temps réel]
  S --> DB[(PostgreSQL + PostGIS)]
  S --> F[(Fichiers<br/>voix, pièces)]
  S --> W[WhatsApp, SMS en secours]
  S --> A[pawaPay<br/>MTN MoMo, Airtel Money]
  S -.-> M[OSRM et fond de carte<br/>facultatif]
```

| Élément | Choix | Raison |
| --- | --- | --- |
| Applications | Flutter, Android d'abord | Un code commun aux deux applications, iPhone possible ensuite |
| Serveur | TypeScript, NestJS 12 | Modules clairs, un seul langage avec la console |
| Console | React 19, Vite | Écrans de gestion, tableau en direct |
| Base | PostgreSQL 16 + PostGIS | Transactions fiables, recherche par distance |
| Temps réel | WebSocket | Le serveur prévient d'un changement, l'appli recharge l'état |
| Carte | OpenStreetMap, OSRM hébergé chez nous | Pas de facture à la requête |
| Hébergement | Un serveur, Docker Compose, Caddy | Suffisant pour le pilote, simple à sauvegarder |

### Ce qui a été retiré du premier plan

- **Redis.** Les positions et les files d'attente vivent dans PostgreSQL. Si le serveur redémarre pendant une recherche, elle reprend. À reconsidérer si un seul serveur ne suffit plus.
- **Firebase.** L'application chauffeur garde un service Android actif tant que le chauffeur est en ligne, et c'est elle qui sonne. Le passager reçoit un WhatsApp quand le taxi est là. À ajouter si les essais sur téléphone montrent des courses manquées.

## 3. Le code du serveur

| Fichier de `serveur/src` | Responsabilité |
| --- | --- |
| `comptes`, `securite` | Connexion par code, sessions, droits d'accès |
| `lieux`, `itineraires` | Repères, zones, devis, distances (OSRM ou estimation) |
| `missions` | États d'une course, codes, annulation, commission. **Seul endroit qui change l'état d'une course** |
| `repartition` | Choix du chauffeur, délais, tâches de fond, ménage des données |
| `passagers`, `chauffeurs`, `console` | Routes de chaque application |
| `paiements` | Recharges Mobile Money, vérifiées auprès de pawaPay |
| `messages` | File d'envoi WhatsApp puis SMS, avec nouvelles tentatives |
| `temps-reel` | WebSocket, battement de cœur |
| `suivi` | Page publique de partage du trajet, sans application |
| `fichiers` | Notes vocales et pièces, accès contrôlé |
| `demo`, `robots` | Comptes d'exemple et chauffeurs virtuels |

## 4. États d'une course

```mermaid
stateDiagram-v2
  [*] --> recherche
  recherche --> acceptee: « j'arrive »
  recherche --> sans_chauffeur: plus personne
  sans_chauffeur --> recherche: relance
  sans_chauffeur --> acceptee: attribuée par l'opérateur
  acceptee --> recherche: course rendue ou réattribuée
  acceptee --> sur_place
  sur_place --> recherche: course rendue ou réattribuée
  sur_place --> en_route: code correct
  en_route --> arrivee
  arrivee --> payee: argent reçu
  en_route --> litige: désaccord
  arrivee --> litige: désaccord
  litige --> payee: décision du bureau
  litige --> annulee: décision du bureau
  recherche --> annulee
  sans_chauffeur --> annulee
  acceptee --> annulee
  sur_place --> annulee
  payee --> [*]
  annulee --> [*]
```

- Une transition passe par une seule fonction, dans une transaction, avec verrou sur la mission.
- Chaque transition écrit une ligne dans `mission_evenements` : quoi, quand, par qui.
- Le chauffeur ne reçoit jamais le code de départ. Cinq codes faux bloquent la saisie et préviennent l'opérateur.
- La commission est prélevée au passage à `payee`, dans la même transaction.
- Pour un colis, un second code, envoyé au destinataire, prouve la remise.

## 5. Attribution

Toutes les secondes, pour chaque course en recherche :

1. Prendre les chauffeurs validés, en ligne, libres, avec une position de moins de 60 secondes, dans un rayon de 3 km.
2. Écarter ceux dont le solde ne couvre pas la commission, et ceux qui ont déjà refusé cette course.
3. Calculer le temps de route des 10 plus proches. OSRM ignore la circulation : ses durées étaient deux fois trop courtes à l'essai. Le serveur garde donc ses distances, mais n'annonce jamais plus vite que la vitesse moyenne en ville (22 km/h au départ, réglable).
4. Proposer au premier pendant 20 secondes, puis au suivant. Un chauffeur qui attend depuis longtemps gagne jusqu'à deux minutes d'avance sur les autres.
5. Après 40 secondes, élargir à 6 km. Après 2 minutes, arrêter et prévenir l'opérateur.

Ces valeurs se changent dans la console, écran **Réglages**, sans redémarrer.

## 6. Données

| Table | Contenu |
| --- | --- |
| `utilisateurs`, `sessions`, `codes_connexion` | Une personne = un numéro. Le rôle console est à part |
| `chauffeurs`, `vehicules`, `pieces` | Dossier, voiture, documents et dates d'expiration, dernière position |
| `villes`, `zones`, `tarifs`, `reperes` | Prix fixes entre deux zones, sinon prix à la distance |
| `devis` | Prix promis, valable 5 minutes |
| `missions`, `mission_evenements`, `offres`, `traces` | La course, son histoire, à qui elle a été proposée, son trajet |
| `ecritures`, `recharges` | L'argent. Le solde est la somme des écritures |
| `alertes`, `journal` | SOS et incidents, actions faites dans la console |
| `messages`, `reglages`, `fichiers` | File d'envoi, valeurs modifiables, notes vocales et pièces |

Montants : entiers en francs CFA. Le taux de commission est copié sur la mission à la commande : changer le réglage ne touche pas les courses en cours.

## 7. API

Toutes les routes sont sous `/api`, avec `Authorization: Bearer <jeton>`. Une erreur renvoie `{ "code", "message" }` ; le message est écrit pour être montré tel quel.

```text
POST /auth/code  /auth/verifier  /auth/sortir
GET  /config  /reperes?q=          POST /devis

POST /missions                     commander, avec une clé contre les doublons
GET  /missions/courante            état complet, relu à chaque reconnexion
POST /missions/:id/annuler | relancer | noter | sos | litige

GET  /chauffeur/etat               tout ce que l'appli chauffeur affiche
POST /chauffeur/ligne | position
POST /chauffeur/offres/:id/accepter | refuser
POST /chauffeur/missions/:id/sur-place | demarrer | arriver | payee | rendre | absent | litige | sos
POST /chauffeur/recharges          GET /chauffeur/ecritures

/console/…                         courses, chauffeurs, carte, alertes, prix, repères, réglages, équipe, journal
POST /paiements/pawapay            signal de pawaPay
GET  /suivi/:jeton                 suivi public d'une course
```

WebSocket sur `/temps-reel` : le premier message porte le jeton. Le serveur envoie seulement « ceci a changé » (`mission`, `offre`, `position`, `solde`, `profil`, `alerte`, `courses`) ; l'application relit ensuite l'état. Un message perdu ne laisse donc jamais un écran faux. L'application envoie `ping` toutes les 20 secondes et se reconnecte sans réponse.

## 8. Paiement

- **La course :** le passager paie le chauffeur, en espèces ou par Mobile Money. Le serveur ne touche pas cet argent.
- **Le solde du chauffeur :** il recharge par MTN MoMo ou Airtel Money, ou dépose au bureau. La commission y est prise.
- **Recharge :** la référence est enregistrée avant d'appeler pawaPay. Le signal reçu de pawaPay n'est jamais cru sur parole : le serveur va lire l'état chez eux. Sans réponse nette, il redemande, puis prévient la console après 15 minutes.
- **Plus tard :** paiement dans l'application, après étude des frais et des autorisations.

## 9. Sécurité et données personnelles

- Codes de connexion et jetons : hachés, durée courte, essais et envois limités par numéro et par adresse.
- Les codes de départ et de remise sont en clair dans la base, car l'application du passager doit pouvoir les réafficher. Ils ne sont jamais envoyés à l'application du chauffeur.
- Une session appartient à une application : un jeton passager n'ouvre ni la console ni l'application chauffeur.
- Pièces des chauffeurs : lisibles par leur propriétaire et la console seulement.
- Positions des trajets effacées après 30 jours, notes vocales après 7 jours. Durées à confirmer avec la loi congolaise.
- Une personne peut supprimer son compte depuis l'application.
- En `production`, le serveur refuse de démarrer sans canal de connexion, sans `https` ou avec un secret trop court.
- Sauvegarde chaque nuit. Elle n'est pas chiffrée : voir la copie hors du serveur dans [`mise-en-service.md`](mise-en-service.md).
- Les numéros du passager et du chauffeur sont visibles l'un pour l'autre pendant la course. Les masquer demande un service d'appel payant.

## 10. Vérifications

| Où | Quoi |
| --- | --- |
| `serveur/test` | 40 tests, la plupart sur une vraie base : transitions interdites, double acceptation, commission unique, recharge notifiée deux fois, droits d'accès |
| `applis/*/test` | 22 tests des écrans, dont la reconnexion après une coupure silencieuse et le taxi garé dont le GPS se tait |
| `essais` | 4 parcours dans un vrai navigateur, applis et serveur ensemble : course, colis, coupures de réseau avec SOS et annulation, inscription d'un chauffeur jusqu'à sa validation |
| `essais/android.py` | Les APK optimisés, comme ceux des vrais téléphones, installés sur un Android 14 émulé. La course doit sonner quand le chauffeur quitte l'appli, écran éteint, en veille profonde et après une relance de l'appli |

GitHub les rejoue quand le code concerné change et fabrique les APK. **Non couvert :** les économiseurs de batterie propres à Tecno, Infinix, itel et Samsung, qui peuvent arrêter une application malgré les règles d'Android, WhatsApp, Twilio et pawaPay avec de vrais comptes, et la tenue sous une forte charge.

## 11. Dépôt

```text
serveur/          API NestJS, migrations SQL, tests
console/          interface de l'opérateur
applis/passager/  application Flutter
applis/chauffeur/ application Flutter
applis/commun/    code partagé des deux applications
essais/           parcours complets dans un navigateur
infra/            Docker Compose, sauvegarde, restauration, carte
docs/             ce document et le guide de mise en service
prototype/        maquette cliquable du départ
```

## 12. Questions ouvertes

- Ville du pilote : Pointe-Noire recommandée, à confirmer sur place.
- Prix affichable légalement : l'arrêté de 1994 mentionne 700 F, l'usage est de 1 000 F.
- Régime applicable à une plateforme : réponse écrite attendue des transports terrestres.
- Recharge : le code utilise pawaPay. Comparer ses frais avec des comptes marchands directs MTN et Airtel.
- Traductions en lingala et en kituba : à faire écrire par des personnes qui les parlent.
