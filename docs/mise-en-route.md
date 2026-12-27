# Mise en route de Vigie (données réelles)

Guide pour Gabin. Le code du Worker et de l'app est prêt ; il ne manque que tes comptes, les secrets et le déploiement. Un script fait presque tout : **tu le lances depuis ton Mac**, il te guide, et tu n'as que quelques clics à faire.

Ce que tu obtiens à la fin : Vigie sur `https://vigie.<ton-domaine>`, accessible avec ta seule adresse, qui affiche tes PR, la CI et les issues des 8 dépôts suivis (`config/projets.json`), et les sessions dès que le pilote écrit son instantané. Une seule écriture : **répondre aux décisions** (« En attente de ta réponse »), qui dépose un ordre `repondre` dans la base D1 ; le pilote le transmet à son passage ([`api-ordres.md`](./api-ordres.md)). Le reste est en lecture seule : les autres boutons d'action affichent « Bientôt », « Fusionner » ouvre la PR sur GitHub, les coûts sont masqués.

Un seul Worker Cloudflare sert **l'app et l'API** (`/api/*`) sur le même nom d'hôte : pas de projet Pages, pas de CORS, et Cloudflare Access protège les deux d'un coup.

---

## 1. Lancer le script

Prérequis : Node 22, un domaine géré chez Cloudflare (D9), un navigateur connecté à GitHub (compte `GabinSMD`, propriétaire des organisations `SIMOND-ANCE-BROS` et `DentiSync`).

```sh
git pull
npm ci
npm run mise-en-route
```

Pour voir ce qu'il va faire sans rien toucher : `npm run mise-en-route -- --dry-run`.

Le script s'arrête proprement en cas de problème. Relance-le : les étapes déjà faites sont sautées (l'état est gardé dans `.vigie-setup/`, ignoré par git, droits 0600, supprimé à la fin). Pour refaire une étape précise : `npm run mise-en-route -- --from <étape>` (`--help` donne la liste : `questions`, `github-app`, `cle`, `installations`, `cloudflare`, `access`, `ordres`, `deploiement`, `secrets`, `verification`, `nettoyage`).

**Vigie déjà en place (avant la file des ordres)** : lance seulement `npm run mise-en-route -- --from ordres`. Le script crée la base D1 et ses tables, le jeton de service du pilote, renseigne `worker/wrangler.toml` (identifiant de la base, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `ACCESS_PILOT_CLIENT_ID` ; il en retire `ACCESS_ALLOWED_EMAIL` si une version antérieure l'y avait écrite), règle le cookie d'Access en `SameSite=Lax`, redéploie, pose `PILOT_TOKEN` et `ACCESS_ALLOWED_EMAIL` en secrets (les secrets GitHub déjà posés ne sont pas touchés), vérifie Access et t'affiche une fois les identifiants du pilote. **À faire avant tout autre déploiement** : tant que `database_id` vaut `00000000-…`, `wrangler deploy` refuse la configuration.

## 2. Ce que tu fais à la main pendant le script

Le script te le demande au bon moment ; voici la liste pour savoir à quoi t'attendre.

1. **Trois réponses** : l'adresse de Vigie (ex. `vigie.mondomaine.fr`), la zone Cloudflare (ex. `mondomaine.fr`), et la seule adresse e-mail autorisée.
2. **Créer la GitHub App** : le navigateur s'ouvre sur GitHub avec le formulaire déjà rempli (nom `Vigie`, webhook désactivé, permissions **toutes en lecture seule** : contents, pull requests, issues, checks, metadata ; installable sur n'importe quel compte). Clique sur **Create GitHub App**. Si le nom `Vigie` est pris, change-le sur la page (ex. `Vigie-Gabin`) avant de cliquer.
3. **Installer l'App** sur `GabinSMD`, `SIMOND-ANCE-BROS` et `DentiSync`, avec **Only select repositories** et seulement ces dépôts (décision D8) :

   | Compte | Dépôts |
   | --- | --- |
   | `GabinSMD` | `treizero`, `StreamBox`, `Vigie`, `souhaits`, `waterline` |
   | `SIMOND-ANCE-BROS` | `ecole-saas`, `FFD-Connect` |
   | `DentiSync` | `dentisync` |

   Pour une organisation, un propriétaire doit approuver l'installation. Le script attend les trois installations, puis compare les dépôts autorisés avec `config/projets.json` : s'il en manque un ou s'il y en a un de trop, il te donne le lien de la page de réglage et vérifie de nouveau.
