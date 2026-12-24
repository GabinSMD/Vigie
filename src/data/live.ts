import { relativeFr } from '../lib/format';
import type { ApiIssue, ApiProject, ApiPullRequest, Decision, MergeState, DecisionsResponse, ProjetsResponse, SessionsResponse } from './api';
import { IMPLICIT_OPTIONS } from './decision';
import { toDecisionItem } from './decisionState';
import type { SnapshotDeliverable, SnapshotQuestion, SnapshotSession } from './snapshot';
import type { ActionItem, HandledPr, Project, PullRequest, Session, Space, Status } from './types';

/** Ensemble de données que lit l'app, venu de `mock.ts` ou de l'API. */
export interface DataSet {
  mode: 'mock' | 'live';
  projects: Project[];
  /** Projets Claude, dans l'ordre d'affichage. Absent ou vide : les dépôts s'affichent sans regroupement. */
  spaces?: Space[];
  sessions: Session[];
  pullRequests: PullRequest[];
  actionItems: ActionItem[];
  /** PR hors de « À valider » : le pilote s'en occupe ou Gabin a décidé d'attendre. Vide sans `pullRequests` dans l'instantané. */
  handledPrs: HandledPr[];
  /** Date ISO de l'instantané des sessions ; null en données fictives ou si le pilote n'a rien écrit. */
  snapshotAt: string | null;
  loading: boolean;
  error: string | null;
  /** Adresse de l'API en données réelles (`/` : même origine) : les réponses partent vers `POST /api/ordres`. */
  apiUrl?: string;
}

const prStatus = (pr: ApiPullRequest): { status: Status; label: string; line: string } => {
  if (pr.draft) return { status: 'neutre', label: 'Brouillon', line: 'En brouillon' };
  if (pr.ci === 'failure') return { status: 'bloque', label: 'CI en échec', line: 'CI en échec · pas en brouillon' };
  if (pr.ci === 'pending') return { status: 'attention', label: 'CI en cours', line: 'CI en cours · pas en brouillon' };
  if (pr.ci === 'success') return { status: 'ok', label: 'Prête', line: 'CI verte · pas en brouillon' };
  return { status: 'neutre', label: 'Sans CI', line: 'Aucune vérification · pas en brouillon' };
};

const checkLabel = { success: 'Réussie', failure: 'En échec', pending: 'En cours', none: 'Aucune' } as const;
const checkStatus = { success: 'ok', failure: 'bloque', pending: 'attention', none: 'neutre' } as const;

function mapPr(project: ApiProject, pr: ApiPullRequest, sessions: Session[], space?: Space): PullRequest {
  const number = `#${pr.number}`;
  const { status, label, line } = prStatus(pr);
  const guards: string[] = [];
  if (pr.ci === 'success') guards.push('CI verte');
  if (!pr.draft) guards.push('Pas en brouillon');
  if (project.defaultBranch && pr.baseRef === project.defaultBranch) guards.push('Branche principale');
  return {
    number,
    projectId: project.id,
    title: pr.title,
    status,
    statusLabel: label,
    line,
    summary: pr.draft ? 'PR en brouillon.' : 'PR ouverte sur GitHub. Ouvre-la pour lire le détail.',
    sessionRef: sessions.find((s) => s.linkedPr === number && s.projectId === project.id)?.id,
    checks: pr.checks.map((c) => ({ label: c.name, status: checkStatus[c.state], statusLabel: checkLabel[c.state] })),
    guards,
    draft: pr.draft,
    ...(pr.mergeState ? { mergeState: pr.mergeState } : {}),
    url: pr.url,
    ...(pr.threadUrl
      ? { thread: { url: pr.threadUrl, kind: 'fil' as const } }
      : space?.url
        ? { thread: { url: space.url, kind: 'projet' as const } }
        : {}),
  };
}

/**
 * Ce qui manque à une PR prête côté Vigie (CI verte, pas en brouillon) pour être fusionnée sur GitHub.
 * `blocked` couvre une approbation requise comme un check requis manquant : libellé générique.
 */
