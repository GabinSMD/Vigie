import type { ApiCheck, ApiIssue, ApiProject, ApiPullRequest, CiState, MergeState, ProjetsResponse } from '../../src/data/api';
import { threadUrl } from '../../src/data/threadLink';
import { errorCode, type GithubClient } from './github';

export interface ProjetConfig {
  id: string;
  owner: string;
  repo: string;
  nom: string;
  /** Projet Claude où le dépôt est rangé (base privée). */
  espaceId?: string;
  /** Vient de la base et non de `config/projets.json`. */
  ajoute?: boolean;
}

/**
 * Sur un dépôt public, n'importe qui peut ouvrir une PR : seuls ces auteurs peuvent poser une décision
 * ou un lien vers un fil. `Dependabot` n'en fait pas partie.
 */
export const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

/** Check-runs d'un commit, tels que GraphQL les rend (états en majuscules). */
export interface GqlCommitChecks {
  checkSuites: { nodes: ({ checkRuns: { nodes: ({ name: string; status: string; conclusion: string | null } | null)[] } | null } | null)[] } | null;
}

/**
 * Derniers check-runs de chaque suite du commit (comme le REST `commits/{sha}/check-runs`, qui ne rend
 * que le dernier passage de chaque check). Passe par les check suites et non par `statusCheckRollup` :
 * il suffit du droit « Checks : lecture » de l'App, sans « Commit statuses ».
 */
export const CHECKS_FRAGMENT = `
fragment CommitChecks on Commit {
  checkSuites(first: 20) {
    nodes { checkRuns(first: 50, filterBy: { checkType: LATEST }) { nodes { name status conclusion } } }
  }
}`;

/** Check-runs d'un commit lu en GraphQL, dans la forme de l'API Vigie. */
export function commitChecks(commit: GqlCommitChecks | null | undefined): ApiCheck[] {
  const runs = (commit?.checkSuites?.nodes ?? []).flatMap((suite) => suite?.checkRuns?.nodes ?? []);
  return runs.flatMap((r) =>
    r ? [{ name: r.name, state: checkState({ status: r.status.toLowerCase(), conclusion: r.conclusion?.toLowerCase() ?? null }) }] : [],
  );
}

const PROJECT_QUERY = `query Projet($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    url
    owner { __typename }
    defaultBranchRef { name }
    pullRequests(states: OPEN, first: 30, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { number title body authorAssociation isDraft url baseRefName mergeStateStatus headCommit: commits(last: 1) { nodes { commit { ...CommitChecks } } } }
    }
    issues(states: OPEN, first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
      totalCount
      nodes { number title url labels(first: 20) { nodes { name } } }
    }
  }
}
${CHECKS_FRAGMENT}`;

interface GqlProject {
  repository: {
    url: string;
    owner: { __typename: string };
    defaultBranchRef: { name: string } | null;
    pullRequests: {
      nodes: ({
        number: number;
        title: string;
        body: string | null;
        authorAssociation: string;
        isDraft: boolean;
        url: string;
        baseRefName: string;
        mergeStateStatus: string;
        headCommit: { nodes: ({ commit: GqlCommitChecks } | null)[] };
      } | null)[];
    };
    issues: { totalCount: number; nodes: ({ number: number; title: string; url: string; labels: { nodes: ({ name: string } | null)[] } | null } | null)[] };
  } | null;
}

/**
 * État des issues : la colonne « Status » de leur tableau GitHub Projects. Requête à part, car elle demande
 * à l'App la permission d'organisation « Projects : lecture » : sans elle, seul l'état manque.
 */
const STATES_QUERY = `query EtatIssues($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    issues(states: OPEN, first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes {
        number
        projectItems(first: 5, includeArchived: false) {
          nodes {
            project { closed }
            fieldValueByName(name: "Status") {
              ... on ProjectV2ItemFieldSingleSelectValue {
                name
                field { ... on ProjectV2SingleSelectField { options { name } } }
              }
            }
          }
        }
      }
    }
  }
}`;

interface GqlStates {
  repository: {
    issues: {
      nodes: ({
        number: number;
        projectItems: {
          nodes: ({ project: { closed: boolean } | null; fieldValueByName: { name?: string | null; field?: { options?: { name: string }[] } | null } | null } | null)[];
        } | null;
      } | null)[];
    };
  } | null;
}

type IssueState = Pick<ApiIssue, 'state' | 'stateRank'>;

/** État par numéro d'issue, lu dans le premier tableau ouvert qui en donne un  ; `refuse` si GitHub refuse, `null` pour tout autre échec. Seuls les états sont alors perdus. */
async function readStates(gh: GithubClient, p: ProjetConfig, log: (line: string) => void): Promise<Map<number, IssueState> | 'refuse' | null> {
  const states = new Map<number, IssueState>();
  try {
    const { repository } = await gh.graphql<GqlStates>(p.owner, STATES_QUERY, { owner: p.owner, repo: p.repo });
    for (const issue of repository?.issues.nodes ?? []) {
      const value = issue?.projectItems?.nodes.find((i) => i?.project?.closed === false && i.fieldValueByName?.name)?.fieldValueByName;
      if (!issue || !value?.name) continue;
      const rank = (value.field?.options ?? []).findIndex((o) => o.name === value.name);
      states.set(issue.number, { state: value.name, ...(rank >= 0 ? { stateRank: rank } : {}) });
    }
  } catch (error) {
    const { code, detail } = errorCode(error);
    log(`projets: ${p.id} : état des issues illisible : ${detail}`);
    return code === 'github_403' ? 'refuse' : null;
  }
  return states;
}

