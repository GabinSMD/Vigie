# Instantané des sessions

> L'app et les notifications n'utilisent plus l'instantané : rien n'y disait s'il était encore à jour. Il ne sert plus qu'à la file d'ordres du Worker.

Ce que le **pilote** écrit dans KV et que le Worker relit (`GET /api/sessions`). Un seul document JSON, remplacé en entier à chaque passage du pilote : toutes les heures, de 8 h à 21 h, heure de Paris (D6). L'instantané peut donc avoir jusqu'à une heure de retard en journée, et davantage la nuit : l'app affiche toujours son heure.

- Clé KV : `snapshot`, dans l'espace `VIGIE_SNAPSHOT`.
- Type TypeScript de référence : [`src/data/snapshot.ts`](../src/data/snapshot.ts) (`SessionSnapshot`).
- Dates en **ISO 8601 UTC** (`2026-11-24T14:02:00Z`). L'app les transforme en « il y a 12 min » et affiche « Données de 15 h 02 » (heure de Paris) pour l'âge de l'instantané.
- Pas de coût affiché en V1 (D7). Le champ `costUsd` est facultatif : le pilote le remplit quand `get_session` le donne, l'app l'ignore.
- Jamais de clé, de jeton, de mot de passe, d'adresse e-mail ni de numéro de téléphone dans l'instantané, y compris dans `summary` ou `events` (voir [Ce que le pilote garantit](#ce-que-le-pilote-garantit)).

## Forme

```json
{
  "version": 1,
  "generatedAt": "2026-11-24T14:02:00Z",
  "sessions": [
    {
      "id": "session_01ABC",
      "projectId": "ecole-saas",
      "role": "Développeur",
      "ref": "#450",
      "title": "Session de l'issue #450",
      "status": "attention",
      "statusLabel": "Attend ton avis",
      "line": "Le code est prêt, la branche reste à pousser.",
      "summary": "Le code est prêt en local. La session attend que la branche soit poussée.",
      "waitingFor": "Pousser la branche, ou dire à la session quoi faire.",
      "events": [
        { "kind": "attente", "title": "En attente de la branche", "at": "2026-11-24T13:50:00Z" }
      ],
      "linkedPr": "#466",
      "disconnected": { "lastSeen": "2026-11-24T13:44:00Z" },
      "costUsd": 0.6,
      "questions": [
        { "id": "q1", "title": "La limite de 8 joueurs s'applique-t-elle à la Coupe de France ?", "detail": "en brouillon", "prRef": "#204" }
      ],
      "deliverables": [{ "id": "d1", "title": "Maquette « Amirauté » livrée" }]
    }
  ],
  "pullRequests": [
    { "repo": "GabinSMD/souhaits", "number": 22, "handledBy": "pilote", "reason": "Mise à jour Dependabot mineure : le pilote la fusionne." }
  ]
}
```

## Champs

| Champ | Type | Obligatoire | Sens |
| --- | --- | --- | --- |
| `version` | `1` | oui | Version du format. Le Worker refuse (502) toute autre valeur. |
| `generatedAt` | ISO 8601 | oui | Moment où le pilote a écrit l'instantané. |
| `sessions[].id` | texte | oui | Identifiant stable de la session. |
| `sessions[].projectId` | texte | oui | Un `id` de `config/projets.json`. |
| `sessions[].role` | texte | oui | « Développeur », « Relecteur », « Chef de projet »… |
| `sessions[].ref` | `#123` | non | Issue liée. |
| `sessions[].title` | texte | oui | Titre court. |
| `sessions[].status` | `ok` \| `attention` \| `bloque` \| `neutre` | oui | Même énumération que `Status` dans `src/data/types.ts`. |
| `sessions[].statusLabel` | texte | oui | Le mot affiché à côté de la pastille (« Terminée », « En cours »…). |
| `sessions[].line` | texte | oui | Une ligne de résumé pour les listes. |
| `sessions[].summary` | texte | oui | Résumé de la session. |
| `sessions[].waitingFor` | texte | non | Ce qu'elle attend de toi ; **sa présence** met la session dans « À faire par toi ». |
| `sessions[].events[]` | `{kind, title, at}` | oui (peut être vide) | Du plus récent au plus ancien. `kind` : `fait`, `reussi`, `attente`, `perdu`, `envoye`. |
| `sessions[].linkedPr` | `#466` | non | PR liée dans le même projet. |
| `sessions[].disconnected` | `{lastSeen}` | non | Présent si la session ne répond plus ; elle apparaît alors comme blocage. |
| `sessions[].costUsd` | nombre | non | Coût en dollars, **non affiché** en V1. |
| `sessions[].questions[]` | `{id, title, detail, prRef, …}` | non | Questions posées par la session. Les quatre premiers champs sont obligatoires ; les autres sont facultatifs et viennent d'un bloc `decision` (voir [Questions et décisions](#questions-et-décisions)). |
| `sessions[].deliverables[]` | `{id, title}` | non | Livrables à valider. |
| `pullRequests[]` | `{repo, number, handledBy, reason}` | non | PR ouvertes dont Gabin n'a pas à s'occuper ; elles sortent de « À valider » (voir [PR prises en charge](#pr-prises-en-charge)). |

## PR prises en charge

Champ de premier niveau `pullRequests`, **facultatif**, écrit par le pilote (issue Vigie #93 ; remplissage : homelab-config#138). Il dit, pour une PR ouverte, que Gabin n'a rien à faire : le pilote s'en occupe, ou Gabin a déjà décidé d'attendre. `version` reste `1`.

| Champ | Type | Obligatoire | Sens |
| --- | --- | --- | --- |
| `repo` | texte `owner/nom` | oui | Dépôt GitHub, ex. `GabinSMD/souhaits`, tel que dans `config/projets.json` (`owner` et `repo`). Casse indifférente. |
| `number` | entier ≥ 1 | oui | Numéro de la PR, sans `#`. |
| `handledBy` | `pilote` \| `attente` | oui | `pilote` : il la fusionne ou la fait relire lui-même. `attente` : Gabin a décidé d'attendre. |
| `reason` | texte, 1 à 120 caractères | oui | Phrase courte déjà rédigée pour Gabin, affichée telle quelle sous le titre de la PR. |

Ce que fait l'app :

- une PR listée ne va plus dans « À valider » et n'est plus comptée dans le badge « À faire » ; elle apparaît sous la liste, dans une section repliée par défaut : « Le pilote s'en occupe (n) » ou « En attente par ta décision (n) », avec sa raison ;
- une entrée dont la PR n'est plus ouverte (ou dont le dépôt n'est pas dans `config/projets.json`) n'a aucun effet ;
- **sans le champ**, l'écran se comporte comme avant : toute PR hors brouillon à CI verte est dans « À valider ».

Ce que vérifie le Worker (`sanitizeSnapshotPullRequests`, `src/data/snapshot.ts`) : une entrée invalide est **ignorée**, sans rejeter l'instantané ; le journal compte les entrées ignorées, sans recopier leur contenu. Est invalide : une entrée qui n'est pas un objet, un `repo` hors de la forme `owner/nom`, un `number` qui n'est pas un entier positif, un `handledBy` inconnu, une `reason` vide, de plus de 120 caractères ou qui ressemble à un secret (`looksLikeSecret`), ou le doublon d'une entrée déjà vue (même dépôt et numéro : la première l'emporte). Un `pullRequests` qui n'est pas une liste est retiré. Comme les autres textes de l'instantané, `reason` passe ensuite par le filtre des données personnelles (section suivante) et est affichée comme texte, jamais comme HTML.

Le pilote applique les mêmes règles que pour les autres champs (liste blanche des clés, secrets, données personnelles, omission plutôt que `null`) : sans PR prise en charge, il omet le champ ou écrit une liste vide.

## Questions et décisions

Une session qui attend une décision de Gabin l'écrit dans sa Passation sous forme de **bloc `decision`** (règle d'émission : [`regle-emission-decision.md`](regle-emission-decision.md) ; format complet : [`specs/en-attente-de-reponse.md`](specs/en-attente-de-reponse.md) § 2). Le pilote lit ces blocs avec les règles du § 2.2 (analyseur de référence : `parseDecisionBlocks` dans [`src/data/decision.ts`](../src/data/decision.ts)) et les recopie dans `questions[]` (`toSnapshotQuestion`). Il ne crée jamais de question à partir d'un texte libre, n'ajoute ni option ni recommandation, et un bloc invalide n'est pas recopié : la session garde son `waitingFor` et son `summary` porte « Bloc de décision illisible : <raison> ».

Les champs ajoutés sont **tous facultatifs** : un pilote qui ne les remplit pas produit exactement l'instantané v1, et `version` reste `1`. **Une question sans `options` reste une question oui/non.**

| Champ de `questions[]` | Type | Obligatoire | Sens |
| --- | --- | --- | --- |
| `id` | texte | oui | Identifiant du bloc (`[a-z0-9-]{3,60}`, ex. `1039-critere-reprise`), stable et unique dans le projet. |
| `title` | texte | oui | La question (champ `question` du bloc, 140 car. max). |
| `detail` | texte | oui | Première ligne du contexte (ou un complément court, comme en v1). |
| `prRef` | `#123` ou vide | oui | Premier lien PR, sinon premier lien issue, sinon chaîne vide. |
| `kind` | `choix` \| `action` \| `validation` | non | Absent : `choix`. |
| `context` | 1 ou 2 textes | non | Pourquoi on demande, et ce qui attend la réponse (160 car. max par ligne). |
| `options[]` | `{id, label, detail?}`, 2 à 5 | non | **Absent : oui/non** (options implicites `oui` et `non`). |
| `recommended` | id d'option | non | Option recommandée par l'agent (ou `oui`/`non` sans options). |
| `reversible` | booléen | non | Peut-on revenir en arrière sans perte ? |
| `topic` | `securite` \| `argent` \| `donnees` \| `legal` \| `produit` \| `technique` | non | Domaine, pour le tri. |
| `freeText` | `non` \| `facultatif` \| `obligatoire` | non | Absent : `facultatif`. |
| `links[]` | `{kind: "pr" \| "issue", number}` | non | Liens vers le même dépôt. |
| `blocking` | booléen | non | La session est arrêtée en attendant la réponse. |
| `askedAt` | ISO 8601 | non | Première fois que le pilote a vu la question. |

Exemple d'une question complète :

```json
{
  "id": "1039-critere-reprise",
  "title": "Quel critère pour reprendre les mises en production sur staging ?",
  "detail": "Les tests de bout en bout échouent environ 1 fois sur 10 sur staging depuis le 20/11.",
  "prRef": "#1039",
  "kind": "choix",
  "context": [
    "Les tests de bout en bout échouent environ 1 fois sur 10 sur staging depuis le 20/11.",
    "La PR #1039 reste en brouillon tant que le critère n'est pas fixé."
  ],
  "options": [
    { "id": "trois-verts", "label": "3 passages verts d'affilée", "detail": "Simple, déjà outillé, prêt aujourd'hui" },
    { "id": "taux", "label": "Moins de 2 % d'échecs sur 50 passages", "detail": "Plus sûr, environ une journée de plus" },
    { "id": "manuel", "label": "Tu décides à chaque fois", "detail": "Aucun automatisme" }
  ],
  "recommended": "trois-verts",
  "reversible": true,
  "topic": "technique",
  "freeText": "facultatif",
  "links": [{ "kind": "pr", "number": 1039 }, { "kind": "issue", "number": 1020 }],
  "blocking": true,
  "askedAt": "2026-11-26T09:12:00Z"
}
```

Aucun secret ni lien `claude.ai/code/session_…` : un bloc qui en contient (ou qui y ressemble : préfixes `ghp_`, `sk-`, `AKIA`…, longue chaîne de lettres et de chiffres, `password=`, identifiants dans une adresse ; liste complète dans la spécification § 7) est refusé en entier et n'est jamais recopié. L'app actuelle n'affiche encore que `title`, `detail` et `prRef` ; les autres champs seront lus par le lot 3 (écran).

## Ce que le pilote garantit

Côté pilote, l'écriture est faite par `pilote-cloud/instantane.sh` et l'étape « 0 septies » de `pilote-cloud/consignes.md`, sur `main` de `GabinSMD/homelab-config` (issue #117, PR #119, revue de suivi dans la PR #123). Les règles ci-dessous sont celles de ces deux fichiers.

- **Quand** : l'instantané est écrit à chaque passage, même quand il n'y a rien à signaler (D6), après le traitement des sessions et juste avant la notification du passage.
- **Liste blanche des clés** : le script vérifie la forme et refuse toute clé hors du format v1 décrit sur cette page, à tous les niveaux (document, `sessions[]`, `events[]`, `disconnected`, `questions[]` et leurs `options[]` et `links[]`, `deliverables[]`), avec le message « format : cle inconnue dans <chemin> », où le chemin n'a pas de point en tête (`sessions[2].questions[0]`, ou « le document » pour une clé de premier niveau). Il vérifie aussi les champs obligatoires et le type des champs facultatifs, ceux de `questions[]` compris (tableau ci-dessus).
- **Omission plutôt que `null`** : un champ facultatif inconnu (`ref`, `linkedPr`, `waitingFor`, `disconnected`, `costUsd`) est **omis**, jamais écrit à `null`. Le script refuse `null` comme toute valeur du mauvais type (« format : sessions[i].ref invalide »). Toutes les erreurs de la vérification de forme (liste blanche, champs obligatoires, types) portent ce préfixe « format : », et seule la première est renvoyée ; « JSON invalide » ou « fichier illisible », détectés avant, ne l'ont pas.
- **Secrets** : le même filtre que `looksLikeSecret` (`src/data/secrets.ts`, liste dans [`specs/en-attente-de-reponse.md`](specs/en-attente-de-reponse.md) § 7), appliqué à chaque texte (valeurs et clés) après normalisation NFKC, plus les liens `claude.ai/code/session_…`. En cas de refus (« ressemble a un secret : <chemin> »), l'erreur donne le **chemin du champ**, jamais sa valeur ; ce chemin-là commence par un point (`.sessions[2].summary`), à la différence de celui d'une clé inconnue. Seul `sessions[].id` échappe à ce filtre et à celui des données personnelles : il est déjà borné par `^session_[A-Za-z0-9]{1,64}$` (un identifiant ressemble à une longue chaîne aléatoire).
- **Données personnelles** (décision de Gabin du 27/11/2026, revue de sécurité de homelab-config#119, point 5) : ni adresse e-mail, ni numéro de téléphone, ni nom d'élève, de patient ou d'adhérent. Le pilote les **remplace** par « [retiré] » en écrivant le texte ; le script, lui, **refuse** tout l'instantané s'il reste une adresse e-mail (`git@github.com` compris, sans exception) ou un numéro de téléphone (français à dix chiffres, groupés par deux avec une espace, un point, un tiret ou sans séparateur : `06 12 34 56 78`, `06.12.34.56.78`, `0612345678` ; `+33` ou `0033` ; ou international `+` suivi de 8 à 15 chiffres, mêmes séparateurs ; chiffres isolés, sans lettre ni chiffre autour), avec le message « ressemble a une donnee personnelle : <chemin> » (chemin avec un point en tête, comme pour un secret). Écart avec le Worker sur les numéros internationaux en `+` : le script refuse dès 8 chiffres (`+` suivi de 8 à 15 chiffres, un seul séparateur à la fois parmi espace, point ou tiret) ; le Worker ne retire qu'à partir de 9 chiffres (E.164), mais reconnaît aussi les parenthèses, les barres obliques et plusieurs séparateurs (`+1 (555) 123-4567`, que le script laisse passer), et ignore les montants et grands nombres (`+15 000 000`) que le script refuse. Les noms ne sont pas détectés par le script. Ce filtre ne fait pas partie de `looksLikeSecret` ; le Worker l'applique aussi en seconde ligne (section suivante).
- **Instantané refusé** : rien n'est écrit, la clé `snapshot` garde l'instantané précédent, et le pilote signale l'échec dans sa notification (« instantané Vigie en échec : <erreur> »), même au passage RAS. Il ne réessaie pas et ne corrige pas à la main. Seule exception : « jeton absent » (jeton Cloudflare pas encore posé sur penny), où l'étape est sautée sans notification.
- **`costUsd`** : recopié depuis `external_metadata.usage.cost_usd` de `get_session` (champ observé le 27/11/2026, voir [`conception-donnees-reelles.md`](conception-donnees-reelles.md) § 6), omis s'il manque. Non affiché en V1 (D7).
- **`events`** : toujours vide (`[]`) pour l'instant.
- **Pas encore de `questions[]` ni de `deliverables[]`** : la lecture des blocs `decision` par le pilote est une étape à venir de homelab-config. D'ici là, les décisions viennent seulement des issues et des PR (lues par le Worker) ; le Worker sait déjà lire les `questions[]` et `deliverables[]` d'un instantané qui en contient.

## Données personnelles : ce que le Worker retire

Pas d'adresse e-mail ni de numéro de téléphone dans l'instantané (décision de Gabin du 27/11/2026, revue de sécurité de homelab-config#119, point 5). Le pilote les remplace par « [retiré] » avant d'écrire ; le Worker applique le même filtre **en seconde ligne**, avec `redactPersonalData` (`src/data/personalData.ts`) :

- `GET /api/sessions` : toutes les chaînes de l'instantané (`title`, `line`, `summary`, `events[].title`, `questions[]`, `pullRequests[].reason`…), jamais les clés ;
- `GET /api/decisions` : toutes les chaînes des décisions, qu'elles viennent de l'instantané ou des blocs `decision` des issues et des PR (qui, eux, ne passent jamais par le pilote).

Ce qui est retiré. La recherche se fait sur un texte préparé caractère par caractère : normalisation Unicode NFKC, tirets Unicode (`‐`, `–`, `−`…) ramenés à `-`, toute espace ramenée à une espace simple, caractères invisibles (espace de largeur nulle, trait d'union conditionnel) retirés. Seules les plages trouvées sont remplacées : le reste du texte garde sa forme d'origine.

- adresses e-mail, accents et noms de domaine internationalisés compris (`hélène.dupont@example.fr`, `jose@café.fr`). L'adresse SSH d'un dépôt (`git@github.com:owner/repo`) passe ; `react@18.3.1` et `user@localhost` ne sont pas des adresses ;
- numéros français à dix chiffres : séparés par une ou deux espaces, ou par le même signe partout (`.`, `,`, `/`, `-` ou rien) : `06 12 34 56 78`, `06.12.34.56.78`, `06/12/34/56/78`, `0612345678`. Une lettre peut précéder (`Tel0612345678`, `Marie-06 12…`) ;
- `0033` ou `00 33` suivi d'un numéro français, avec `(0)` facultatif ;
- numéros internationaux en `+` (dont `+33`, `+(33)`, `+ 33`) : 9 à 15 chiffres, séparés par des espaces, points, tirets, barres ou parenthèses.

Ce qui passe (tests dédiés) : dates (`02-12-2026`, `02/12/2026`, ISO 8601), numéros d'issue et de PR (`#66`), identifiants de session et d'ordre, SHA de commit, numéros de lancement, versions (`v1.0612345678`), adresses IP, montants et pourcentages (`+12 345 678 €`, `+33 6 12 34 56 78€`, `+15 %`) et grands nombres en groupes de milliers (`+15 000 000 tokens`). Écart assumé : un numéro écrit en groupes de trois (`+33 612 345 678`) passe.

Le Worker **remplace** au lieu de refuser : une session ou une décision reste lisible, seule la donnée est masquée. Le journal du Worker compte les champs modifiés, sans jamais recopier la valeur. C'est un garde-fou, pas une garantie : une adresse écrite en toutes lettres passe.

## Réponse de `GET /api/sessions`

```json
{ "snapshotAt": "2026-11-24T14:02:00Z", "snapshot": { "...": "le document ci-dessus" } }
```

Tant que le pilote n'a rien écrit : `{ "snapshotAt": null, "snapshot": null }` ; réservé à l'adresse `ACCESS_ALLOWED_EMAIL` (ou `ACCESS_SSO_EMAIL`).
