import type { SessionSnapshot } from './snapshot';

/** Réponses du Worker. Types partagés entre `worker/` et l'app. */

export type CiState = 'success' | 'failure' | 'pending' | 'none';

export interface ApiCheck {
  name: string;
  state: CiState;
}

export interface ApiPullRequest {
  number: number;
  title: string;
  draft: boolean;
  url: string;
  baseRef: string;
  ci: CiState;
  checks: ApiCheck[];
  /** État de fusion calculé par GitHub ; absent pour un brouillon ou un état que Vigie ne connaît pas. */
  mergeState?: MergeState;
  /** Fil claude.ai qui a fait la PR, lu dans sa description. */
  threadUrl?: string;
}

/** `mergeable_state` de GitHub, en minuscules (`has_hooks` compte comme `clean`). */
export type MergeState = 'clean' | 'blocked' | 'dirty' | 'behind' | 'unstable' | 'unknown';

export interface ApiIssue {
  number: number;
  title: string;
  url: string;
  /** Colonne « Status » du tableau GitHub Projects, telle quelle. Absente : hors tableau, ou tableau illisible. */
  state?: string;
  /** Place de la colonne dans le tableau, pour trier. */
  stateRank?: number;
}

/** Projet Claude : regroupe plusieurs dépôts (base privée du Worker, docs/espaces.md). */
export interface ApiSpace {
  id: string;
  name: string;
  /** Adresse du projet dans claude.ai. */
  url?: string;
}

export interface ApiProject {
  id: string;
  /** `ApiSpace.id` ; absent si le dépôt n'est pas rangé. */
  spaceId?: string;
  owner: string;
  repo: string;
  name: string;
  url: string;
  defaultBranch: string | null;
  pullRequests: ApiPullRequest[];
  /** 100 au plus, les plus récentes. */
  issues: ApiIssue[];
  /** Nombre total d'issues ouvertes. */
  issueCount?: number;
  /** Dépôt d'un compte personnel : GitHub ne laisse aucune application lire ses tableaux. */
  personal?: boolean;
  /** GitHub a refusé l'état des issues à une organisation : le droit « Projects » n'y est pas accepté. */
  statesRefused?: boolean;
  /** Dépôt ajouté depuis Vigie, donc absent de `config/projets.json` : il peut être retiré. */
  removable?: boolean;
  /** Présent si la lecture GitHub de ce dépôt a échoué ; les listes sont alors vides. */
  error?: string;
}

export interface ProjetsResponse {
  generatedAt: string;
  projects: ApiProject[];
  /** Dans l'ordre d'affichage. Vide tant que rien n'est rangé. */
  spaces?: ApiSpace[];
}

/**
 * Corps de `POST /api/rangement` (docs/espaces.md) : une seule modification du rangement par requête.
 * `spaceId: null` sort le dépôt de tout projet Claude.
 */
export type RangementRequest =
  /** Sans `id` : crée le projet. `url` vide : pas d'adresse. */
  | { action: 'enregistrer-projet'; id?: string; name: string; url: string }
  | { action: 'supprimer-projet'; id: string }
  /** `repo` : « compte/depot » ou l'adresse GitHub du dépôt. */
  | { action: 'ajouter-depot'; repo: string; spaceId: string | null }
  | { action: 'deplacer-depot'; id: string; spaceId: string | null }
  | { action: 'retirer-depot'; id: string };

/** Réponse de `POST /api/rangement` : identifiant du projet ou du dépôt touché. */
export interface RangementResponse {
  id: string;
}

/** Réponse de `GET /api/alertes` (docs/alertes.md). */
export interface AlertesResponse {
  /** Clé VAPID publique, à donner à `PushManager.subscribe`. */
  publicKey: string;
  /** Dernier passage du Worker, ISO 8601 ; null s'il n'est encore jamais passé. */
  checkedAt: string | null;
}

/** Corps de `POST /api/alertes`. `activer` enregistre l'appareil et lui envoie un essai. */
export type AlertesRequest =
  | { action: 'activer'; device: { endpoint: string; p256dh: string; auth: string } }
  | { action: 'desactiver'; endpoint: string };

export interface SessionsResponse {
  /** Date de l'instantané, ou null si le pilote n'a encore rien écrit. */
  snapshotAt: string | null;
  snapshot: SessionSnapshot | null;
}

/* --- Décisions en attente de ta réponse (docs/specs/en-attente-de-reponse.md § 2) --- */

