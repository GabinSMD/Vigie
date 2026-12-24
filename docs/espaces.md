# Rangement des dépôts par projet Claude

Le travail se fait dans des projets Claude (un coordinateur, un fil par sujet), et un projet couvre plusieurs dépôts. L'écran « Projets » regroupe donc les dépôts par projet Claude, et chaque PR peut ouvrir le fil qui l'a faite.

## Où c'est rangé

Ce dépôt est public. Les noms des projets Claude, leurs adresses et les dépôts privés suivis en plus vivent dans la base D1 `vigie`, jamais dans le code, dans une migration, dans une issue ou dans une PR.

| Table | Colonnes | Rôle |
| --- | --- | --- |
| `espaces` | `id`, `nom`, `url`, `rang` | Un projet Claude. `url` : `https://claude.ai/code/project/chan_…` (toute autre forme est ignorée). |
| `depots` | `id`, `owner`, `repo`, `nom`, `espace_id`, `rang` | Un dépôt suivi. |

- Un `id` déjà présent dans `config/projets.json` ne change que le nom affiché et l'espace : `owner` et `repo` restent ceux du fichier.
- Un nouvel `id` ajoute un dépôt suivi. La GitHub App « Vigie » doit y avoir accès (lecture seule), sinon la carte affiche « Illisible ».
- Un dépôt sans espace va dans « Autres dépôts ». Sans aucune ligne, ou si la base ne répond pas, l'écran affiche les dépôts de `config/projets.json` sans regroupement.

## Remplir

```sh
cd worker
npx wrangler d1 execute vigie --remote --command "INSERT INTO espaces (id, nom, url, rang) VALUES ('exemple', 'Exemple', 'https://claude.ai/code/project/chan_XXXX', 1)"
npx wrangler d1 execute vigie --remote --command "INSERT INTO depots (id, owner, repo, nom, espace_id) VALUES ('mon-depot', 'mon-compte', 'mon-depot', 'Mon dépôt', 'exemple')"
```

`npm run mise-en-route` compare les dépôts autorisés à `config/projets.json` seulement : à l'étape `installations`, il signale comme « à retirer » les dépôts ajoutés dans la base.

## Lien d'une PR vers son fil

Les sessions d'un projet écrivent l'adresse de leur fil dans la description de la PR, sauf sur un dépôt public. Le Worker la relit (`src/data/threadLink.ts`) si l'auteur est `OWNER`, `MEMBER` ou `COLLABORATOR`, et n'accepte que la forme exacte d'un fil claude.ai. Sans ce lien, le bouton ouvre le projet Claude du dépôt.
