# Rangement des dépôts par projet Claude

Le travail se fait dans des projets Claude (un coordinateur, un fil par sujet), et un projet couvre plusieurs dépôts. Vigie regroupe donc les dépôts par projet Claude, et chaque PR peut ouvrir le fil qui l'a faite.

## Où c'est rangé

Ce dépôt est public. Les noms des projets Claude, leurs adresses et les dépôts privés suivis en plus vivent dans la base D1 `vigie`, jamais dans le code, dans une migration, dans une issue ou dans une PR.

| Table | Colonnes | Rôle |
| --- | --- | --- |
| `espaces` | `id`, `nom`, `url`, `rang` | Un projet Claude. `url` : `https://claude.ai/code/project/chan_…` (toute autre forme est ignorée). |
| `depots` | `id`, `owner`, `repo`, `nom`, `espace_id`, `rang` | Un dépôt suivi. |

- Un `id` déjà présent dans `config/projets.json` ne change que le nom affiché et l'espace : `owner` et `repo` restent ceux du fichier.
- Un nouvel `id` ajoute un dépôt suivi. La GitHub App « Vigie » doit y avoir accès (lecture seule), sinon la carte affiche « Illisible ».
- Un dépôt sans espace va dans « Pas encore rangés ». Sans aucune ligne, ou si la base ne répond pas, l'écran affiche les dépôts de `config/projets.json` sans regroupement.

## Modifier

Depuis l'app, écran « Réglages » : créer, renommer ou supprimer un projet, coller son adresse, ajouter, déplacer ou retirer un dépôt. L'app envoie une modification à la fois à `POST /api/rangement` (`RangementRequest` dans `src/data/api.ts`, `worker/src/rangement.ts`), avec les mêmes contrôles que `POST /api/ordres` : identité Access, garde contre les autres sites, et seule l'adresse `ACCESS_ALLOWED_EMAIL` (ou `ACCESS_SSO_EMAIL`).

- Un projet se supprime quand il n'a plus de dépôt.
- Un dépôt de `config/projets.json` se déplace mais ne se retire pas.
- Le compte GitHub doit figurer dans `GITHUB_INSTALLATIONS`.
- 20 dépôts au plus : `GET /api/projets` fait deux lectures par dépôt, et un Worker gratuit est limité à 50 sous-requêtes.

`npm run mise-en-route` compare les dépôts autorisés à `config/projets.json` seulement : à l'étape `installations`, il signale comme « à retirer » les dépôts ajoutés dans la base.

## Lien d'une PR vers son fil

Les sessions d'un projet écrivent l'adresse de leur fil dans la description de la PR, sauf sur un dépôt public. Le Worker la relit (`src/data/threadLink.ts`) si l'auteur est `OWNER`, `MEMBER` ou `COLLABORATOR`, et n'accepte que la forme exacte d'un fil claude.ai. Sans ce lien, le bouton ouvre le projet Claude du dépôt.
