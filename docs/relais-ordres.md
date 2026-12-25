# Relais des ordres : tes réponses et tes consignes en une minute

> L'app n'envoie plus d'ordre depuis sa refonte autour des projets Claude. La file reste en place côté Worker pour le pilote.

Statut : **installé sur penny**, il passe chaque minute (constaté le 24/12/2026). Refs #38.

## Pourquoi

Le pilote ne passe qu'une fois par heure (D6) : une tâche programmée ne peut pas tourner plus souvent. Une réponse donnée dans Vigie attendait donc jusqu'à une heure, et toute la nuit après 21 h.

Transmettre une réponse au gabarit fixe ne demande aucun modèle. Le relais est un script Node, lancé chaque minute par un minuteur de penny, **sans session Claude** : il lit la file, et envoie la réponse à la session avec la CLI (`claude -p --cloud <session>`). Quand la file est vide, il ne coûte qu'une requête au Worker.

Ce qui ne change pas : l'état des sessions affiché dans Vigie vient toujours de l'instantané horaire du pilote.

## Ce qu'il fait à chaque passage

1. `GET /api/ordres?status=en_attente` (mêmes identifiants que le pilote, [`api-ordres.md`](./api-ordres.md) § 2). Si le Worker ne répond pas en 15 s, ou si le réseau coupe, il réessaie une fois après 3 s (au pire 33 s, sous la minute du minuteur). Une réponse d'erreur (4xx, 5xx) n'est pas retentée. Les `PATCH` ne sont jamais retentés : si le Worker avait appliqué le premier, le second reviendrait en 409 et l'ordre resterait `pris` sans être transmis.
2. Il ne retient que les ordres `repondre` et `consigne` dont la cible est une **session**. Les cibles `issue`, `pr` et `dependabot` restent `en_attente` pour le pilote. Une consigne doit viser la même session dans `sessionId` et dans `target`.
3. Pour chacun : `PATCH {status: "pris"}`. Sur 409 (expiré, voir D10 dans [`api-ordres.md`](./api-ordres.md) § 5 ; remplacé ; ou déjà pris par le pilote), il passe au suivant.
4. Il repasse `looksLikeSecret` sur le texte. S'il ressemble à un secret : `refuse`, « Ressemble à un secret », rien n'est envoyé.
5. Il envoie le gabarit fixe du § 4.4 de la [spécification](./specs/en-attente-de-reponse.md) sur l'entrée standard de la CLI. Le texte n'est jamais un argument de commande, et une suite de tirets ne peut pas fermer le bloc.
6. Puis il note le résultat :

| Ce qui se passe | Résultat écrit |
| --- | --- |
| La session a reçu le message | `fait`, « Transmis à la session » |
| Session archivée ou introuvable, issue liée | commentaire sur l'issue avec `gh`, puis `fait`, « Posé sur l'issue #n » |
| Session fermée, aucune issue liée | `refuse`, « Session fermée, aucune issue liée » |
| Session fermée, commentaire impossible (`gh` absent ou refusé) | `refuse`, « Session fermée, et le commentaire sur l'issue #n a échoué » |
| Autre panne d'envoi (réseau, CLI déconnectée) | `refuse`, « Le relais de penny n'a pas pu l'envoyer : réponds à nouveau » |

Une réponse n'est jamais perdue en silence : une carte « Refusée » garde ton choix pour que tu le renvoies.

### Consignes (#94)

Après le `PATCH {status: "pris"}` :

1. Il revérifie le texte comme le Worker (`src/data/consigne.ts`) : vide, plus de 1000 caractères, caractère de contrôle, secret, e-mail ou téléphone → `refuse`, rien n'est envoyé.
2. Il envoie sur l'entrée standard de la CLI **exactement** `Consigne de Gabin envoyée depuis Vigie : ` suivi du texte. Rien n'est reformulé ni ajouté.
3. Il note le résultat :

| Ce qui se passe | Résultat écrit |
| --- | --- |
| La session a reçu le message | `fait`, « Transmis à la session » |
| Session archivée ou introuvable | `refuse`, « Session archivée ou introuvable » (jamais de commentaire sur une issue) |
| Texte refusé à la seconde vérification | `refuse`, « Consigne refusée par le relais : texte vide, trop long, invisible ou sensible » |
| Autre panne d'envoi | `refuse`, « Le relais de penny n'a pas pu l'envoyer : renvoie-la » |