const READY_DETAIL = 'Prête à fusionner · pas en brouillon';
const MERGE_DETAIL: Partial<Record<MergeState, string>> = {
  blocked: 'Bloquée par une règle de la branche',
  dirty: 'Conflit avec la branche cible',
  behind: 'En retard sur la branche cible',
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

function projectLine(sessions: Session[], prs: PullRequest[], issues: string, error?: string): string {
  // Jamais le texte de l'erreur : il peut venir de Cloudflare ou de GitHub (en anglais, avec des adresses).
  if (error) return 'Lecture GitHub impossible, réessaie dans un instant.';
  const waiting = sessions.filter((s) => s.waitingFor).length;
  const parts = [
    plural(sessions.length, 'session', 'sessions'),
    plural(prs.length, 'PR ouverte', 'PR ouvertes'),
    issues,
  ];
  if (waiting) parts.push(`${waiting} attend ton avis`);
  return parts.join(' · ');
}

/** Issues dans l'ordre du tableau GitHub Projects ; celles sans état à la fin. L'ordre d'origine est gardé dans une colonne. */
const byState = (issues: ApiIssue[]): ApiIssue[] =>
  [...issues].sort((a, b) => (a.state ? (a.stateRank ?? 98) : 99) - (b.state ? (b.stateRank ?? 98) : 99));

/** « 35 issues ouvertes (2 En cours, 33 À faire) », ou le seul total si aucun état n'est connu. */
function issuesLine(p: ApiProject): string {
  const total = p.issueCount ?? p.issues.length;
  const counts = new Map<string, number>();
  for (const i of byState(p.issues)) if (i.state) counts.set(i.state, (counts.get(i.state) ?? 0) + 1);
  const known = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const detail = [...counts].map(([state, n]) => `${n} ${state}`);
  if (known > 0 && known < total) detail.push(`${total - known} sans état`);
  return plural(total, 'issue ouverte', 'issues ouvertes') + (detail.length ? ` (${detail.join(', ')})` : '');
}

const PR_REF = /^#([1-9][0-9]*)$/;

/**
 * Question de l'instantané lue directement, si `GET /api/decisions` n'a pas répondu.
 * Les valeurs manquantes suivent le § 2.1 ; en cas de doute, `reversible` vaut non.
 */
function fromSnapshotQuestion(q: SnapshotQuestion, s: SnapshotSession, askedAt: string): Decision {
  const pr = PR_REF.exec(q.prRef ?? '');
  return {
    id: q.id,
    projectId: s.projectId,
    kind: q.kind ?? 'choix',
    question: q.title,
    context: q.context ?? (q.detail ? [q.detail] : []),
    options: q.options?.length ? q.options : IMPLICIT_OPTIONS.map((o) => ({ ...o })),
    ...(q.recommended !== undefined ? { recommended: q.recommended } : {}),
    reversible: q.reversible ?? false,
    topic: q.topic ?? 'technique',
    freeText: q.freeText ?? 'facultatif',
    blocking: q.blocking ?? false,
    links: q.links ?? (pr ? [{ kind: 'pr', number: Number(pr[1]) }] : []),
    askedAt: q.askedAt ?? askedAt,
    askedBy: { kind: 'session', id: s.id },
    source: 'session',
  };
}

/** Livrable de l'instantané : une décision `validation` (« Valider » ou « Faire reprendre »). */
function fromDeliverable(d: SnapshotDeliverable, s: SnapshotSession, askedAt: string): Decision {
  return {
    id: d.id,
    projectId: s.projectId,
    kind: 'validation',
    question: d.title,
    context: [],
    options: IMPLICIT_OPTIONS.map((o) => ({ ...o })),
    reversible: true,
    topic: 'produit',
    freeText: 'non',
    blocking: false,
    links: [],
    askedAt,
    askedBy: { kind: 'session', id: s.id },
    source: 'session',
  };
}

/** Libellé par défaut d'une session dont l'instantané n'en donne pas. */
const sessionStatusLabel: Record<Status, string> = {
  ok: 'Terminée',
  attention: 'Attention',
  bloque: 'Bloquée',
  neutre: 'En cours',
};

/**
 * Transforme les réponses du Worker en données d'écran. Fonction pure : `now` sert aux « il y a … ».
 * `decisions` vient de `GET /api/decisions`, qui contient déjà les questions de l'instantané ;
 * s'il manque (`null`), les questions sont lues dans l'instantané.
 */
export function buildLiveData(
  projets: ProjetsResponse,
  sessionsResponse: SessionsResponse,
  now: Date = new Date(),
  decisions: DecisionsResponse | null = null,
): DataSet {
  const snap = sessionsResponse.snapshot;
  const sessions: Session[] = (snap?.sessions ?? []).map((s) => ({
    id: s.id,
    projectId: s.projectId,
    role: s.role,
    ref: s.ref,
    title: s.title,
    status: s.status,
    /* L'instantané n'est pas validé : un libellé vide ou absent reçoit celui de l'état. */
    statusLabel: s.statusLabel?.trim() || sessionStatusLabel[s.status] || sessionStatusLabel.neutre,
    line: s.line,
    summary: s.summary,
    waitingFor: s.waitingFor,
    events: s.events.map((e) => ({ kind: e.kind, title: e.title, when: relativeFr(e.at, now) })),
    linkedPr: s.linkedPr,
    disconnected: s.disconnected ? { lastSeen: relativeFr(s.disconnected.lastSeen, now) } : undefined,
  }));

  /* PR prises en charge (instantané `pullRequests`) : clé « owner/repo#numéro », en minuscules. */
  const handledEntries = new Map((snap?.pullRequests ?? []).map((e) => [`${e.repo.toLowerCase()}#${e.number}`, e]));
  const handledPrs: HandledPr[] = [];
  const handledIds = new Set<string>();

  const spaces: Space[] = projets.spaces ?? [];
  const pullRequests: PullRequest[] = [];
  const projects: Project[] = projets.projects.map((p) => {
    const own = sessions.filter((s) => s.projectId === p.id);
    const prs = p.pullRequests.map((pr) => mapPr(p, pr, sessions, spaces.find((s) => s.id === p.spaceId)));
    pullRequests.push(...prs);
    for (const pr of p.pullRequests) {
      const entry = handledEntries.get(`${p.owner.toLowerCase()}/${p.repo.toLowerCase()}#${pr.number}`);
      if (!entry) continue;
      const id = `pr-${p.id}-#${pr.number}`;
      handledIds.add(id);
      handledPrs.push({ id, projectId: p.id, prNumber: `#${pr.number}`, title: pr.title, handledBy: entry.handledBy, reason: entry.reason });
    }
    const blocked = p.error || own.some((s) => s.disconnected || s.status === 'bloque') || prs.some((pr) => pr.status === 'bloque');
    const attention = own.some((s) => s.waitingFor) || prs.some((pr) => (pr.status === 'ok' || pr.status === 'attention') && !handledIds.has(`pr-${p.id}-${pr.number}`));
    const status: Status = blocked ? 'bloque' : attention ? 'attention' : 'neutre';
    return {
      id: p.id,
      ...(p.spaceId ? { spaceId: p.spaceId } : {}),
      name: p.name,
      status,
      /* Une pastille neutre exige un libellé (StatusPill) : sans lui, l'écran entier plante. */
      statusLabel: p.error ? 'Illisible' : status === 'neutre' ? 'Rien à signaler' : undefined,
      line: projectLine(own, prs, issuesLine(p), p.error),
      costToday: 0,
      costCap: 0,
      sessionIds: own.map((s) => s.id),
      prNumbers: prs.map((pr) => pr.number),
      closedPrs: [],
      issues: byState(p.issues).map((i) => ({ number: `#${i.number}`, title: i.title, url: i.url, ...(i.state ? { state: i.state } : {}) })),
      costs: [],
      url: p.url,
    };
  });

  const actionItems: ActionItem[] = [];
  for (const s of snap?.sessions ?? []) {
    if (s.disconnected || s.status === 'bloque') {
      actionItems.push({ kind: 'blocage', id: `blk-${s.id}`, projectId: s.projectId, sessionId: s.id, title: s.line, detail: s.summary });
    } else if (s.waitingFor) {
      actionItems.push({ kind: 'session', id: `ses-${s.id}`, projectId: s.projectId, sessionId: s.id, title: s.waitingFor });
    }
    const askedAt = snap?.generatedAt ?? now.toISOString();
    if (!decisions) {
      for (const q of s.questions ?? []) actionItems.push(toDecisionItem(fromSnapshotQuestion(q, s, askedAt)));
    }
    /* /api/decisions contient aussi les livrables : le Worker peut alors recevoir leur réponse. */
    if (!decisions) {
      for (const d of s.deliverables ?? []) actionItems.push(toDecisionItem(fromDeliverable(d, s, askedAt)));
    }
  }
  for (const d of decisions?.decisions ?? []) {
    const item = toDecisionItem(d);
    if (!actionItems.some((i) => i.id === item.id)) actionItems.push(item);
  }
  for (const pr of pullRequests) {
    const id = `pr-${pr.projectId}-${pr.number}`;
    if (pr.status === 'ok' && !handledIds.has(id)) {
      actionItems.push({ kind: 'pr', id: `pr-${pr.projectId}-${pr.number}`, projectId: pr.projectId, prNumber: pr.number, title: pr.title, detail: (pr.mergeState && MERGE_DETAIL[pr.mergeState]) ?? READY_DETAIL });
    }
  }

  return { mode: 'live', projects, spaces, sessions, pullRequests, actionItems, handledPrs, snapshotAt: sessionsResponse.snapshotAt, loading: false, error: null };
}
