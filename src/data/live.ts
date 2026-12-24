import { plural } from '../lib/format';
import type { ApiIssue, ApiProject, ApiPullRequest, Decision, DecisionsResponse, MergeState, ProjetsResponse, SessionsResponse } from './api';
import { needsYou } from './decisionState';
import { inProgress } from './issueStates';
import type { PullRequest, Repo, Space, Status, Thread, TodoItem, TodoKind } from './types';

/** Ensemble de données que lit l'app, bâti à partir des réponses du Worker (ou de `mock.ts`, de même forme). */
export interface DataSet {
  repos: Repo[];
  /** Projets Claude, dans l'ordre d'affichage. */
  spaces: Space[];
  todo: TodoItem[];
  /** Date ISO de la lecture ; null avant la première. */
  readAt: string | null;
  /** `GET /api/decisions` n'a pas répondu, ou pas pour tous les dépôts lisibles. */
  decisionsMissing: boolean;
}

export const emptyData: DataSet = { repos: [], spaces: [], todo: [], readAt: null, decisionsMissing: false };

const MERGE_DETAIL: Partial<Record<MergeState, string>> = {
  blocked: 'Bloquée par une règle de la branche',
  behind: 'En retard sur la branche cible',
};

function failedChecks(pr: ApiPullRequest): string {
  const failed = pr.checks.filter((c) => c.state === 'failure').map((c) => `« ${c.name} »`);
  if (failed.length === 1) return `Le contrôle ${failed[0]} échoue`;
  const others = failed.length - 2;
  return `Les contrôles ${failed.slice(0, 2).join(others > 0 ? ', ' : ' et ')}${others > 0 ? ` et ${plural(others, 'autre')}` : ''} échouent`;
}

const prState = (pr: ApiPullRequest): Pick<PullRequest, 'status' | 'statusLabel' | 'detail' | 'ready'> => {
  if (pr.draft) return { status: 'neutre', statusLabel: 'Brouillon', detail: 'Travail en cours', ready: false };
  if (pr.ci === 'failure') return { status: 'bloque', statusLabel: 'CI en échec', detail: failedChecks(pr), ready: false };
  if (pr.mergeState === 'dirty') return { status: 'bloque', statusLabel: 'Conflit', detail: 'Conflit avec la branche cible', ready: false };
  if (pr.ci === 'pending') return { status: 'neutre', statusLabel: 'CI en cours', detail: 'Les contrôles tournent', ready: false };
  const detail = (pr.mergeState && MERGE_DETAIL[pr.mergeState]) ?? 'Rien ne bloque la fusion';
  if (pr.ci === 'success') return { status: 'ok', statusLabel: 'CI verte', detail, ready: true };
  return { status: 'neutre', statusLabel: 'Sans CI', detail: 'Aucun contrôle sur cette PR', ready: true };
};

/** Issues dans l'ordre du tableau GitHub Projects ; celles sans état à la fin. L'ordre d'origine est gardé dans une colonne. */
const byState = (issues: ApiIssue[]): ApiIssue[] =>
  [...issues].sort((a, b) => (a.state ? (a.stateRank ?? 98) : 99) - (b.state ? (b.stateRank ?? 98) : 99));

const projectThread = (space: Space | undefined): Thread | undefined => (space?.url ? { url: space.url, kind: 'projet' } : undefined);

function mapRepo(p: ApiProject, space: Space | undefined): Repo {
  return {
    id: p.id,
    ...(space ? { spaceId: space.id } : {}),
    name: p.name,
    fullName: `${p.owner}/${p.repo}`,
    url: p.url,
    removable: p.removable ?? false,
    unreadable: p.error !== undefined,
    pullRequests: p.pullRequests.map((pr) => ({
      number: pr.number,
      title: pr.title,
      ...prState(pr),
      url: pr.url,
      thread: pr.threadUrl ? { url: pr.threadUrl, kind: 'fil' } : projectThread(space),
    })),
    issues: byState(p.issues).map(({ number, title, url, state }) => ({ number, title, url, ...(state ? { state } : {}) })),
    issueCount: p.issueCount ?? p.issues.length,
    ...(p.personal ? { personal: true } : {}),
    ...(p.statesRefused ? { statesRefused: true } : {}),
  };
}

/** « 1 PR ouverte · 35 issues, dont 2 en cours ». */
export function repoLine(repo: Repo): string {
  if (repo.unreadable) return 'Accès GitHub à autoriser';
  const doing = repo.issues.filter((i) => i.state && inProgress(i.state)).length;
  const issues = repo.issueCount ? plural(repo.issueCount, 'issue') + (doing ? `, dont ${doing} en cours` : '') : '';
  const prs = repo.pullRequests.length ? plural(repo.pullRequests.length, 'PR ouverte', 'PR ouvertes') : 'Aucune PR ouverte';
  return [prs, issues].filter(Boolean).join(' · ');
}

/** PR visée par la décision : celle qui la pose, sinon la première qu'elle cite. */
const decisionPr = (d: Decision) => (d.askedBy.kind === 'pr' ? d.askedBy.number : d.links.find((l) => l.kind === 'pr')?.number);

