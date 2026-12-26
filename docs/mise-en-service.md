# Mise en service

De la démonstration sur un ordinateur jusqu'aux premiers vrais clients. Les étapes 2 à 5 demandent des comptes au nom de l'équipe : lancez-les tôt, les validations prennent des jours.

## 1. Voir le système sur un ordinateur

### Le plus simple, avec Docker seul

1. Installez [Docker Desktop](https://docs.docker.com/get-docker/). Sous Windows, tapez les commandes dans Git Bash ou WSL.
2. Récupérez le projet : `git clone https://github.com/fransnel-dark/taxi.git && cd taxi`
   Tant que le code n'est pas fusionné dans `main`, qui ne contient alors qu'un README, prenez la branche de travail : `git clone -b claude/friendly-cori-fwrry9 https://github.com/fransnel-dark/taxi.git && cd taxi`
3. Sur GitHub, onglet **Actions**, ouvrez la dernière exécution verte de « Vérifier et construire », téléchargez **web** en bas de page et décompressez-le dans `web/`, pour obtenir `web/passager/` et `web/chauffeur/`.
4. Lancez `infra/demo.sh`. Il construit tout, crée des comptes d'exemple et affiche les trois adresses.

`infra/demo.sh robots` ajoute trois chauffeurs virtuels, `infra/demo.sh stop` arrête, `infra/demo.sh effacer` efface les données d'essai.

### Pour développer

Il faut [Docker](https://docs.docker.com/get-docker/), [Node 22](https://nodejs.org) et [Flutter 3.50](https://docs.flutter.dev/get-started/install).

```bash
docker run -d --name nazoya-base -p 5432:5432 -e POSTGRES_USER=nazoya -e POSTGRES_PASSWORD=nazoya -e POSTGRES_DB=nazoya postgis/postgis:16-3.4

(cd console && npm ci && npm run build)
for a in passager chauffeur; do (cd applis/$a && flutter build web --release --no-web-resources-cdn --base-href /$a/ -o ../../web/$a); done

cd serveur && npm ci && npm run build
node --env-file=.env.demo dist/src/migrer.js
node --env-file=.env.demo dist/src/demo.js          # comptes et courses d'exemple
node --env-file=.env.demo dist/src/main.js          # laisser tourner
node --env-file=.env.demo dist/src/robots.js 3      # facultatif, dans un autre terminal : 3 chauffeurs virtuels
```

| Écran | Adresse | Compte de démonstration |
| --- | --- | --- |
| Passager | http://localhost:3000/passager/ | n'importe quel numéro, par exemple 06 600 00 01 |
| Chauffeur | http://localhost:3000/chauffeur/ | 05 000 00 11 à 05 000 00 15 |
| Console | http://localhost:3000/console/ | 06 000 00 01 (responsable), 06 000 00 02 (opérateur) |

En démonstration, le code de connexion s'affiche à l'écran, aucun message ne part et aucun argent ne bouge.

Le navigateur n'autorise la position que sur `localhost` ou en `https`. Pour montrer l'appli sur un téléphone, installez d'abord le serveur (étape 2) avec `MODE=demo`.

## 2. Installer le serveur

Il faut un serveur Linux (2 processeurs et 4 Go de mémoire pour commencer, à surveiller ensuite), un nom de domaine et Docker.

1. Chez le vendeur du domaine, créez un enregistrement `A` qui pointe vers l'adresse IP du serveur.
2. Ouvrez les ports 80 et 443. Fermez tout le reste sauf SSH.
3. Sur le serveur :

```bash
git clone https://github.com/fransnel-dark/taxi.git && cd taxi/infra
cp .env.exemple .env && chmod 600 .env && nano .env     # DOMAINE, MOT_DE_PASSE_BASE, SECRET
docker compose up -d                                    # le certificat https se crée tout seul
docker compose exec serveur node dist/src/creer-admin.js "06 400 00 00" "Votre nom"
```

L'image `ghcr.io/fransnel-dark/taxi:latest` est fabriquée par GitHub à chaque changement de la branche `main`. Avant la première fusion dans `main`, elle n'existe pas : utilisez `docker compose up -d --build`, qui la construit sur place (sans les versions web des applis).

Pour montrer la démonstration en ligne, gardez `MODE=demo` et remplissez les comptes d'exemple avec `docker compose exec serveur node dist/src/demo.js`. **N'utilisez jamais une base de démonstration pour de vrais clients :** tout le monde y voit les codes de connexion. Repartez d'une base vide avec `docker compose down -v`, qui efface toutes les données.

| Action | Commande, dans `infra/` |
| --- | --- |
| Mettre à jour | `git pull && docker compose pull && docker compose up -d` |
| Voir ce qui se passe | `docker compose logs -f serveur` |
| Sauvegarder maintenant | `docker compose exec sauvegarde bash /sauvegarder.sh` |
| Restaurer | `./restaurer.sh 2027-01-31_0200` |

Une sauvegarde se fait chaque nuit à 2 h UTC dans `infra/sauvegardes`, gardée 14 jours. Elle contient des données personnelles et n'est pas chiffrée. Copiez-la chaque jour hors du serveur, chiffrée : si la machine brûle, les sauvegardes qui sont dessus brûlent aussi. Refaites une restauration d'essai avant le pilote.

## 3. WhatsApp, pour les codes et les messages

Sans WhatsApp ni SMS, personne ne peut se connecter : le serveur refuse de démarrer en production.

1. Créez un compte [Meta Business](https://business.facebook.com), puis une application WhatsApp sur [developers.facebook.com](https://developers.facebook.com).
2. Ajoutez un numéro qui n'est utilisé sur aucun WhatsApp ordinaire.
3. Créez un jeton permanent (utilisateur système, droit `whatsapp_business_messaging`).
4. Dans WhatsApp Manager, faites approuver ces cinq modèles en **français (`fr`)**. Les noms et l'ordre des variables doivent être exactement ceux-ci.

| Nom | Catégorie | Texte |
| --- | --- | --- |
| `code_connexion` | Authentification, bouton « Copier le code » | Texte imposé par Meta. La variable est le code. |
| `taxi_en_route` | Utilitaire | Nazoya : {{1}} arrive, voiture {{2}}, téléphone {{3}}. Code à donner au chauffeur : {{4}}. Suivre la course : {{5}} Bon trajet. |
| `taxi_sur_place` | Utilitaire | Nazoya : votre taxi est là ({{1}}), {{2}}. Code à donner au chauffeur : {{3}}. Bon trajet. |
| `course_payee` | Utilitaire | Nazoya : course n° {{1}} vers {{2}} terminée, {{3}} payés. Merci. |
| `colis_en_route` | Utilitaire | Nazoya : {{1}}, un colis arrive pour vous. Donnez le code {{2}} au chauffeur seulement quand vous avez le colis en main. Suivre : {{3}} Merci. |

5. Remplissez `WHATSAPP_JETON` et `WHATSAPP_NUMERO_ID` dans `infra/.env`.

SMS de secours : un compte Twilio, avec `TWILIO_SID`, `TWILIO_JETON` et `TWILIO_EXPEDITEUR`. Vérifiez auprès de Twilio que l'expéditeur choisi passe chez MTN et Airtel Congo avant de compter dessus. Les SMS ne partent que si WhatsApp échoue.

## 4. Recharges MTN MoMo et Airtel Money

Le serveur est écrit pour [pawaPay](https://docs.pawapay.io), qui réunit les deux opérateurs.

1. Ouvrez un compte et testez avec leur bac à sable (`PAWAPAY_URL=https://api.sandbox.pawapay.io`).
2. Dans leur tableau de bord, mettez `https://VOTRE_DOMAINE/api/paiements/pawapay` comme adresse de retour des dépôts.
3. Une fois le contrat signé, mettez le jeton réel et `PAWAPAY_URL=https://api.pawapay.io`.
4. Faites une vraie recharge de 500 F avec chaque opérateur et comparez avec la console.

Sans pawaPay, tout marche quand même : le chauffeur dépose l'argent au bureau, et l'opérateur l'écrit dans son dossier (« Dépôt au bureau »).

## 5. Applications Android

GitHub fabrique les deux APK à chaque envoi de code (onglet **Actions**, « Vérifier et construire », en bas de page).

1. Dans le dépôt, **Settings → Secrets and variables → Actions → Variables**, créez `URL_SERVEUR` = `https://VOTRE_DOMAINE`. Sans elle, l'appli demande l'adresse du serveur au premier lancement : bien pour un essai, pas pour le public.
2. Créez **une seule fois** la clé de signature, et gardez-en deux copies hors de l'ordinateur. Si elle est perdue, l'application ne pourra plus être mise à jour chez ceux qui l'ont installée à la main.

```bash
keytool -genkey -v -keystore cle.jks -keyalg RSA -keysize 4096 -validity 10000 -alias nazoya
```

3. Dans les **Secrets** du même écran, créez `ANDROID_CLE_BASE64` (résultat de `base64 -w0 cle.jks`) et `ANDROID_CLE_PROPERTIES` :

```properties
storeFile=cle.jks
storePassword=…
keyAlias=nazoya
keyPassword=…
```

4. Pour le Play Store, il faut un compte Google Play Console et des fichiers `.aab` : `flutter build appbundle --release --dart-define=URL_SERVEUR=https://VOTRE_DOMAINE`. Google demande une fiche de confidentialité, et une vidéo qui justifie la position en arrière-plan pour l'application chauffeur.

### Essai obligatoire sur de vrais téléphones

Un essai automatique vérifie sur un Android émulé que la course sonne écran éteint et en veille profonde. Il ne dit rien des économiseurs de batterie que les marques ajoutent, et qui arrêtent souvent les applications. Avant le pilote, sur un Tecno, un Infinix, un itel et un Samsung d'entrée de gamme :

- [ ] Chauffeur en ligne, écran éteint 30 minutes dans la poche : la course sonne.
- [ ] Même essai pendant que YouTube ou WhatsApp est ouvert.
- [ ] Même essai avec l'économie d'énergie activée. Si la course ne sonne pas : Paramètres, Batterie, Nazoya Chauffeur, « Aucune restriction ». L'ajouter à la formation des chauffeurs.
- [ ] Position qui avance pendant une course entière, écran éteint.
- [ ] Coupure des données mobiles en pleine course, puis retour.
- [ ] Batterie consommée et données utilisées sur une journée de travail.

## 6. Carte et itinéraires (facultatif)

Sans carte, les applis montrent les repères sur un fond uni, et les distances sont estimées à vol d'oiseau avec une correction. Pour avoir les rues :

1. Dans l'onglet Actions, lancez « Préparer la carte » (le bouton apparaît une fois le code dans `main`), puis téléchargez `carte-congo`. Vous pouvez aussi lancer `./carte.sh` sur une machine de 4 Go de mémoire.
2. Décompressez les fichiers dans `infra/carte/`.
3. Dans `infra/.env`, activez les lignes `CARTE_URL` et `OSRM_URL`.
4. `docker compose --profile carte up -d`
5. Chronométrez une vingtaine de vrais trajets, puis ajustez « Vitesse moyenne d'un taxi en ville » dans la console, **Réglages**. Cette valeur sert aussi sans la carte.

## 7. Passer en production

- [ ] Autorisation écrite des transports terrestres reçue.
- [ ] Base neuve, `MODE=production`, premier responsable créé.
- [ ] `TELEPHONE_ASSISTANCE` décroché pendant les heures d'ouverture.
- [ ] Prix de chaque zone vérifiés avec des chauffeurs (console, **Prix**).
- [ ] Repères vérifiés sur le terrain (console, **Repères**). Ceux d'origine viennent d'OpenStreetMap.
- [ ] Bon numéro à appeler en cas de SOS, connu des opérateurs.
- [ ] Commission et bonus décidés (console, **Réglages**).
- [ ] Sauvegarde restaurée une fois pour de vrai, copie hors du serveur en place.
- [ ] Une vraie course complète, payée, avec deux téléphones et l'opérateur au bureau.
