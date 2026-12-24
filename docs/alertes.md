# Notifications

Vigie prévient sur le téléphone ou l'ordinateur quand une PR attend quelqu'un. Un appui ouvre l'écran de cette PR.

## Ce qui déclenche une alerte

Un passage a lieu toutes les dix minutes (`[triggers]` dans `worker/wrangler.toml`, `verifierAlertes` dans `worker/src/alertes.ts`). Il lit les mêmes PR que l'écran « À faire » et garde celles **à réparer** ou **prêtes à fusionner**. Les PR que le pilote suit, les brouillons et les questions à trancher n'alertent pas.

- Une PR n'alerte qu'après environ 20 minutes dans le même état : une session la répare ou la fusionne souvent avant.
- Une seule alerte par PR et par état. Relancer la CI ne la répète pas ; passer de « à réparer » à « prête » en donne une nouvelle.
- Plusieurs PR au même passage : une seule notification, qui ouvre « À faire ».
- Rien entre 22 h et 8 h, heure de Paris. Ce qui attend encore part au matin.
- Un dépôt illisible ou un envoi raté ne perd rien : le passage suivant reprend.

## Comment ça marche

Web Push, sans service tiers en plus et sans dépendance (`worker/src/webpush.ts`) : le Worker chiffre chaque message pour l'appareil (RFC 8291) et le confie au service du navigateur (Apple, Google, Mozilla ou Microsoft), qui ne peut pas le lire. Le service worker de l'app (`public/sw.js`) l'affiche. Il ne met rien en cache.

| Table D1 | Rôle |
| --- | --- |
| `alertes_etat` | La clé VAPID, créée à la première visite des réglages, et l'heure du dernier passage. La partie privée ne sort jamais du Worker. |
| `alertes_appareils` | Les navigateurs abonnés, 10 au plus. Un abonnement mort (404 ou 410) est supprimé. |
| `alertes_vues` | Les PR déjà vues, et quand leur alerte est partie. |

`GET /api/alertes` donne la clé publique et l'heure du dernier passage ; `POST /api/alertes` active ou désactive un appareil. Les deux sont réservés à l'adresse `ACCESS_ALLOWED_EMAIL`. Le Worker n'envoie qu'aux hôtes des quatre services de push connus.

## Activer

Dans l'app, « Réglages », puis « Notifications », sur chaque appareil. Un essai part aussitôt. Sur iPhone et iPad (iOS 16.4 ou plus), il faut d'abord ajouter Vigie à l'écran d'accueil et l'ouvrir depuis cette icône.

« En retard » dans les réglages signifie que le dernier passage date de plus de 45 minutes : regarde les *Cron Triggers* du Worker `vigie-api` dans Cloudflare.
