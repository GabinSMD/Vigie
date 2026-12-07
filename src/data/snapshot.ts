import type { DecisionFreeText, DecisionKind, DecisionLink, DecisionOption, DecisionTopic } from './api';
import { looksLikeSecret } from './secrets';
import type { EventKind, Status } from './types';

/**
 * Instantané des sessions, écrit par le pilote dans KV (clé `snapshot`, voir docs/instantane-sessions.md).
 * Les dates sont en ISO 8601 UTC : c'est l'app qui les transforme en « il y a 40 min ».
 * Aucun coût affiché en V1 (D7) ; `costUsd` est facultatif et ignoré par l'écran.
 */
export const SNAPSHOT_VERSION = 1;

export interface SnapshotEvent {
  kind: EventKind;
  title: string;
  /** ISO 8601 UTC. */
  at: string;
}

/**
 * Question posée par une session. Les trois premiers champs sont ceux de la v1 ; les suivants,
 * tous facultatifs, viennent d'un bloc `decision` (docs/specs/en-attente-de-reponse.md § 2.3).
 * Une question sans `options` reste une question oui/non.
 */
export interface SnapshotQuestion {
  id: string;
  /** La question (champ `question` du bloc). */
  title: string;
  /** Complément affiché sous la question : première ligne du contexte, ou « en brouillon ». */
  detail: string;
  /** PR concernée, ex. « #204 » ; sinon la première issue liée ; vide si aucun lien. */
  prRef: string;
  // --- Champs ajoutés, tous facultatifs ---
  kind?: DecisionKind;
  /** 1 ou 2 lignes. */
  context?: string[];
  /** 2 à 5 options. Absent : oui/non. */
  options?: DecisionOption[];
  /** Id d'une option (ou `oui`/`non` sans options). */
  recommended?: string;
  reversible?: boolean;
  topic?: DecisionTopic;
  freeText?: DecisionFreeText;
  links?: DecisionLink[];
  blocking?: boolean;
  /** ISO 8601 UTC. */
  askedAt?: string;
}

export interface SnapshotDeliverable {
  id: string;
  title: string;
}

export interface SnapshotSession {
  id: string;
  /** Identifiant de projet de config/projets.json. */
  projectId: string;
  role: string;
  /** Issue liée, ex. « #450 ». */
  ref?: string;
  title: string;
  status: Status;
  statusLabel: string;
  line: string;
  summary: string;
  /** Ce que la session attend de toi ; présent seulement si elle attend. */
  waitingFor?: string;
  /** Du plus récent au plus ancien. */
  events: SnapshotEvent[];
  /** PR liée, ex. « #466 ». */
  linkedPr?: string;
  /** Présent si la session ne répond plus. */
  disconnected?: { lastSeen: string };
  /** Facultatif : coût en dollars lu par le pilote. Non affiché en V1. */
  costUsd?: number;
  questions?: SnapshotQuestion[];
  deliverables?: SnapshotDeliverable[];
}

/** Qui s'occupe d'une PR à la place de Gabin : le pilote, ou personne parce que Gabin a décidé d'attendre. */
export type PullRequestHandler = 'pilote' | 'attente';
export const PULL_REQUEST_HANDLERS: readonly PullRequestHandler[] = ['pilote', 'attente'];
/** Longueur maximale de `reason`, en caractères. */
export const HANDLED_REASON_MAX = 120;

/**
 * PR ouverte dont Gabin n'a pas à s'occuper (issue #93) : elle sort de « À valider ».
 * Écrite par le pilote ; facultative.
 */
export interface SnapshotPullRequest {
  /** Dépôt GitHub `owner/nom`, ex. « GabinSMD/souhaits » (casse indifférente). */
  repo: string;
  number: number;
  handledBy: PullRequestHandler;
  /** Texte court déjà rédigé pour Gabin, 120 caractères au plus. */
  reason: string;
}

export interface SessionSnapshot {
  version: typeof SNAPSHOT_VERSION;
  /** ISO 8601 UTC : moment où le pilote a écrit l'instantané. */
  generatedAt: string;
  sessions: SnapshotSession[];
  /** Facultatif : PR prises en charge par le pilote ou mises en attente par Gabin. */
  pullRequests?: SnapshotPullRequest[];
}

const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

/** Entrée de `pullRequests[]` bien formée, ou null. Une raison qui ressemble à un secret est refusée. */
function validPullRequest(value: unknown): SnapshotPullRequest | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const { repo, number, handledBy, reason } = value as Record<string, unknown>;
  if (typeof repo !== 'string' || !REPO.test(repo)) return null;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1) return null;
  if (typeof handledBy !== 'string' || !(PULL_REQUEST_HANDLERS as readonly string[]).includes(handledBy)) return null;
  if (typeof reason !== 'string' || reason.trim() === '' || [...reason].length > HANDLED_REASON_MAX) return null;
  if (looksLikeSecret(reason)) return null;
  return { repo, number, handledBy: handledBy as PullRequestHandler, reason };
}

/**
 * Garde seulement les entrées valides de `pullRequests` (types, longueurs, valeurs de `handledBy`,
 * filtre des secrets) ; une entrée en double (même dépôt et numéro) est ignorée.
 * Un champ absent reste absent ; un champ qui n'est pas une liste est retiré. Le reste de l'instantané n'est pas touché.
 */
export function sanitizeSnapshotPullRequests(snapshot: SessionSnapshot): { snapshot: SessionSnapshot; dropped: number } {
  const raw = (snapshot as { pullRequests?: unknown }).pullRequests;
  if (raw === undefined) return { snapshot, dropped: 0 };
  const rest: SessionSnapshot = { ...snapshot };
  delete rest.pullRequests;
  if (!Array.isArray(raw)) return { snapshot: rest, dropped: 1 };
  const kept: SnapshotPullRequest[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const ok = validPullRequest(entry);
    const key = ok && `${ok.repo.toLowerCase()}#${ok.number}`;
    if (!ok || !key || seen.has(key)) continue;
    seen.add(key);
    kept.push(ok);
  }
  return { snapshot: { ...rest, pullRequests: kept }, dropped: raw.length - kept.length };
}