Le relais ne lit pas les tags des sessions : il s'appuie sur le Worker, qui n'accepte une consigne que pour une session de l'instantané du pilote (donc suivie par lui), et sur la CLI, qui refuse une session archivée. Le pilote, lui, vérifie en plus le tag `pilote` ou le suivi dans son état ([`api-ordres.md`](./api-ordres.md) § 7).

Si la CLI `claude` est introuvable, le relais s'arrête **avant** de prendre quoi que ce soit : les ordres attendent le pilote.

Le relais et le pilote peuvent tourner en même temps : le premier `PATCH pris` gagne, l'autre reçoit 409.

Le journal du relais contient l'identifiant de l'ordre et ce qui en a été fait. Jamais le texte, jamais un jeton.

## Installer sur penny

Il faut :

- Node 22.18 ou plus récent (le script lit `src/data/secrets.ts` directement) ;
- la CLI `claude` connectée à ton compte claude.ai (`claude auth login`), pour l'utilisateur qui lance le service ;
- `gh` connecté avec le droit de commenter, pour le repli sur l'issue (facultatif : sans lui, une réponse à une session fermée est refusée) ;
- une copie de ce dépôt, par exemple `/mnt/ssd/claude-work/Vigie` (le script n'a aucune dépendance : pas de `npm install`).

### 1. Les identifiants

Ce sont ceux du pilote (`npm run mise-en-route -- --from ordres` les affiche une fois). Pose-les dans un fichier lisible par toi seul :

```sh
install -m 600 /dev/null /mnt/ssd/claude-work/pilote-cloud/vigie-relais.env
```

```sh
# /mnt/ssd/claude-work/pilote-cloud/vigie-relais.env
VIGIE_URL=https://vigie.<ton-domaine>
CF_ACCESS_CLIENT_ID=<Client ID du jeton de service>
CF_ACCESS_CLIENT_SECRET=<Client Secret>
VIGIE_PILOT_TOKEN=<PILOT_TOKEN>
```

### 2. Essayer à la main

```sh
cd /mnt/ssd/claude-work/Vigie
set -a; . /mnt/ssd/claude-work/pilote-cloud/vigie-relais.env; set +a
node scripts/relais-ordres.mjs --dry-run
```

`--dry-run` lit la file et dit ce qu'il transmettrait, sans rien prendre ni envoyer. Aucune ligne : la file est vide. « lecture de la file refusée (401) » : un des trois identifiants est faux.

### 3. Le minuteur

Remplace `<toi>` par ton utilisateur sur penny.

```ini
# /etc/systemd/system/vigie-relais.service
[Unit]
Description=Vigie : relais des ordres vers les sessions cloud
After=network-online.target

[Service]
Type=oneshot
User=<toi>
WorkingDirectory=/mnt/ssd/claude-work/Vigie
EnvironmentFile=/mnt/ssd/claude-work/pilote-cloud/vigie-relais.env
ExecStart=/usr/bin/node scripts/relais-ordres.mjs
TimeoutStartSec=300
```

```ini
# /etc/systemd/system/vigie-relais.timer
[Unit]
Description=Vigie : relais des ordres, chaque minute

[Timer]
OnCalendar=*:*:00
AccuracySec=5s

[Install]
WantedBy=timers.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now vigie-relais.timer
journalctl -u vigie-relais.service -f
```

Un service `oneshot` ne se lance pas deux fois à la fois : un passage long retarde le suivant. Si `claude` ou `gh` ne sont pas dans le `PATH` du service, ajoute `Environment=PATH=…` ou `Environment=CLAUDE_BIN=/chemin/vers/claude`.

### 4. Vérifier

Réponds à une décision dans Vigie : dans la minute, le journal montre `ord_… : transmis à la session`, la carte passe à « Répondu », et le message `[Vigie] Réponse de Gabin…` apparaît dans la session.

Envoie une consigne depuis la fiche d'une session en cours : dans la minute, le journal montre `ord_… : consigne transmise à la session`, la fiche affiche « Transmise », et le message `Consigne de Gabin envoyée depuis Vigie : …` apparaît dans la session.

## Arrêter

`sudo systemctl disable --now vigie-relais.timer`. Les réponses repassent alors par le pilote, à son rythme.

## Mettre à jour

`git pull` dans la copie du dépôt. Le passage suivant utilise le nouveau code.