/** `choix` : trancher entre des options ; `action` : faire quelque chose hors de Vigie ; `validation` : accepter un livrable. */
export type DecisionKind = 'choix' | 'action' | 'validation';

/** Domaine de la décision. Plusieurs domaines : le plus sensible, dans cet ordre. */
export type DecisionTopic = 'securite' | 'argent' | 'donnees' | 'legal' | 'produit' | 'technique';

/** Champ texte libre de la réponse. */
export type DecisionFreeText = 'non' | 'facultatif' | 'obligatoire';

export interface DecisionOption {
  /** `[a-z0-9-]{1,20}`. */
  id: string;
  /** 60 caractères au plus. */
  label: string;
  /** 100 caractères au plus (coût, délai, risque). */
  detail?: string;
}

/** `PR #n` ou `issue #n`, dans le dépôt du projet. */
export interface DecisionLink {
  kind: 'pr' | 'issue';
  number: number;
}

/** Qui demande, donc où va la réponse. */
export type DecisionAskedBy =
  | { kind: 'session'; id: string }
  | { kind: 'issue'; number: number }
  | { kind: 'pr'; number: number };

/** Où la décision a été lue. */
export type DecisionSource = 'session' | 'issue' | 'pr' | 'dependabot';

/**
 * Ce qu'écrit l'agent dans un bloc `decision`, une fois lu et vérifié
 * (`parseDecisionBlocks` dans `src/data/decision.ts`). Valeurs par défaut appliquées ;
 * `options` est vide quand le bloc n'en donne pas (oui/non implicite).
 */
export interface DecisionBlock {
  /** `[a-z0-9-]{3,60}`, unique dans le projet, ex. `1039-critere-reprise`. */
  id: string;
  kind: DecisionKind;
  /** 140 caractères au plus. */
  question: string;
  /** 1 ou 2 lignes de 160 caractères au plus. */
  context: string[];
  /** 0 (oui/non implicite) ou 2 à 5 options. */
  options: DecisionOption[];
  /** Option recommandée par l'agent, jamais calculée par Vigie ni par le pilote. */
  recommended?: string;
  reversible: boolean;
  topic: DecisionTopic;
  freeText: DecisionFreeText;
  blocking: boolean;
  links: DecisionLink[];
}

/** Cycle de vie d'un ordre (§ 4.1) : `en_attente` → `pris` → `fait` | `refuse`, ou `expire` s'il n'est pas pris à temps. */
export type OrdreStatus = 'en_attente' | 'pris' | 'fait' | 'refuse' | 'expire';

/** État de l'ordre `repondre` le plus récent qui répond à la décision (§ 4.1), joint par `GET /api/decisions`. */
export interface DecisionAnswer {
  /** Identifiant de l'ordre, généré par le Worker. */
  id?: string;
  status: OrdreStatus;
  optionId: string;
  text?: string;
  /** ISO 8601 UTC. */
  createdAt: string;
  /** ISO 8601 UTC : au-delà, le pilote ne prend plus l'ordre (D10). */
  expiresAt: string;
  /** ISO 8601 UTC : moment où le pilote a transmis la réponse. */
  doneAt?: string;
  /** « Transmis à la session », « Posé sur l'issue #1020 ». */
  result?: string;
  /** Raison d'un refus ou d'une expiration. */
  reason?: string;
}

/**
 * Forme normalisée d'une décision, quelle que soit sa source (§ 2.4), partagée par le Worker et l'app.
 * `options` est toujours rempli : les options implicites `oui`/`non` sont dépliées.
 */
export interface Decision extends DecisionBlock {
  projectId: string;
  /** ISO 8601 UTC : première fois que la décision a été vue. */
  askedAt: string;
  askedBy: DecisionAskedBy;
  source: DecisionSource;
  answer?: DecisionAnswer;
}

/** Réponse de `GET /api/decisions` (§ 5.2) : décisions des issues, des PR, de Dependabot et de l'instantané, dédupliquées. */
export interface DecisionsResponse {
  generatedAt: string;
  /** Date de l'instantané dont viennent les questions des sessions ; null s'il manque ou est illisible. */
  snapshotAt: string | null;
  /** Bloquantes d'abord, puis de la plus ancienne à la plus récente. Clé unique : `(projectId, id)`. */
  decisions: Decision[];
  /** Projets dont la lecture GitHub a échoué : leurs décisions d'issues et de PR manquent. */
  errors: { projectId: string; error: string }[];
}