4. **Te connecter à Cloudflare** : si `wrangler` n'est pas connecté, le navigateur s'ouvre pour `wrangler login`. Si tu as plusieurs comptes Cloudflare, choisis celui qui porte ta zone.
5. **Créer un jeton API Cloudflare pour Access** (voir ci-dessous) et le coller quand le script le demande. Il ne s'affiche pas, n'est jamais écrit sur le disque et sert à l'application Access, au jeton de service du pilote et à la lecture du domaine de ton équipe Access.
6. **À la fin**, tape `afficher` pour voir une seule fois les identifiants du pilote (`CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`, `VIGIE_PILOT_TOKEN`) et pose-les dans les secrets de l'environnement du pilote (voir [`api-ordres.md`](./api-ordres.md)) ; ils ne seront plus lisibles ensuite. Entrée seule ne passe pas cette question : pour y renoncer, il faut taper `jeter`. Sans terminal interactif, le script les garde dans `.vigie-setup/pilote.json` (droits 0600) et te demande de relancer `npm run mise-en-route -- --from nettoyage` pour les afficher ; tant qu'ils y sont, chaque lancement du script sans `--from` te le rappelle, une fois la mise en route terminée (pas au milieu d'une mise en route interrompue). Puis, si tu veux garder la clé privée de l'App, tape `afficher` pour la voir une seule fois et range-la dans ton gestionnaire de mots de passe. Sinon, rien à faire : tu pourras en générer une nouvelle sur la page de l'App.

   **Identifiants du pilote perdus ?**
   - `VIGIE_PILOT_TOKEN` : `npm run mise-en-route -- --from secrets` en pose un nouveau ; les secrets GitHub déjà posés sont gardés, même si leur valeur n'est plus sur ton Mac. Le nouveau jeton s'affiche au nettoyage ; remplace-le dans les secrets du pilote.
   - `CF_ACCESS_CLIENT_SECRET` : Cloudflare ne le rend qu'à la création. Supprime le jeton de service « Vigie pilote » (Zero Trust → Access → Service Auth), puis `npm run mise-en-route -- --from ordres` : il recrée le jeton, sa règle sur l'application, un nouveau `PILOT_TOKEN`, et t'affiche les trois valeurs ensemble.

### Créer le jeton API Cloudflare (Access)

1. Cloudflare → icône de profil → **Mon profil** → **Jetons API** → **Créer un jeton** → **Créer un jeton personnalisé**.
2. Nom : `Vigie mise en route`.
3. Autorisations, toutes au niveau **Compte**, rien d'autre :
   - **Access: Apps and Policies** → **Modifier** (application Access et ses règles) ;
   - **Access: Service Tokens** → **Modifier** (jeton de service du pilote) ;
   - **Access: Organizations, Identity Providers, and Groups** → **Lire** (domaine de ton équipe Access, pour `ACCESS_TEAM_DOMAIN`).
4. Ressources du compte : **Inclure** → ton compte (celui de la zone), pas « Tous les comptes ».
5. Durée de vie (TTL) : **courte**, par exemple jusqu'à demain.
6. **Créer le jeton**, copie-le, colle-le dans le script.
7. Après la mise en route : **révoque le jeton** (Jetons API → … → Supprimer). Il ne sert plus.

## 3. Ce que fait le script, dans l'ordre

1. **Questions de départ.** Rien n'est écrit en dur dans le code.
2. **GitHub App par manifeste.** Petit serveur sur `127.0.0.1` (port libre), page qui poste le manifeste à GitHub, récupération du `code` à la redirection (le paramètre `state` est vérifié contre la falsification), puis `POST /app-manifests/{code}/conversions` : identifiant, nom court et clé privée de l'App. La clé va dans `.vigie-setup/` (droits 0600).
3. **Conversion de la clé** PKCS#1 → PKCS#8 avec `node:crypto` (pas besoin d'openssl).
4. **Installations.** Ouvre `https://github.com/apps/<nom>/installations/new`, interroge `GET /app/installations` (JWT de l'App) jusqu'à trouver les trois comptes, liste les dépôts de chaque installation (`GET /installation/repositories`) et les compare à `config/projets.json`. Construit `GITHUB_INSTALLATIONS`.
5. **Cloudflare.** `wrangler whoami` (sinon `wrangler login`), création de l'espace KV `VIGIE_SNAPSHOT` s'il n'existe pas, puis modification ciblée de `worker/wrangler.toml` : l'identifiant du KV et le domaine, rien d'autre.
6. **Cloudflare Access**, par l'API et ton jeton : crée (ou met à jour) une application *self-hosted* sur `vigie.<ton-domaine>` avec une seule politique *Allow* limitée à ton adresse (plus, si elle existe déjà, la règle du pilote posée à l'étape suivante), et le cookie d'Access en `SameSite=Lax` : il n'accompagne pas les requêtes venues d'un autre site.
7. **File des ordres** : crée la base D1 `vigie` si elle n'existe pas (`wrangler d1 create vigie`), écrit son identifiant dans `worker/wrangler.toml`, applique les migrations (`wrangler d1 migrations apply vigie --remote` : tables `ordres` et `journal`, voir `worker/migrations/`). Crée le jeton de service Access « Vigie pilote » (valable un an) et ajoute à l'application une règle *Service Auth* pour lui seul. Écrit dans `[vars]` : `ACCESS_TEAM_DOMAIN` (domaine de ton équipe) et `ACCESS_AUD` (audience de l'application), avec lesquels le Worker vérifie l'en-tête signé d'Access sur `/api/ordres` ; `ACCESS_PILOT_CLIENT_ID` (seul ce jeton de service ouvre les routes du pilote). Ton adresse n'y est pas écrite (voir l'étape 9) ; une ligne `ACCESS_ALLOWED_EMAIL` laissée par une version antérieure est retirée. Tant qu'une variable manque ou reste factice, `/api/ordres` répond 401 ou 403.
8. **Build et déploiement** : `npm run build` avec `VITE_API_URL=/`, puis `npx wrangler deploy`. Le script refuse de déployer si l'étape Access n'est pas faite.
9. **Secrets** : `wrangler secret put` pour `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_INSTALLATIONS`, `ACCESS_ALLOWED_EMAIL` (ton adresse, en minuscules, D2 : toute autre reçoit 403, sauf `ACCESS_SSO_EMAIL` si tu la poses à la main, même si la politique Access était élargie ; secret plutôt que variable pour qu'elle ne soit pas publiée dans le dépôt, et reposée à chaque passage pour suivre un changement d'adresse) et `PILOT_TOKEN` (32 octets aléatoires générés par le script), valeurs passées par l'entrée standard (jamais en argument de commande, jamais affichées).
10. **Vérification** : appelle `https://vigie.<ton-domaine>/api/projets` sans être connecté. Access doit bloquer (redirection vers la page de connexion, ou 401/403). Sinon, le script le dit en rouge, te dit comment couper l'accès, et s'arrête.
11. **Nettoyage** : propose d'afficher une fois les identifiants du pilote, supprime les fichiers `.pem` et l'état local, rappelle de révoquer le jeton Cloudflare, et affiche ce qui reste à faire.

**Pourquoi Access avant le déploiement :** le domaine personnalisé est servi dès le premier `wrangler deploy`. En créant l'application Access d'abord (Access accepte une application sur un nom d'hôte qui ne répond pas encore), l'adresse est protégée dès sa première réponse. Il n'y a jamais de moment où l'API répond sans authentification. Le Worker n'a pas d'adresse `*.workers.dev` ni d'URL d'aperçu (`workers_dev = false`, `preview_urls = false`) : il n'existe pas d'entrée qui contourne Access. Les secrets sont posés juste après le déploiement (`wrangler secret put` a besoin d'un Worker existant) : entre les deux, l'API renvoie une erreur, derrière Access.

## 4. Vérifier

- `https://vigie.<ton-domaine>` dans une fenêtre privée → la page de connexion Access.
- Connecté : `https://vigie.<ton-domaine>/api/projets` → du JSON avec tes 8 projets. Un projet avec `"error": "github_404"` ou `"github_403"` : l'App n'est pas installée sur ce dépôt, ou n'a pas la bonne permission.
- `https://vigie.<ton-domaine>/api/sessions` → `{"snapshotAt":null,"snapshot":null}` tant que le pilote n'écrit rien.
- `https://vigie.<ton-domaine>/api/decisions` → les décisions en attente de ta réponse (issues étiquetées `decision`, descriptions de PR, Dependabot majeures, questions et livrables de l'instantané), chacune avec sa dernière réponse (`answer`), `"decisions": []` s'il n'y en a aucune. Les blocs illisibles sont notés dans le journal du Worker (`npx wrangler tail`), sans leur contenu.
- Réponds à une décision dans l'app : la carte passe à « Envoyée ». Dans `worker/` : `npx wrangler d1 execute vigie --remote --command "SELECT at, who, action, decision_id, result FROM journal ORDER BY seq DESC LIMIT 5"` montre la ligne `creer`. Le texte de ta réponse n'est jamais recopié dans le journal.
- `/api/projets`, `/api/sessions` et `/api/decisions` revérifient l'identité Access : 401 `access_not_configured` si `ACCESS_ALLOWED_EMAIL` manque.
- Sans jeton du pilote, `GET /api/ordres` répond 401, même connecté.

## Adresse de secours (facultatif)

Si l'adresse habituelle n'accepte que ta connexion unique, Vigie devient injoignable quand celle-ci tombe : Cloudflare Access ne bascule pas seul vers une autre méthode. Une seconde adresse sert la même app, avec le code par e-mail comme seule méthode :

1. Dans Access, crée une application *self-hosted* sur `vigie-secours.<ton-domaine>` : méthode « One-time PIN » seule, une règle *Allow* limitée à ton adresse. **Fais-le avant de déployer**, pour que l'adresse soit protégée dès sa première réponse.
2. Dans `worker/wrangler.toml` : ajoute la route et mets l'audience de cette application dans `ACCESS_AUD_BACKUP`.
3. Déploie, essaie l'adresse de secours, et seulement ensuite retire le code par e-mail de l'adresse habituelle.

## 5. Ce qui reste après le script

- **Instantané du pilote** : le pilote écrit l'instantané dans la clé KV `snapshot` au format de [`instantane-sessions.md`](./instantane-sessions.md), à chaque passage (D6), même quand il n'a rien d'autre à faire.
  - **Où vit le pilote** : une tâche programmée horaire (« Pilote des sessions cloud ») réveille une session Claude qui tourne sur penny. Ses consignes et ses scripts sont versionnés dans le dépôt `GabinSMD/homelab-config`, dossier `pilote-cloud/`, puis recopiés dans `/mnt/ssd/claude-work/pilote-cloud/` sur penny (voir le README de ce dossier).
  - **Comment il écrit** : il construit le JSON à partir de `list_sessions`, puis lance `pilote-cloud/instantane.sh`, qui vérifie le format, refuse tout ce qui ressemble à un secret ou à une donnée personnelle et écrit la clé avec l'API Cloudflare (travail suivi dans `GabinSMD/homelab-config#117`). Règles appliquées : [`instantane-sessions.md`](./instantane-sessions.md#ce-que-le-pilote-garantit).
  - **Quand l'étape s'active** : dès que le jeton est posé (ci-dessous). L'étape est dans les consignes du pilote, sur `main` de homelab-config.
  - **Ce que tu dois poser sur penny** : un jeton d'API Cloudflare avec la permission « Workers KV Storage : Edit » dans `/mnt/ssd/claude-work/pilote-cloud/cloudflare-kv.token` (`chmod 600`, copie dans Vaultwarden), et l'identifiant de ton compte Cloudflare dans `/mnt/ssd/claude-work/pilote-cloud/cloudflare-account.id`. Cloudflare ne permet pas de limiter ce jeton à un seul espace KV : il peut écrire dans tous les KV du compte. Tant que ces fichiers manquent, le pilote saute l'étape sans rien signaler, et l'app dit « Le pilote n'a pas encore écrit d'instantané ».

    **Outils requis sur penny** : `jq` et `python3` (ce dernier pour la normalisation NFKC des textes, avant les filtres des secrets et des données personnelles). Sans `python3`, le script refuse d'écrire plutôt que de filtrer moins, avec l'erreur « python3 absent ». Un jeton mal formé (une fois retirés espaces et sauts de ligne, autre chose que 20 à 200 lettres, chiffres, `_` ou `-`) donne « jeton illisible », et un identifiant de compte mal formé « identifiant du compte illisible ». Contrairement à « jeton absent », ces échecs sont notifiés à chaque passage (« instantané Vigie en échec : <erreur> »). Sans `jq`, le script ne peut même pas répondre : ce cas n'est pas décrit dans les consignes du pilote.

    **Le plus simple** : le script `npm run jeton-pilote` (#34), depuis ton Mac, à la racine du dépôt (avec `ssh penny` qui marche) :

    ```sh
    npm run jeton-pilote -- --sudo     # ou --sudo --dry-run pour voir ce qu'il ferait, --hote <alias> si penny a un autre nom
    ```

    Le script relève l'adresse publique de penny, te guide pour créer le jeton dans Cloudflare (permission **Compte → Workers KV Storage → Modifier**, rien d'autre, limité au compte de Vigie, **filtrage IP sur penny**), te demande de le coller sans l'afficher, le vérifie avec l'API Cloudflare (`/user/tokens/verify`, compte, accès au KV de `worker/wrangler.toml`), pose les deux fichiers sur penny, fait un essai bout en bout depuis penny (écrit, relit et supprime la clé `vigie-test-jeton`, jamais `snapshot`), puis propose de ranger le jeton dans Vaultwarden avec `vw.sh ecrire` sur penny (élément « Cloudflare — jeton KV du pilote Vigie », collection « Homelab — infra » du compte machine ; à défaut, `bw` s'il est déverrouillé). Le jeton ne passe que par l'entrée standard de `ssh` ou par le fichier posé : jamais sur le disque du Mac, jamais à l'écran, jamais en argument d'une commande.

    Si `penny` n'est pas un alias ssh de ton Mac, donne l'adresse : `npm run jeton-pilote -- --hote root@<adresse Tailscale de penny>`. Les commandes de cette section marchent aussi dans fish : ce qui est entre apostrophes est exécuté par le shell de penny.

    **Dossier du pilote à root** : le pilote tourne en root et `/mnt/ssd/claude-work` est en `root:root 0700`. C'est voulu (#86) : le dossier contient des jetons, et rien d'autre que root n'a besoin d'y entrer. Il faut donc `--sudo` ; sans lui, l'écriture échoue avec `Permission denied`. N'ouvre pas les droits du dossier pour contourner l'erreur.

    Avec `--sudo`, le script te demande le mot de passe sudo de penny, sans l'afficher, et le vérifie avant toute écriture.
    - **Transmission** : le mot de passe passe, comme le jeton, par l'entrée standard de `ssh`, jamais en argument. Il est renvoyé ainsi à chaque commande lancée en root : lecture, écriture, test.
    - **Fichiers** : les fichiers posés sont en `root:root 0600`, et le script le vérifie.
    - **Refus** : si sudo refuse, tout s'arrête avant que le jeton soit lu, avec le message de sudo.
    - **Coffre** : `vw.sh` tourne toujours avec ton utilisateur et reçoit le jeton par l'entrée standard.

    Ça marche aussi si ton shell de connexion sur penny est fish.

    Dans le filtrage IP, mets l'IPv4 publique de chez toi **et**, si ton réseau a de l'IPv6, son préfixe `/64` (le script les affiche) : sinon les appels qui partent en IPv6, ceux du pilote compris, sont refusés (erreur 9109). Jamais l'adresse Tailscale (`100.x.x.x`) : Cloudflare ne la voit pas.

    Avec le filtrage IP, les appels depuis le Mac peuvent être refusés : par défaut (`--verif auto`), le script vérifie d'abord depuis le Mac, puis reprend toutes les vérifications depuis penny dès que Cloudflare refuse un appel pour cause de filtrage IP (`curl` y lit l'en-tête d'autorisation sur son entrée standard). `--verif penny` va directement sur penny, `--verif mac` n'essaie que le Mac (jeton sans filtrage IP).

    **À la main**, si tu préfères : crée le jeton comme ci-dessus sur <https://dash.cloudflare.com/profile/api-tokens>, puis sur penny, dans un shell root (`sudo bash`) :

    ```sh
    cd /mnt/ssd/claude-work/pilote-cloud
    umask 077
    read -rs JETON && printf '%s\n' "$JETON" > cloudflare-kv.token && unset JETON   # colle le jeton, puis Entrée
    echo '<identifiant du compte>' > cloudflare-account.id
    ```

    Range aussi le jeton dans Vaultwarden, toujours sans le mettre en argument (`vw.sh ecrire` lit un fichier ; on lui passe une copie sans le retour à la ligne final), dans le même shell root :

    ```sh
    t=$(mktemp)
    tr -d "\n" < /mnt/ssd/claude-work/pilote-cloud/cloudflare-kv.token > "$t"
    vw.sh ecrire "Cloudflare — jeton KV du pilote Vigie" pilote-vigie "$t" https://dash.cloudflare.com/profile/api-tokens
    rm -f "$t"
    ```

    Une erreur `Failed to link @bitwarden/cli: EEXIST` vient du cache de `bunx` et passe en relançant. Pour le ranger à la main, copie le jeton au moment où tu le crées dans Cloudflare : ensuite, seul root peut lire le fichier sur penny.

    **Révoquer**, plus tard et seulement si besoin (fuite, penny remplacé, arrêt de Vigie) : Cloudflare → *Jetons API* → le jeton → *Supprimer*, puis `sudo rm` du fichier sur penny.
  - **Vérifier** : après le passage suivant (de 8 h 13 à 21 h 13, heure de Paris), `https://vigie.<ton-domaine>/api/sessions` renvoie un `snapshotAt` récent.

  Pour tester l'écran sans le pilote, tu peux écrire un instantané vide à la main :

  ```sh
  cd worker
  npx wrangler kv key put --binding VIGIE_SNAPSHOT --remote snapshot '{"version":1,"generatedAt":"2026-11-24T14:02:00Z","sessions":[]}'
  ```
- **Le pilote et les ordres** : le pilote lit les ordres `en_attente` à chaque passage, les marque `pris`, transmet la réponse, puis `fait` ou `refuse`. L'API, son authentification (jeton de service Access + `PILOT_TOKEN`) et ce qu'il doit poser dans ses secrets sont décrits dans [`api-ordres.md`](./api-ordres.md). L'exécution elle-même se code dans le dépôt du pilote. Tant que le pilote ne lit pas la file, tes réponses expirent au bout de 3 h (D10 ; la nuit, à 9 h) et affichent « Pas partie » : rien n'est perdu, tu peux les renvoyer.
- **Répondre en une minute** : le relais (`scripts/relais-ordres.mjs`, lancé chaque minute par un minuteur de penny, sans session Claude) transmet les réponses destinées à une session sans attendre le passage horaire. Installation : [`relais-ordres.md`](./relais-ordres.md).
- **Déploiement automatique** : chaque fusion sur `main` est déployée par GitHub Actions (job `deploy` de `.github/workflows/ci.yml`), une fois la CI verte, sur le commit qu'elle vient de valider. Le job construit l'app (`VITE_API_URL=/`), applique les migrations D1 (`wrangler d1 migrations apply vigie --remote`) **puis** déploie (`wrangler deploy`), et échoue si Cloudflare ne montre pas le nouveau déploiement. Il tourne dans l'environnement GitHub `production` (branches protégées seulement), qui porte les secrets `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` ; jamais pour une PR. Un seul déploiement à la fois, jamais interrompu.
- **Relancer un déploiement à la main** : onglet *Actions* → *CI* → **Run workflow**, branche `main` (sur une autre branche, le job `deploy` est ignoré). Le job ne déploie que si son commit est encore la tête de `main` : relancer un ancien run (« Re-run jobs ») ne remet pas en ligne un vieux commit, il s'arrête sans rien déployer ; pour revenir à une version précédente, utilise `wrangler rollback` (ci-dessous). Depuis ton Mac, à défaut : `VITE_API_URL=/ npm run build`, puis `cd worker && npx wrangler d1 migrations apply vigie --remote && npx wrangler deploy` (ou `npm run mise-en-route -- --from deploiement`, qui garde l'ordre et la vérification).
- **Revenir en arrière** : `cd worker && npx wrangler rollback` remet en service la version précédente du Worker (`npx wrangler deployments list` pour les voir, `npx wrangler rollback <version-id>` pour en viser une). Le prochain merge sur `main` redéploie : pour qu'un retour arrière dure, annule aussi le commit fautif (PR de `git revert`). **Une migration de base ne se défait pas** : ni `wrangler rollback` ni un revert ne retirent une table ou une colonne. Une migration doit donc rester compatible avec la version précédente du code.
- **Nouvelle migration** (fichier ajouté dans `worker/migrations/`) : rien à faire, le job `deploy` l'applique avant de déployer. À la main : `cd worker && npx wrangler d1 migrations apply vigie --remote`, toujours avant `wrangler deploy`.
- `worker/wrangler.toml` contient maintenant ton domaine, l'identifiant du KV, celui de la base D1, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` et `ACCESS_PILOT_CLIENT_ID` : ce ne sont pas des secrets, tu peux les committer. Dans ce dépôt public, `ACCESS_AUD` et `ACCESS_PILOT_CLIENT_ID` sont lisibles **par choix** (décision de Gabin, #84) : ils ne suffisent pas à passer Access, il faut aussi le Client Secret du jeton du pilote, qui reste hors du dépôt ; si ce secret fuyait, supprime le jeton de service « Vigie pilote » (Zero Trust → Access → Service Auth), puis `npm run mise-en-route -- --from ordres` le recrée et écrit son nouveau Client ID (voir « Identifiants du pilote perdus ? » plus haut). Ton adresse n'y est pas : `ACCESS_ALLOWED_EMAIL` est un secret Wrangler. N'ajoute pas de ligne `ACCESS_ALLOWED_EMAIL` dans `[vars]` : un même nom ne peut pas être à la fois variable et secret, le déploiement échouerait (la mise en route la retire, et l'étape `secrets` s'arrête tant qu'elle est là).

## En local, sans rien déployer

- App en données fictives : `npm run dev`.
- Tests : `npm test` (app, scripts de mise en route et du jeton du pilote) et `cd worker && npm test` (Worker, GitHub, KV, D1 et Access simulés ; clés générées à chaque exécution).
- Worker en local : crée `worker/.dev.vars` (ignoré par git) avec les secrets, applique les migrations en local (`npx wrangler d1 migrations apply vigie --local`), `npm run build` à la racine, puis `cd worker && npx wrangler dev`. Sans Access devant, `/api/ordres` répond 401 : c'est voulu.

---

## Annexe : la procédure à la main

Si tu préfères tout faire toi-même, ou si le script bloque sur une étape. Garde le même ordre : **Access avant le premier déploiement**.

### A1. Créer la GitHub App « Vigie »

1. GitHub → *Settings* → *Developer settings* → *GitHub Apps* → **New GitHub App**.
2. Nom : `Vigie` (ou `Vigie-Gabin` si pris). *Homepage URL* : l'adresse de ton dépôt. Décoche **Webhook → Active**.
3. **Permissions de dépôt, toutes en « Read-only »** : Contents, Pull requests, Issues, Checks, Metadata (automatique). **Permission d'organisation, « Read-only »** : Projects, pour lire l'état des issues (colonne « Status » de leur tableau) ; sans elle, les issues s'affichent sans état. GitHub ne donne ce droit à aucune application pour le tableau d'un compte personnel : Vigie y lit une étiquette `état: en cours` (ou tout autre nom de colonne) posée sur l'issue. Ajoutée après coup, elle doit être acceptée dans chaque organisation (*Settings* → *GitHub Apps* → l'App) ; « Réglages » nomme celles où elle manque. Aucune autre permission, aucune « Write ».
4. *Where can this GitHub App be installed?* → **Any account**.
5. **Create GitHub App**. Note l'**App ID** : c'est `GITHUB_APP_ID`.
6. *Private keys* → **Generate a private key**. Garde le `.pem` hors du dépôt.

### A2. Installer l'App sur les trois comptes

Page de l'App → *Install App* → chaque compte → **Only select repositories**, avec les dépôts du tableau de la section 2. Relève l'identifiant d'installation de chaque compte (le nombre à la fin de `…/settings/installations/12345678`) et prépare `GITHUB_INSTALLATIONS` :

```json
{"GabinSMD": 11111111, "SIMOND-ANCE-BROS": 22222222, "DentiSync": 33333333}
```

### A3. Convertir la clé privée

GitHub fournit une clé PKCS#1 ; le Worker attend du PKCS#8.

```sh
openssl pkcs8 -topk8 -inform PEM -outform PEM -nocrypt -in vigie.<date>.private-key.pem -out vigie-pkcs8.pem
```

### A4. Créer l'espace KV et renseigner wrangler.toml

```sh
cd worker
npm ci
npx wrangler login
npx wrangler kv namespace create VIGIE_SNAPSHOT
```

Dans `worker/wrangler.toml` : colle l'identifiant rendu dans `id = "…"` sous `[[kv_namespaces]]`, et remplace `vigie.example.org` et `example.org` par ton sous-domaine et ta zone dans `routes`.

### A5. Protéger avec Cloudflare Access (avant de déployer)

1. Cloudflare → *Zero Trust* → *Access* → *Applications* → **Add an application** → *Self-hosted*.
2. *Application domain* : `vigie.<ton-domaine>` (tout le nom d'hôte : l'app **et** `/api/*`).
3. Politique *Allow* : règle *Emails* = **ta seule adresse**. Connexion par code à usage unique par e-mail (ou GitHub).
4. *Settings* (ou *Advanced settings*) de l'application → *Cookie settings* → **SameSite attribute** = **Lax** (conseillé : le cookie d'Access ne part pas avec une requête venue d'un autre site).

### A5 bis. File des ordres (base D1, accès du pilote)

Dans `worker/` :

```sh
npx wrangler d1 create vigie                         # copie l'identifiant rendu dans database_id (wrangler.toml)
npx wrangler d1 migrations apply vigie --remote      # tables ordres et journal
```

Puis dans Cloudflare → *Zero Trust* :

1. *Access* → *Service Auth* → *Service Tokens* → **Create Service Token**, nom `Vigie pilote`, durée 1 an. Note le *Client ID* et le *Client Secret* (affiché une seule fois) pour les secrets du pilote.
2. *Access* → *Applications* → Vigie → *Policies* → **Add a policy** : action **Service Auth**, règle *Service Token* = `Vigie pilote`. Rien d'autre.
3. Dans `worker/wrangler.toml`, section `[vars]` : `ACCESS_TEAM_DOMAIN` = le domaine de ton équipe (*Settings* → *Custom Pages* ou *General* : `<équipe>.cloudflareaccess.com`), `ACCESS_AUD` = l'*Application Audience (AUD) Tag* de l'application Vigie (onglet *Overview*), `ACCESS_PILOT_CLIENT_ID` = le *Client ID* du jeton « Vigie pilote ». Ton adresse (`ACCESS_ALLOWED_EMAIL`) n'y va pas : c'est un secret, posé en A7.

### A6. Construire l'app et déployer le Worker

Le premier déploiement se fait à la main ; ensuite, chaque fusion sur `main` est déployée par GitHub Actions (voir « Déploiement automatique » plus haut).

```sh
VITE_API_URL=/ npm run build      # à la racine
cd worker
npx wrangler deploy
```

### A7. Poser les secrets

Toujours dans `worker/`. Wrangler demande la valeur au clavier (ou lis-la depuis un fichier avec `<`) ; rien n'est écrit dans le dépôt.

```sh
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_APP_PRIVATE_KEY < ../vigie-pkcs8.pem
npx wrangler secret put GITHUB_INSTALLATIONS
npx wrangler secret put ACCESS_ALLOWED_EMAIL   # ton adresse, en minuscules (D2)
npx wrangler secret put ACCESS_SSO_EMAIL       # facultatif : l'adresse que donne ta connexion unique, si elle est différente
openssl rand -base64 32                  # génère la valeur de PILOT_TOKEN : range-la aussi pour le pilote
npx wrangler secret put PILOT_TOKEN      # colle-la
```

Ensuite **supprime** `vigie-pkcs8.pem` et le `.pem` d'origine de ton disque (garde-les dans ton gestionnaire de mots de passe si tu veux).

### A8. Vérifier

Fenêtre privée : `https://vigie.<ton-domaine>` et `https://vigie.<ton-domaine>/api/projets` doivent demander la connexion. Puis, connecté, les vérifications de la section 4.
