# API des ordres (`/api/ordres`)

> L'app n'envoie plus d'ordre depuis sa refonte autour des projets Claude. La file reste en place côté Worker pour le pilote.

Statut : **livrée avec le lot 4 de #22** (issue #36) ; type `consigne` ajouté par #94 (décision D16 de la [note de conception](./conception-donnees-reelles.md#9-ce-que-la-consigne-peut-et-ne-peut-pas-faire-d16)). Référence : [`specs/en-attente-de-reponse.md`](./specs/en-attente-de-reponse.md) § 4.
Ce document décrit ce que le Worker expose. L'exécution par le pilote (§ 4.4 : `send_message`, gabarit fixe, repli sur l'issue) se code dans le dépôt du pilote, pas dans Vigie.

## 1. Vue d'ensemble

```
App (toi, connexion Access)          Worker Vigie (D1 : ordres + journal)           Pilote (jeton de service Access + PILOT_TOKEN)
  POST /api/ordres  ───────────────►  contrôles § 4.2, ordre « en_attente »
                                      GET /api/ordres?status=en_attente  ◄───────────  à chaque passage (D6)
                                      PATCH /api/ordres/:id {pris}       ◄───────────  avant de transmettre
                                      PATCH /api/ordres/:id {fait|refuse}◄───────────  après
  GET /api/decisions  ◄─────────────  chaque décision porte son dernier ordre (`answer`)
  GET /api/consignes  ◄─────────────  consignes d'une session et leur état (fiche de la session)
```

