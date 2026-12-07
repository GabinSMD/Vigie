# Brancher Vigie sur les vraies données — note de conception

Statut : **décisions D1 à D9 validées le 24/11/2026**. Rien n'est branché.

## 1. Ce qu'il faut remplacer

Aujourd'hui tout vient de `src/data/mock.ts`, et chaque décision ne change qu'un état local (`src/data/store.tsx`).

| Ce que l'app affiche | Source réelle |
| --- | --- |
| Projets (dépôts suivis) | Liste fixe que tu tiens (fichier de config) |
| Sessions, état, résumé, événements, « attend ton avis » | Sessions Claude Code (cloud) |
| PR, CI, brouillon, garde-fous | GitHub |
| Issues en file | GitHub (issues ouvertes, dont `[session-suivante]`) |
| Questions, livrables à valider | Sessions Claude Code (ce qu'elles demandent) |
| Coût du jour, par session et par projet | **Inconnu** : voir § 6 |
| Plafonds, fusion auto, alertes (Réglages) | Stockage propre à Vigie |

| Ce que l'app fait | Effet réel |
| --- | --- |
| Fusionner une PR | Fusion GitHub |
| Envoyer une consigne / répondre oui-non | Message envoyé à une session |
| Valider un livrable | Message à la session, ou fermeture d'issue |
| Lancer une session | Création d'une session Claude Code |
| Reprendre une session déconnectée | Relance de la session |
| Fusion automatique, plafonds | Règles que le pilote applique |

## 2. Contrainte principale : l'accès aux sessions

**Vérifié le 24/11/2026 : hypothèse confirmée.** La documentation officielle des sessions cloud (<https://code.claude.com/docs/en/claude-code-on-the-web>) ne décrit aucune API HTTP publique pour lister ou lire les sessions : elles se gèrent depuis claude.ai/code, l'application mobile, ou la CLI (`claude --teleport` pour les reprendre, `claude -p "…" --cloud <id>` pour leur envoyer un message). La recherche renvoie bien une API « Sessions » sur platform.claude.com, mais c'est celle des *Managed Agents* (`GET /v1/sessions`, clé d'API) : un autre produit, qui ne liste pas les sessions Claude Code cloud. Ce qui marche aujourd'hui, c'est ce qu'utilise le pilote : les outils `claude-code-remote` (`list_sessions`, `list_events`, `get_session`, `send_message`, `create_session`), disponibles **depuis une session Claude Code**.

Conséquence : Vigie ne doit pas parler directement aux sessions. Le **pilote** (qui tourne déjà et a ces droits) sert d'intermédiaire.

## 3. Architecture proposée

```
           lit (à chaque passage)                     écrit l'instantané
 Pilote ─────────────────────────► sessions Claude ─┐
   │  ▲                                              ├──► Stockage Vigie (instantané + file d'ordres)
   │  │ prend les ordres en file                     │            ▲
   │  └──────────────────────────────────────────────┘            │ lit / dépose un ordre
   │ exécute : consigne, lancement, reprise                         │
   ▼                                                         App Vigie (navigateur)
 GitHub ◄──── lecture directe (PR, CI, issues) ──── Worker Vigie ──┘
```

1. **Instantané des sessions** : à chaque tour, le pilote écrit un JSON par projet (sessions, état, résumé, derniers événements, ce qu'elles attendent) dans le stockage de Vigie. Vigie le lit et affiche « Données de 14 h 02 » (l'état hors-ligne existe déjà).
2. **GitHub en direct** : un petit serveur (Worker) lit PR, CI et issues avec un accès en lecture seule limité aux dépôts suivis.
3. **Ordres en file** : un bouton de Vigie (consigne, lancement…) dépose un ordre signé dans une file ; le pilote le prend à son prochain passage (au plus une heure plus tard en journée), l'exécute, et note le résultat. L'app montre « Envoyé, en attente du pilote » puis « Fait ».
4. **Fusion** : seule action qui touche GitHub en écriture. Voir décision D4.

Pourquoi ce découpage : aucun jeton Claude ne quitte le pilote ; Vigie ne détient qu'un accès GitHub en lecture (plus, éventuellement, la fusion) ; si Vigie est compromise, au pire on lit tes PR ou on dépose un ordre que le pilote peut refuser.

## 4. Hébergement — recommandation : Cloudflare

| | Cloudflare (Worker + KV/D1) | Homelab |
| --- | --- | --- |
| Accessible depuis le téléphone, partout | Oui | Il faut l'exposer (tunnel) |
| Authentification | Cloudflare Access, sans code à écrire | À monter |
| Disponibilité | Indépendante de la maison | Dépend du courant et de la box |
| Coût | Offre gratuite suffisante pour un seul utilisateur | Déjà payé |
| Le pilote peut y écrire | Oui (API) | Oui, si exposé |

Recommandation : **Cloudflare**, **un seul Worker** qui sert l'app (static assets de Workers, dossier `dist/`) et l'API (`/api/*`) sur le même nom d'hôte, **KV** pour l'instantané et **D1** pour la file d'ordres et les réglages.

*Mise à jour (issue #15)* : il n'y a plus de projet Pages. Un seul déploiement (`npx wrangler deploy` dans `worker/`), un seul domaine personnalisé (`vigie.<domaine>`), pas de CORS, et Cloudflare Access protège l'app et l'API d'un coup. L'app est construite avec `VITE_API_URL=/` (même origine). Le Worker reçoit chaque requête (`run_worker_first`) : il répond à `/api/*` et renvoie le reste aux fichiers de l'app. Le script `npm run mise-en-route` fait toute la mise en place (voir [`mise-en-route.md`](./mise-en-route.md)).

## 5. Sécurité

- **Connexion à l'app** : Cloudflare Access devant tout le domaine, une seule adresse autorisée (la tienne), code par e-mail ou connexion GitHub. Pas de mot de passe géré par Vigie.
- **Accès GitHub** : une GitHub App dédiée « Vigie », installée sur les seuls dépôts suivis, permissions *lecture* sur contents, pull requests, issues, checks. La clé privée vit dans les secrets du Worker, jamais dans le dépôt ni dans l'app.
- **Écriture vers le stockage par le pilote** : un jeton Cloudflare limité à ce KV/D1, rangé dans les secrets de l'environnement du pilote.
- **Ordres** : chaque ordre a un type parmi une liste fermée, un identifiant unique, une date d'expiration plus longue que l'écart entre deux passages du pilote (3 h, D10, et les ordres déposés la nuit attendent le passage de 8 h ; calcul dans [`api-ordres.md`](./api-ordres.md) § 5) ; le pilote ignore tout ordre expiré, inconnu ou en double. Une consigne libre est transmise comme texte, jamais exécutée.
- **Aucun secret à l'écran** : la règle actuelle (« jamais de clé ni de jeton affiché ») reste ; le blocage « clé API » dit toujours où poser la clé, pas la clé.
- **Données personnelles dans l'instantané** (décision de Gabin du 27/11/2026, revue de sécurité de `GabinSMD/homelab-config#119`, point 5) : en plus des secrets, ni adresse e-mail ni numéro de téléphone (formats français, `+33`/`0033`, internationaux en `+`) : le pilote les remplace par « [retiré] » en écrivant, et son script refuse tout l'instantané s'il en reste un. Le Worker les retire aussi en seconde ligne. Détail dans [`instantane-sessions.md`](./instantane-sessions.md#ce-que-le-pilote-garantit).
- **Journal** : chaque ordre et chaque fusion sont gardés dans D1 (qui, quoi, quand, résultat).

## 6. Coûts : point ouvert

**Vérifié le 24/11/2026 : hypothèse nuancée.** La documentation officielle dit seulement qu'une session cloud « compte dans les limites de ton forfait » et qu'il n'y a pas de facturation séparée de la VM : pas de coût par session côté produit. Côté outils, un indice disait que `get_session` (`claude-code-remote`) renvoie `external_metadata.usage.cost_usd`. Sur la session qui a codé cette étape, `get_session` renvoie bien `external_metadata` (modèle, jetons de contexte, limites de débit…) mais **sans** champ `usage` ni `cost_usd` : le champ n'a pas été observé. Il peut n'exister que pour certaines sessions ou après un tour terminé ; **le pilote doit le vérifier sur ses propres lectures** avant de s'y fier.

**Observé le 27/11/2026** : `get_session` sur la session du pilote renvoie bien `external_metadata.usage.cost_usd` (un nombre en dollars, cumulé sur la session). Le champ existe donc, au moins pour une session qui a déjà fait plusieurs tours ; il peut manquer sur d'autres. Le pilote le recopie dans `costUsd` quand il est présent et l'omet sinon (jamais `null`). Les coûts restent masqués en V1 (D7). L'instantané prévoit donc un `costUsd` facultatif (voir `docs/instantane-sessions.md`), ignoré par l'écran. Trois pistes, de la plus simple à la plus juste :
1. masquer l'onglet Coût et les jauges tant qu'aucune source fiable n'existe ;
2. une estimation (durée ou tours de session × forfait) clairement marquée « estimé » ;
3. les chiffres de la console d'utilisation, s'il existe une API accessible à ton compte.

Recommandation : **1** pour la première version. Les plafonds de **sessions par jour** restent, eux, appliqués par le pilote.

## 7. Découpage en étapes

1. **Lecture seule** : config des projets, Worker + GitHub App (PR, CI, issues), instantané des sessions écrit par le pilote, Cloudflare Access. Les boutons d'action restent désactivés avec « Bientôt ».
2. **Ordres sans risque** : consigne, réponse oui/non, validation de livrable, reprise : via la file.
3. **Lancement de sessions** : via la file, plafond du jour vérifié par le pilote *et* par le Worker.
4. **Fusion** depuis Vigie, puis fusion automatique par projet (garde-fous : pas brouillon, CI verte, branche principale).

Chaque étape fait l'objet d'une issue et d'une PR séparées.

*Validé le 26/11/2026 (issue #18)* : l'étape 2 commence par les décisions en attente de ta réponse (format `decision`, source issues et PR dans le Worker, carte généralisée, ordre `repondre`). Spécification et découpage en lots : [`specs/en-attente-de-reponse.md`](./specs/en-attente-de-reponse.md).

## 8. Décisions

| # | Décision | Choix | Statut |
| --- | --- | --- | --- |
| D1 | Hébergement | Cloudflare (un Worker qui sert l'app et l'API + KV/D1 ; plus de Pages depuis #15) | Validé |
| D2 | Connexion à l'app | Cloudflare Access, ta seule adresse | Validé |
| D3 | Accès GitHub | GitHub App « Vigie », lecture seule, dépôts suivis seulement | Validé |
| D4 | Qui fusionne | Étape 4 seulement ; d'ici là, le bouton ouvre la PR sur GitHub | Validé |
| D5 | Passer par le pilote pour les sessions | Oui (aucun jeton Claude hors du pilote) | Validé |
| D6 | Fréquence de l'instantané | À chaque passage du pilote (toutes les heures, de 8 h à 21 h, heure de Paris). Révisé le 25/11/2026 : une tâche programmée ne peut pas tourner plus d'une fois par heure | Validé |
| D7 | Coûts | Masqués en V1 | Validé |
| D8 | Projets suivis au départ | `SIMOND-ANCE-BROS/ecole-saas`, `SIMOND-ANCE-BROS/FFD-Connect`, `GabinSMD/treizero`, `GabinSMD/StreamBox`, `GabinSMD/Vigie`, `GabinSMD/souhaits`, `GabinSMD/waterline`, `DentiSync/dentisync` | Validé |
| D9 | Nom de domaine | Sous-domaine `vigie.` d'un domaine perso géré chez Cloudflare (domaine exact à préciser au déploiement) | Validé |
| D16 | Consigne libre depuis Vigie (#94, lot 4 de #20) | Ordre `consigne` seul branché ; relancer, lancer, fusionner et régler restent pour plus tard. Ce qu'elle peut et ne peut pas faire : [§ 9](#9-ce-que-la-consigne-peut-et-ne-peut-pas-faire-d16) | Validé le 07/12/2026 |

Conséquence de D8 : les dépôts sont répartis sur trois comptes GitHub (`GabinSMD`, `SIMOND-ANCE-BROS`, `DentiSync`). La GitHub App « Vigie » devra être installée sur chacun, limitée aux dépôts listés ; le Worker garde un identifiant d'installation par compte.

Les deux hypothèses « à vérifier » l'ont été le 24/11/2026 (§ 2 et § 6) : aucune ne change l'architecture. Le champ `cost_usd` de `get_session`, seule inconnue restante, a été observé le 27/11/2026 (§ 6).

## 9. Ce que la consigne peut et ne peut pas faire (D16)

Décidé le 07/12/2026 (issue #94). Une consigne est un texte libre que tu envoies depuis la fiche d'une session.

**Elle peut :**

- partir vers une session **présente dans l'instantané courant**, du même projet, ni terminée ni déconnectée (le Worker la cherche dans l'instantané ; la cible n'est jamais prise dans la requête) ;
- contenir 1000 caractères au plus, sur plusieurs lignes ;
- arriver à la session telle quelle, précédée de la phrase fixe « Consigne de Gabin envoyée depuis Vigie : », par le relais de penny (dans la minute) ou par le pilote (à son passage suivant) ;
- être suivie sur la fiche : envoyée, en cours de transmission, transmise, refusée (avec la raison) ou expirée. Le journal D1 garde qui, quand et chaque changement d'état.

**Elle ne peut pas :**

- viser une session absente de l'instantané, d'un autre projet, terminée ou déconnectée (404 ou 422, rien n'est créé) ;
- contenir un secret, une adresse e-mail, un numéro de téléphone, un caractère de contrôle ou un caractère invisible (espaces de largeur nulle, caractères de format, « tags » Unicode qui cachent une phrase lue par le modèle mais pas par toi) : 422, rien n'est créé ni journalisé ; le relais et le pilote refont la vérification avant l'envoi ;
- être rejouée : une consigne `fait` ne repasse jamais à `pris` ; la même consigne pour la même session moins d'une minute après la précédente est refusée (409) ; une consigne expirée (D10) n'est jamais transmise ;
- être exécutée ou interprétée par le pilote : il la transmet, il n'en fait rien d'autre. Elle n'est jamais un argument de commande (elle passe sur l'entrée standard) et n'est jamais écrite dans le journal du relais, du pilote ni dans `journal` ;
- changer les droits d'une session : la session qui la reçoit garde les siens. Elle ne peut toujours pas fusionner (règle du harness), et une consigne ne contourne pas la barrière de revue : « fusionne » reste refusé comme si tu l'avais tapé dans la session ;
- relancer une session, en lancer une, fusionner une PR ou changer un réglage : ces actions restent « Bientôt ».

La phrase fixe « Consigne de Gabin envoyée depuis Vigie : » est une **étiquette, pas une frontière de confiance** : rien n'empêche le texte de contenir lui-même une fausse phrase fixe ou un faux gabarit `[Vigie] Réponse de Gabin…`. Ce n'est pas une élévation de droits (seule ton adresse peut déposer, et la session reçoit tout le texte comme un seul message), mais une session ne doit pas croire un ordre parce qu'il porte cette phrase.

Une consigne prise par le pilote puis abandonnée (2 h sans `fait` ni `refuse`) s'affiche « Refusée » avec « Le pilote l'a prise sans la terminer : elle a peut-être été transmise. Vérifie la session avant de la renvoyer. » : la renvoyer pourrait la faire lire deux fois.