/** Étiquette « état: en cours » : l'état d'une issue hors de tout tableau lisible. */
function labelState(labels: ({ name: string } | null)[]): IssueState {
  for (const label of labels) {
    const name = /^[ée]tat\s*:\s*(\S.*)$/iu.exec(label?.name.normalize('NFC') ?? '')?.[1]?.trim();
    if (name) return { state: name[0]!.toUpperCase() + name.slice(1) };
  }
  return {};
}

const OK = new Set(['success', 'neutral', 'skipped']);

/** État d'un check-run : réussi, en échec, ou en cours (pas fini). */
export function checkState(run: { status: string; conclusion: string | null }): CiState {
  if (run.status !== 'completed') return 'pending';
  return run.conclusion && OK.has(run.conclusion) ? 'success' : 'failure';
}

const MERGE_STATES = new Set<string>(['clean', 'blocked', 'dirty', 'behind', 'unstable', 'unknown']);

/**
 * État de fusion d'une PR hors brouillon (`mergeStateStatus` de GraphQL, le `mergeable_state` du REST).
 * `has_hooks` est fusionnable : « clean ». Brouillon ou état inconnu de Vigie : `undefined`.
 */
export function mergeState(status: string, draft: boolean): MergeState | undefined {
  if (draft) return undefined;
  const s = status.toLowerCase();
  if (s === 'has_hooks') return 'clean';
  return MERGE_STATES.has(s) ? (s as MergeState) : undefined;
}

/** CI globale : un échec l'emporte, puis un check en cours ; sans check, « none ». */
export function overallCi(checks: ApiCheck[]): CiState {
  if (checks.length === 0) return 'none';
  if (checks.some((c) => c.state === 'failure')) return 'failure';
  if (checks.some((c) => c.state === 'pending')) return 'pending';
  return 'success';
}

/** Une lecture GitHub par projet, deux pour une organisation s'il a des issues ouvertes, quel que soit le nombre de PR (limite de sous-requêtes du Worker). */
async function readProject(gh: GithubClient, p: ProjetConfig, log: (line: string) => void, withStates: boolean): Promise<ApiProject> {
  const { repository: repo } = await gh.graphql<GqlProject>(p.owner, PROJECT_QUERY, { owner: p.owner, repo: p.repo });
  if (!repo) throw new Error('github_404');
  const pullRequests: ApiPullRequest[] = repo.pullRequests.nodes.flatMap((pr) => {
    if (!pr) return [];
    const checks = commitChecks(pr.headCommit.nodes[0]?.commit);
    const thread = TRUSTED.has(pr.authorAssociation) ? threadUrl(pr.body) : undefined;
    const merge = mergeState(pr.mergeStateStatus, pr.isDraft);
    return [{
      number: pr.number,
      title: pr.title,
      draft: pr.isDraft,
      url: pr.url,
      baseRef: pr.baseRefName,
      ci: overallCi(checks),
      checks,
      ...(merge ? { mergeState: merge } : {}),
      ...(thread ? { threadUrl: thread } : {}),
    }];
  });
  // GitHub ne laisse aucune application lire le tableau d'un compte personnel : inutile de le demander.
  const personal = repo.owner.__typename === 'User';
  const states = withStates && !personal && repo.issues.nodes.length > 0 ? await readStates(gh, p, log) : null;
  const issues: ApiIssue[] = repo.issues.nodes.flatMap((i) => (i ? [{ number: i.number, title: i.title, url: i.url, ...((states instanceof Map && states.get(i.number)) || labelState(i.labels?.nodes ?? [])) }] : []));
  return {
    id: p.id,
    ...(p.espaceId ? { spaceId: p.espaceId } : {}),
    ...(p.ajoute ? { removable: true } : {}),
    owner: p.owner,
    repo: p.repo,
    name: p.nom,
    url: repo.url,
    defaultBranch: repo.defaultBranchRef?.name ?? null,
    pullRequests,
    issues,
    issueCount: repo.issues.totalCount,
    ...(personal ? { personal: true } : {}),
    ...(states === 'refuse' ? { statesRefused: true } : {}),
  };
}

/** Un dépôt en échec n'empêche pas les autres : il revient avec `error` et des listes vides. */
export async function readProjects(
  gh: GithubClient,
  config: ProjetConfig[],
  now: Date,
  log: (line: string) => void = () => {},
  /** `states: false` : sans l'état des issues, une seule lecture par dépôt. */
  { states = true }: { states?: boolean } = {},
): Promise<ProjetsResponse> {
  const projects = await Promise.all(
    config.map((p) =>
      readProject(gh, p, log, states).catch((error: unknown): ApiProject => {
        // L'écran reçoit un code court ; le message brut (Cloudflare, GitHub) ne va qu'au journal.
        const { code, detail } = errorCode(error);
        log(`projets: ${p.id} : lecture GitHub impossible : ${detail}`);
        return {
          id: p.id,
          ...(p.espaceId ? { spaceId: p.espaceId } : {}),
          ...(p.ajoute ? { removable: true } : {}),
          owner: p.owner,
          repo: p.repo,
          name: p.nom,
          url: `https://github.com/${p.owner}/${p.repo}`,
          defaultBranch: null,
          pullRequests: [],
          issues: [],
          error: code,
        };
      }),
    ),
  );
  return { generatedAt: now.toISOString(), projects };
}
