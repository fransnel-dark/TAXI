# Essayer Nazoya sur de vrais téléphones

Un serveur gratuit chez Render suffit. Tout y est fictif : aucun vrai taxi ne vient, aucun argent ne bouge, le code de connexion s'affiche à l'écran.

## Mettre le serveur en ligne, une seule fois

1. Ouvrir [ce lien](https://render.com/deploy?repo=https://github.com/fransnel-dark/taxi/tree/claude/friendly-cori-fwrry9) et se connecter à Render avec son compte GitHub.
2. Garder les réglages proposés (`render.yaml`) et valider. Render crée le serveur et sa base.
3. Quand le serveur est prêt, copier son adresse, du type `https://nazoya-essai.onrender.com`. Cette adresse est la page d'accueil de l'essai.

## Tester

| Qui | Où | Numéro |
| --- | --- | --- |
| Passager | bouton « Ouvrir l'appli passager », ou l'APK | au choix, par exemple 06 600 00 01 |
| Chauffeur | bouton « Ouvrir l'appli chauffeur », ou l'APK | 05 000 00 11 ou 05 000 00 12 |
| Bureau | bouton « Ouvrir la console » | 06 000 00 01 |

- **Seul, avec un téléphone :** commander depuis un lieu de Pointe-Noire. Trois chauffeurs virtuels sont en ligne et l'un d'eux accepte. Ils roulent dix fois plus vite que la réalité.
- **À plusieurs :** un chauffeur se connecte sur un deuxième téléphone et passe en ligne. Les chauffeurs virtuels lui laissent les courses. S'il est loin de Pointe-Noire, il est placé au Grand Marché.
- **iPhone :** dans Safari, avec les boutons de la page d'accueil. Un APK ne s'installe pas sur iPhone.
- **Android :** les APK sont sur la page d'accueil et dans la [version d'essai GitHub](https://github.com/fransnel-dark/taxi/releases/tag/essai). Au premier lancement, l'appli demande l'adresse du serveur. Dans un navigateur, un téléphone éteint ne sonne pas : pour essayer la sonnerie du chauffeur, il faut l'APK.

## Limites de l'essai gratuit

- Le serveur s'endort après 15 minutes sans visite. La première ouverture suivante prend environ une minute.
- Render bloque la base au bout de 30 jours, puis l'efface. Pour recommencer : supprimer la base et le serveur dans Render, puis reprendre le lien.
- Toute personne qui connaît l'adresse peut entrer partout, y compris au bureau. Ne pas y mettre de vraies informations.
- Une mise à jour du code ne se déploie pas seule : dans Render, « Manual Deploy ».

Pour un vrai service, avec de vrais clients : [mise-en-service.md](mise-en-service.md).

## Sans Internet, sur le Wi-Fi d'une réunion

Lancer `infra/demo.sh` sur un ordinateur (voir [mise-en-service.md](mise-en-service.md)). Sur les téléphones Android du même Wi-Fi, donner à l'APK l'adresse de l'ordinateur, par exemple `192.168.1.20:8080`. Les navigateurs des téléphones refusent la localisation et le micro sur ce type d'adresse.