- Liste fermée de types : `repondre` (réponse à une décision) et `consigne` (texte libre pour une session, § 7). Tout autre type est refusé (422) par le Worker et doit être ignoré par le pilote.
- Cycle de vie : `en_attente` → `pris` → `fait` | `refuse`. Un ordre `en_attente` non pris avant `expiresAt` devient `expire` (3 h, D10 : voir § 5). Un nouvel envoi de l'app remplace l'ordre encore `en_attente` (l'ancien passe à `refuse`, « Remplacée par une nouvelle réponse. ») ; après `pris`, l'app reçoit 409 « Déjà transmise ».
- **Ordre abandonné** : un ordre `pris` sans `fait` ni `refuse` **2 h** après `takenAt` (le pilote s'est arrêté en route) est rendu `refuse`, avec la raison « Le pilote l'a prise sans la terminer : il peut encore la transmettre. Vérifie la session avant de répondre à nouveau. ». La carte propose alors « Répondre à nouveau » ; ce nouvel envoi écrit `refuse` sur l'ancien ordre, avec la raison « Le pilote l'a prise sans la terminer, puis une nouvelle réponse l'a remplacée. » (journal : `vigie`, `refuse`), et part normalement. Tant qu'aucune nouvelle réponse n'est arrivée, le pilote peut encore terminer l'ordre (`fait` ou `refuse`) ; après, son `PATCH` reçoit 409.
- Chaque création, prise, fin ou refus est recopié dans la table `journal` (qui, quoi, quand, option ou session, résultat). **Jamais le texte** de la réponse ou de la consigne, et un texte refusé (secret, trop long…) n'est ni stocké ni journalisé.

## 2. Authentification

| Route | Qui | Exigé |
| --- | --- | --- |
| `POST /api/ordres`, `GET /api/consignes` | toi, depuis l'app | JWT Access valide d'une **personne** dont l'`email` est exactement `ACCESS_ALLOWED_EMAIL` ou, si elle est posée, `ACCESS_SSO_EMAIL` (secrets Wrangler ; casse et espaces autour ignorés), sinon 403. Un jeton de service reçoit 403 : le pilote ne crée jamais d'ordre. |
| `GET /api/ordres`, `PATCH /api/ordres/:id` | le pilote | JWT Access valide du **jeton de service** dont le `common_name` est exactement `ACCESS_PILOT_CLIENT_ID` (une connexion personnelle ou un autre jeton : 403), **et** `Authorization: Bearer <PILOT_TOKEN>`. |

`POST` et `PATCH` sont aussi protégés contre les requêtes intersites (CSRF), avant toute lecture du corps : `Content-Type: application/json` obligatoire (sinon **415** ; un formulaire HTML ne peut pas l'envoyer sans requête préalable CORS, à laquelle le Worker ne répond pas), et **403** si `Sec-Fetch-Site` est présent et différent de `same-origin`, ou si `Origin` est présent et différent de l'origine de la requête. Le pilote envoie `Content-Type: application/json` sur ses `PATCH` ; un client hors navigateur n'envoie ni `Origin` ni `Sec-Fetch-Site`.

Le Worker vérifie lui-même l'en-tête `Cf-Access-Jwt-Assertion` qu'Access ajoute à chaque requête : signature RS256 avec les clés publiques de l'équipe (`https://<équipe>.cloudflareaccess.com/cdn-cgi/access/certs`, gardées une heure, relues si la clé a tourné, au plus une fois par minute), émetteur, audience (`ACCESS_AUD`, ou `ACCESS_AUD_BACKUP` pour l'adresse de secours), `exp`/`nbf` (60 s de tolérance). Sans en-tête valide : **401**. Tant que `ACCESS_TEAM_DOMAIN` et `ACCESS_AUD` sont factices, toutes ces routes répondent 401 ; sans `ACCESS_ALLOWED_EMAIL` (resp. `ACCESS_PILOT_CLIENT_ID`), ou tant qu'elle vaut encore sa valeur factice `a-remplacer…`, `POST` (resp. les routes du pilote) répondent 401 `access_not_configured`. Une autre adresse que `ACCESS_ALLOWED_EMAIL` ou `ACCESS_SSO_EMAIL` reçoit 403 « Cette adresse n'est pas autorisée à répondre… ».

`PILOT_TOKEN` est un secret Wrangler (32 octets aléatoires), comparé en temps constant ; absent côté Worker, toutes les routes du pilote répondent 401.

### Ce que le pilote pose dans les secrets de son environnement

| Nom (suggestion) | Valeur | Sert à |
| --- | --- | --- |
| `CF_ACCESS_CLIENT_ID` | *Client ID* du jeton de service « Vigie pilote » | en-tête `CF-Access-Client-Id` |
| `CF_ACCESS_CLIENT_SECRET` | *Client Secret* de ce jeton | en-tête `CF-Access-Client-Secret` |
| `VIGIE_PILOT_TOKEN` | la valeur de `PILOT_TOKEN` | en-tête `Authorization: Bearer …` |
| `VIGIE_URL` | `https://vigie.<ton-domaine>` | adresse de base |

La mise en route (`npm run mise-en-route -- --from ordres`) crée le jeton de service et `PILOT_TOKEN`, et les affiche une seule fois à la fin. Rien de tout cela ne va dans un dépôt. Le jeton de service expire au bout d'un an : à renouveler dans Zero Trust (*Access* → *Service Auth*).

Exemple d'appel (à adapter dans le script du pilote, valeurs lues depuis ses secrets) :

```sh
curl -sS "$VIGIE_URL/api/ordres?status=en_attente" \
  -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
  -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
  -H "Authorization: Bearer $VIGIE_PILOT_TOKEN"

# Pour un PATCH, ajouter : -X PATCH -H "Content-Type: application/json" -d '{"status":"pris"}'
```

## 3. Routes

Toutes les réponses sont en JSON (`Cache-Control: no-store`). Une erreur a la forme `{ "error": "<code stable>", "message": "<texte à afficher, en tutoiement>" }` (`message` peut manquer).

### `POST /api/ordres` (app)

Pour une consigne, voir § 7. Pour une réponse, corps (`RepondreRequest`, `src/data/api.ts`) :

```json
{ "type": "repondre", "projectId": "ffd-connect", "decisionId": "1039-critere-reprise", "optionId": "trois-verts", "text": "D'accord, mais on repasse au taux si ça rechute." }
```

Contrôles, dans l'ordre du § 4.2 :

1. identité Access d'une personne : sinon 401 (403 pour un jeton de service ou une autre adresse que `ACCESS_ALLOWED_EMAIL` et `ACCESS_SSO_EMAIL`), puis garde CSRF (415, 403) ;
2. corps lisible (400), `type` dans la liste fermée (422 `type_inconnu`), décision connue du Worker pour ce projet (relue comme `GET /api/decisions`, 404 `decision_inconnue`), `optionId` parmi ses options (422 `option_inconnue`), texte présent si `freeText: obligatoire` (422 `texte_manquant`), absent si `non` (422 `texte_interdit`) ;
3. texte de 2000 caractères au plus (422 `texte_trop_long`), filtre `looksLikeSecret` (422 `secret`, avec le message de l'écran) ;
4. une seule réponse active : remplace l'ordre `en_attente`, 409 `deja_transmise` après `pris` (sauf ordre abandonné depuis 2 h, § 1 : il est refusé et la nouvelle réponse part), 409 `deja_repondue` après `fait` (sauf `kind: action`, où « Pas encore » ne clôt pas la décision). Le corps du 409 porte la réponse qui bloque (`answer`, au format `DecisionAnswer`) : l'app l'affiche « Envoyée » (non modifiable) ou « Répondu », et non « Refusée », car elle n'est pas perdue ;
5. écriture de l'ordre et du journal dans une seule transaction D1.

`id`, `by`, `createdAt`, `expiresAt`, `target`, `question` et `optionLabel` sont fixés par le Worker ; ce que la requête envoie d'autre est ignoré. `by` vaut toujours l'étiquette `gabin` : seules `ACCESS_ALLOWED_EMAIL` et `ACCESS_SSO_EMAIL` peuvent répondre, et l'adresse n'est gardée que dans le journal (`who`), pas dans l'ordre que lit le pilote. Réponse **201** : `{ "ordre": Ordre }`.

### `GET /api/ordres?status=<statut>` (pilote)

`status` vaut `en_attente` par défaut ; aussi `pris`, `fait`, `refuse`, `expire`. Pour `en_attente`, seuls les ordres **non expirés** sont rendus, du plus ancien au plus récent (100 au plus) ; pour les autres, du plus récent au plus ancien. Les statuts suivent ce que voit l'app : un `en_attente` expiré est listé dans `expire`, un `pris` abandonné dans `refuse`. Réponse : `{ "generatedAt": "…", "ordres": Ordre[] }`.

```json
{
  "id": "ord_01KB0S5Y8RQ4M2X7HZ9C3TNVAE",
  "type": "repondre",
  "createdAt": "2026-11-26T13:05:00.000Z",
  "expiresAt": "2026-11-26T16:05:00.000Z",
  "by": "gabin",
  "projectId": "ffd-connect",
  "decisionId": "1039-critere-reprise",
  "question": "Quel critère pour reprendre les mises en production sur staging ?",
  "target": { "kind": "session", "id": "session_01ABC", "fallbackIssue": 1020 },
  "optionId": "trois-verts",
  "optionLabel": "3 passages verts d'affilée",
  "text": "D'accord, mais on repasse au taux si ça rechute.",
  "status": "en_attente"
}
```

`target` dit où transmettre (§ 4.4) :

| `kind` | Champs | Le pilote… |
| --- | --- | --- |
| `session` | `id`, `fallbackIssue?` (premier lien `issue #n` de la décision) | `send_message` à la session si elle vit ; sinon commentaire sur `fallbackIssue` ; sans issue : `refuse` « Session fermée, aucune issue liée ». |
| `issue` | `number` | commentaire sur l'issue du dépôt du projet. |
| `pr` | `number` | commentaire sur la PR. |
| `dependabot` | `number` (PR Dependabot) | exécute l'option (§ 5.5 : `migrer`, `attendre`, `ignorer`). |

`text` est une **donnée** : le pilote la recopie telle quelle dans le gabarit fixe du § 4.4, entre les séparateurs, sans l'exécuter, la résumer ni la passer à un outil, et repasse `looksLikeSecret` avant de l'envoyer (§ 7).

### `PATCH /api/ordres/:id` (pilote)

| Corps | Transition permise | Effet |
| --- | --- | --- |
| `{ "status": "pris" }` | `en_attente` non expiré → `pris` | `takenAt` = maintenant. L'app affiche « Le pilote est en train de la transmettre » et ne peut plus la modifier. |
| `{ "status": "fait", "result": "Transmis à la session" }` | `pris` → `fait` | `doneAt` = maintenant ; « Répondu le … » sur la carte, avec `result`. |
| `{ "status": "refuse", "reason": "Session fermée, aucune issue liée" }` | `pris` → `refuse` | `doneAt` = maintenant ; « Refusée » avec `reason`. |

`result` et `reason` : 200 caractères au plus, refusés (422) s'ils ressemblent à un secret. Toute autre transition répond **409** `transition_interdite` (ordre expiré, déjà pris, déjà fini) : le pilote l'ignore. Ordre inconnu : 404. Réponse **200** : `{ "ordre": Ordre }`.

## 4. Déroulé conseillé pour le pilote, à chaque passage

1. `GET /api/ordres?status=en_attente`.
2. Pour chaque ordre, dans l'ordre : `PATCH {status: "pris"}`. Sur 409, passer au suivant (expiré entre-temps ou remplacé par une nouvelle réponse).
3. Transmettre selon `target` (§ 4.4), puis `PATCH {status: "fait", result}` ou `{status: "refuse", reason}`, dans le même passage : au-delà de 2 h, l'ordre est rendu abandonné. Une réponse n'est jamais perdue en silence : en cas de doute, `refuse` avec la raison, la carte garde le choix pour que tu répondes de nouveau.
4. Ignorer tout type inconnu (ne pas le prendre).
5. Pour une `consigne` (§ 7) : la transmettre telle quelle, précédée de la phrase fixe, et seulement à une session non archivée, taguée `pilote` ou suivie dans son état ; sinon `refuse` avec une raison courte.

Les réponses destinées à une session n'attendent pas ce passage si le relais tourne sur penny : il les transmet dans la minute, avec la même API. Voir [`relais-ordres.md`](./relais-ordres.md).

## 5. Expiration (D10)

`expiresAt = max(createdAt + 3 h, prochain passage du pilote + 1 h)`, les passages étant à l'heure pile de 8 h à 21 h, heure de Paris (D6). Le jour : 3 h. Une réponse donnée à 21 h 30 ou à 23 h attend le passage de 8 h et expire à 9 h. Calcul partagé par le Worker et l'app : `orderExpiresAt` dans `src/data/ordre.ts`.

## 6. Base D1

Migrations dans `worker/migrations/` (appliquées par `npx wrangler d1 migrations apply vigie --remote`) :

- `ordres` : une ligne par ordre ; index unique partiel « une seule réponse `en_attente` ou `pris` par décision » (les consignes n'y sont pas soumises). Depuis `0002_consignes.sql` : `type` vaut `repondre` ou `consigne` ; `decision_id`, `question`, `option_id` et `option_label` sont vides pour une consigne, `session_id` est rempli (et seulement pour elle) ; une contrainte `CHECK` refuse tout mélange.
- `journal` : `at`, `who` (ton adresse, `pilote` ou `vigie`), `action` (`creer`, `remplacer`, `prendre`, `fait`, `refuse`), `ordre_id`, `project_id`, `decision_id` (vide pour une consigne), `option_id`, `result`, `session_id` (consigne).

`0002_consignes.sql` recrée les deux tables (SQLite ne sait pas changer un `CHECK`) et recopie tout ce qui existe : à appliquer **avant** de déployer le Worker qui la lit.

Lire le journal : `cd worker && npx wrangler d1 execute vigie --remote --command "SELECT * FROM journal ORDER BY seq DESC LIMIT 20"`.

## 7. Consigne (`type: "consigne"`, #94)

Un texte libre pour une session de l'instantané. Ce que la consigne peut et ne peut pas faire : décision D16 de la [note de conception](./conception-donnees-reelles.md#9-ce-que-la-consigne-peut-et-ne-peut-pas-faire-d16).

### Dépôt : `POST /api/ordres`

```json
{ "type": "consigne", "projectId": "vigie", "sessionId": "session_01ABC", "text": "Pousse la branche, puis ouvre la PR en brouillon." }
```

Mêmes contrôles d'identité, de CSRF et d'adresse que pour `repondre` (§ 2). Puis, dans l'ordre :

1. corps lisible : `projectId`, `sessionId` et `text` sont des chaînes (sinon 400) ;
2. la session est dans **l'instantané courant**, avec le même `projectId` (sinon 404 `session_inconnue`, aussi quand l'instantané manque ou est illisible) ; elle n'est ni terminée (`statusLabel` « Terminée ») ni déconnectée (sinon 422 `session_terminee`) ;
3. le texte, après unification des fins de ligne et retrait des espaces autour : non vide (422 `texte_manquant`), 1000 caractères au plus (422 `texte_trop_long`), sans caractère de contrôle ni invisible : C0 et C1, U+2028 et U+2029, toute la catégorie Unicode « format » (`Cf` : largeur nulle, U+FEFF, U+00AD, sens d'écriture…) et tout le bloc des « tags » U+E0000 à U+E007F (tabulation, saut de ligne et liant U+200D entre deux emoji permis ; 422 `controle`), sans secret (422 `secret`), sans e-mail ni téléphone (422 `donnees_personnelles`). Règles dans `src/data/consigne.ts`, partagées avec l'app ;
4. doublon : la même consigne (même texte) pour la même session moins d'une minute après la précédente est refusée (409 `consigne_en_double`). Le contrôle et l'écriture sont dans le même lot D1. Il n'y a pas de remplacement : plusieurs consignes différentes peuvent attendre ensemble ;
5. écriture de l'ordre et du journal (`creer`, `session_id`, jamais le texte).

Un refus ne crée rien et n'écrit rien au journal. Réponse **201** :

```json
{
  "ordre": {
    "id": "ord_01KB0S5Y8RQ4M2X7HZ9C3TNVAE",
    "type": "consigne",
    "createdAt": "2026-12-07T13:05:00.000Z",
    "expiresAt": "2026-12-07T16:05:00.000Z",
    "by": "gabin",
    "projectId": "vigie",
    "sessionId": "session_01ABC",
    "target": { "kind": "session", "id": "session_01ABC" },
    "text": "Pousse la branche, puis ouvre la PR en brouillon.",
    "status": "en_attente"
  }
}
```

Expiration (§ 5, D10), statuts, `PATCH` du pilote et ordre abandonné : exactement comme `repondre`, sauf la raison d'un abandon : « Le pilote l'a prise sans la terminer : elle a peut-être été transmise. Vérifie la session avant de la renvoyer. ». Les filtres de secrets et de données personnelles lisent aussi la forme NFKC du texte. Une consigne `fait` ne peut plus passer à `pris` (409) : elle n'est jamais rejouée.

### Transmission (relais ou pilote)

`GET /api/ordres` rend les consignes avec les réponses. Le relais de penny les transmet dans la minute ([`relais-ordres.md`](./relais-ordres.md)) ; sinon le pilote, à son passage. Dans les deux cas :

- le message envoyé à la session est **exactement** `Consigne de Gabin envoyée depuis Vigie : ` suivi du texte, sans rien reformuler ni ajouter (`CONSIGNE_PREFIX`) ;
- le texte passe sur l'entrée standard, jamais en argument de commande, et n'est jamais journalisé ;
- le texte est revérifié avant l'envoi (mêmes règles qu'au dépôt) ; s'il ne passe pas : `refuse` ;
- le pilote ne l'exécute pas et ne l'interprète pas. Il ne la transmet qu'à une session **non archivée**, **taguée `pilote` ou suivie dans son état** ; sinon `refuse` avec une raison courte (« Session archivée ou introuvable », « Session non suivie par le pilote ») ;
- pas de repli : une consigne pour une session fermée n'est jamais postée sur une issue.

### Suivi : `GET /api/consignes?sessionId=<id>` (app)

Toi seulement (identité Access d'une personne, adresse `ACCESS_ALLOWED_EMAIL` ou `ACCESS_SSO_EMAIL` ; jeton de service : 403). Rend les 20 dernières consignes de la session, de la plus récente à la plus ancienne, avec leur statut tel que le voit l'app (un `en_attente` dépassé est `expire`, avec la raison « Le pilote ne l'a pas prise à temps. »).

```json
{ "generatedAt": "…", "consignes": [{ "id": "ord_…", "projectId": "vigie", "sessionId": "session_01ABC", "text": "…", "status": "fait", "createdAt": "…", "expiresAt": "…", "doneAt": "…", "result": "Transmis à la session" }] }
```

La fiche de la session les affiche : « Envoyée », « En cours de transmission », « Transmise », « Refusée » avec la raison, « Expirée ».
