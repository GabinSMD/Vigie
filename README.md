# Vigie

Vue d'ensemble de projets menés avec Claude, pensée mobile d'abord (390 px) : ce qui t'attend dans tes dépôts GitHub, rangé par projet Claude.
Vigie montre et renvoie au bon endroit (le fil Claude ou GitHub). Lancer un travail, répondre et fusionner se font là-bas.

## Démarrer

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # tests (composants, parcours, contrastes AA)
npm run build      # vérification des types + build dans dist/
```

## Écrans

- **Accueil** : ce qui t'attend (PR en échec ou en conflit, PR prêtes à fusionner, questions à trancher), avec un filtre par projet Claude ; les PR déjà suivies ; une carte par projet, avec ses dépôts. À droite : lecture de GitHub et accès, notifications, thème clair ou sombre.
- **Projet** et **réglage d'un projet** : ce qui l'attend, ses dépôts, son nom et son adresse dans Claude.
- **Dépôt** : ses PR et ses issues, groupées par colonne de son tableau GitHub Projects, ou par étiquette `état: …`.

Le menu, les couleurs et la police sont ceux des autres pages de la maison.

Vigie peut aussi prévenir sur le téléphone ou l'ordinateur quand une PR attend ([`docs/alertes.md`](docs/alertes.md)).

Sans configuration, l'app affiche des données fictives (`src/data/mock.ts`), dans la même forme que l'API : elles passent par le même code que les vraies.

## Données réelles

Avec `VITE_API_URL` (`/` en production : le Worker sert l'app et l'API sur le même nom d'hôte), l'app lit le Worker (`worker/`) : PR, CI et issues par une GitHub App en lecture seule, questions posées dans les issues et les PR. Chaque route vérifie l'identité Access. L'app n'écrit que le rangement des dépôts par projet Claude (`POST /api/rangement`) et les appareils à prévenir (`POST /api/alertes`), dans la base D1.

L'app n'envoie plus de réponse ni de consigne, et n'utilise plus l'instantané des sessions écrit par le pilote. La file d'ordres du Worker (`/api/ordres`, [`docs/api-ordres.md`](docs/api-ordres.md)) reste en place tant que le pilote la lit.

- Conception : [`docs/conception-donnees-reelles.md`](docs/conception-donnees-reelles.md)
- Format de l'instantané : [`docs/instantane-sessions.md`](docs/instantane-sessions.md)
- Mise en route (GitHub App, KV, Access, déploiement) : `npm run mise-en-route` depuis ton Mac, guide dans [`docs/mise-en-route.md`](docs/mise-en-route.md)
- Déploiement : automatique après chaque fusion sur `main` (job `deploy` de la CI, une fois les tests verts : migrations D1, puis `wrangler deploy`, puis vérification). Relancer : *Actions* → *CI* → **Run workflow** sur `main`. Revenir en arrière : `cd worker && npx wrangler rollback`. Une migration de base ne se défait pas. Détails : [`docs/mise-en-route.md`](docs/mise-en-route.md)
- Projets suivis : [`config/projets.json`](config/projets.json), complétés et rangés par projet Claude dans la base privée ([`docs/espaces.md`](docs/espaces.md)) · tests du Worker : `cd worker && npm test`

## Règles de conception tenues dans le code

- Un état s'affiche toujours avec une couleur, une icône et un mot (`StatusPill`, frise des événements).
- Une seule couleur d'accent ; un seul bouton plein par écran.
- Cibles tactiles d'au moins 44 px, bouton principal de 52 px.
- Contrastes AA vérifiés par un test sur les jetons (`src/styles/contrast.test.ts`).
- Feuilles modales : `role="dialog"`, Échap ferme, focus piégé puis rendu au déclencheur.
- Tutoiement partout ; jamais de clé ni de jeton affiché, même fictif.

## Sources

Maquettes validées : prototype, design system et planches publiés sur claude.ai (liens dans la PR d'origine).

Police : Hanken Grotesk, licence OFL (`src/styles/hanken-grotesk.LICENSE.txt`).