function decisionItem(d: Decision, repo: Repo | undefined, space: Space | undefined): TodoItem {
  const link = d.askedBy.kind === 'session' ? d.links[0] : d.askedBy;
  const pr = repo?.pullRequests.find((p) => p.number === decisionPr(d));
  return {
    id: `dec-${d.projectId}-${d.id}`,
    kind: 'decision',
    repoId: d.projectId,
    spaceId: repo?.spaceId,
    ref: link ? `${link.kind === 'pr' ? 'PR' : 'Issue'} #${link.number}` : 'Session',
    status: 'attention',
    statusLabel: d.kind === 'action' ? 'Action' : d.kind === 'validation' ? 'À valider' : 'Décision',
    title: d.question,
    detail: d.context.join(' '),
    ...(link && repo ? { url: `${repo.url}/${link.kind === 'pr' ? 'pull' : 'issues'}/${link.number}` } : {}),
    thread: pr?.thread ?? projectThread(space),
  };
}

const ORDER: Record<TodoKind, number> = { echec: 0, prete: 1, decision: 2, suivie: 3 };

/** Transforme les réponses du Worker en données d'écran. `decisions` vaut `null` si leur lecture a échoué. */
export function buildLiveData(
  projets: ProjetsResponse,
  { snapshot }: SessionsResponse,
  decisions: DecisionsResponse | null,
  now: Date = new Date(),
): DataSet {
  const spaces: Space[] = projets.spaces ?? [];
  const spaceOf = (id: string | undefined) => spaces.find((s) => s.id === id);
  const repos = projets.projects.map((p) => mapRepo(p, spaceOf(p.spaceId)));
  const findRepo = (id: string) => repos.find((r) => r.id === id);

  const waiting = (decisions?.decisions ?? []).filter((d) => needsYou(d, now));
  /* Une PR qui pose une question n'apparaît qu'une fois, avec sa question. */
  const asked = new Set(waiting.flatMap((d) => (d.askedBy.kind === 'pr' ? [`${d.projectId}#${d.askedBy.number}`] : [])));
  /* PR prises en charge (instantané `pullRequests`) : clé « owner/repo#numéro », en minuscules. */
  const handled = new Map((snapshot?.pullRequests ?? []).map((e) => [`${e.repo.toLowerCase()}#${e.number}`, e]));

  const todo: TodoItem[] = [];
  for (const repo of repos) {
    for (const pr of repo.pullRequests) {
      if (asked.has(`${repo.id}#${pr.number}`)) continue;
      const item = {
        id: `pr-${repo.id}-${pr.number}`,
        repoId: repo.id,
        spaceId: repo.spaceId,
        ref: `PR #${pr.number}`,
        title: pr.title,
        url: pr.url,
        thread: pr.thread,
      };
      const entry = handled.get(`${repo.fullName.toLowerCase()}#${pr.number}`);
      if (entry) {
        todo.push({ ...item, kind: 'suivie', status: 'neutre', statusLabel: entry.handledBy === 'pilote' ? 'Pilote' : 'En attente', detail: entry.reason });
      } else if (pr.status === 'bloque' || pr.ready) {
        todo.push({ ...item, kind: pr.ready ? 'prete' : 'echec', status: pr.status, statusLabel: pr.statusLabel, detail: pr.detail });
      }
    }
  }
  /* Une session du pilote peut attendre sans avoir posé de question lisible. */
  for (const s of snapshot?.sessions ?? []) {
    if (!s.waitingFor || waiting.some((d) => d.askedBy.kind === 'session' && d.askedBy.id === s.id)) continue;
    const repo = findRepo(s.projectId);
    todo.push({
      id: `ses-${s.id}`,
      kind: 'decision',
      repoId: s.projectId,
      spaceId: repo?.spaceId,
      ref: 'Session',
      status: 'attention',
      statusLabel: 'Attend toi',
      title: s.waitingFor,
      detail: s.line,
      url: repo?.url,
      thread: projectThread(spaceOf(repo?.spaceId)),
    });
  }
  for (const d of waiting) {
    const repo = findRepo(d.projectId);
    todo.push(decisionItem(d, repo, spaceOf(repo?.spaceId)));
  }
  todo.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);

  return {
    repos,
    spaces,
    todo,
    readAt: projets.generatedAt,
    decisionsMissing: !decisions || decisions.errors.some((e) => findRepo(e.projectId)?.unreadable === false),
  };
}

/** Ce qui t'attend vraiment : tout sauf les PR déjà suivies. */
export const pending = (todo: TodoItem[]) => todo.filter((i) => i.kind !== 'suivie');

/** Pastilles d'un groupe de dépôts, de la plus urgente à la moins urgente. */
export function summary(repos: Repo[], todo: TodoItem[]): { status: Status; label: string }[] {
  const ids = new Set(repos.map((r) => r.id));
  const count = (kind: TodoKind) => todo.filter((i) => i.kind === kind && ids.has(i.repoId)).length;
  const out: { status: Status; label: string }[] = [];
  const [failed, ready, decisions] = [count('echec'), count('prete'), count('decision')];
  const unreadable = repos.filter((r) => r.unreadable).length;
  if (failed) out.push({ status: 'bloque', label: `${failed} en échec` });
  if (ready) out.push({ status: 'ok', label: plural(ready, 'prête') });
  if (decisions) out.push({ status: 'attention', label: `${decisions} à trancher` });
  if (unreadable) out.push({ status: 'attention', label: plural(unreadable, 'illisible') });
  return out.length ? out : [{ status: 'neutre', label: 'Rien à signaler' }];
}