/* --- Ordres (docs/specs/en-attente-de-reponse.md § 4, docs/api-ordres.md) --- */

/** Liste fermée des types d'ordres : `repondre` (lot 4 de #22) et `consigne` (#94). */
export const ORDRE_TYPES = ['repondre', 'consigne'] as const;
export type OrdreType = (typeof ORDRE_TYPES)[number];

/** Où le pilote transmet l'ordre : recopié par le Worker depuis la décision ou l'instantané, jamais pris dans la requête. */
export type OrdreTarget =
  | { kind: 'session'; id: string; fallbackIssue?: number }
  | { kind: 'issue'; number: number }
  | { kind: 'pr'; number: number }
  | { kind: 'dependabot'; number: number };

/** Champs communs à tous les ordres, tels que le Worker les stocke dans D1 et les donne au pilote. */
interface OrdreBase {
  id: string;
  /** ISO 8601 UTC. */
  createdAt: string;
  /** ISO 8601 UTC (D10). */
  expiresAt: string;
  /** Qui a envoyé : l'étiquette fixe `gabin` (seule l'adresse autorisée peut envoyer ; elle reste dans le journal). */
  by: string;
  projectId: string;
  target: OrdreTarget;
  status: OrdreStatus;
  /** ISO 8601 UTC : moment où le pilote l'a pris. */
  takenAt?: string;
  doneAt?: string;
  result?: string;
  reason?: string;
}

/** Réponse à une décision. */
export interface OrdreRepondre extends OrdreBase {
  type: 'repondre';
  decisionId: string;
  /** Question de la décision au moment de la réponse, pour le gabarit du pilote. */
  question: string;
  optionId: string;
  /** Libellé de l'option au moment de la réponse. */
  optionLabel: string;
  /** Texte brut de Gabin : une donnée, jamais une commande. */
  text?: string;
}

/**
 * Consigne libre pour une session de l'instantané (#94). `target` vaut toujours `{kind: 'session', id: sessionId}`.
 * Le pilote la transmet telle quelle, précédée de `CONSIGNE_PREFIX` (`src/data/consigne.ts`), sans l'exécuter.
 */
export interface OrdreConsigne extends OrdreBase {
  type: 'consigne';
  sessionId: string;
  /** 1000 caractères au plus, sans secret, sans e-mail ni téléphone, sans caractère de contrôle. */
  text: string;
}

/** Ordre tel que le Worker le stocke dans D1 et le donne au pilote. */
export type Ordre = OrdreRepondre | OrdreConsigne;

/** Corps de `POST /api/ordres` pour une réponse. `target`, la question et les options sont relus par le Worker. */
export interface RepondreRequest {
  type: 'repondre';
  projectId: string;
  decisionId: string;
  optionId: string;
  text?: string;
}

/** Corps de `POST /api/ordres` pour une consigne. La session doit être dans l'instantané courant. */
export interface ConsigneRequest {
  type: 'consigne';
  projectId: string;
  sessionId: string;
  text: string;
}

export type OrdreRequest = RepondreRequest | ConsigneRequest;

/** Consigne telle que l'app l'affiche sur la fiche de la session (`GET /api/consignes`). */
export interface ConsigneState {
  id: string;
  projectId: string;
  sessionId: string;
  text: string;
  status: OrdreStatus;
  createdAt: string;
  expiresAt: string;
  takenAt?: string;
  doneAt?: string;
  result?: string;
  reason?: string;
}

/** Réponse de `GET /api/consignes?sessionId=…` (app) : de la plus récente à la plus ancienne. */
export interface ConsignesResponse {
  generatedAt: string;
  consignes: ConsigneState[];
}

/** Réponse de `POST /api/ordres` (201) et de `PATCH /api/ordres/:id` (200). */
export interface OrdreResponse {
  ordre: Ordre;
}

/** Réponse de `GET /api/ordres` (pilote). */
export interface OrdresResponse {
  generatedAt: string;
  ordres: Ordre[];
}

/** Corps de `PATCH /api/ordres/:id` (pilote). */
export type OrdreUpdate = { status: 'pris' } | { status: 'fait'; result: string } | { status: 'refuse'; reason: string };

/** Erreur de l'API : `error` est un code stable, `message` est à afficher tel quel (tutoiement). */
export interface ApiError {
  error: string;
  message?: string;
  /** 409 de `POST /api/ordres` : la réponse déjà prise (`pris`) ou transmise (`fait`) qui bloque le nouvel envoi. */
  answer?: DecisionAnswer;
}
