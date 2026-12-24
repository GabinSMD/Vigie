/**
 * GitHub simulé pour les tests : jamais de réseau. Les dépôts sont décrits en données proches du REST
 * (PR avec `head.sha`, `user.login`, issues avec `labels`, check-runs par commit) et le faux serveur
 * répond aux requêtes GraphQL `Projet` et `Decisions` du Worker avec ces données.
 * Il garde la liste des appels pour compter les sous-requêtes et vérifier la lecture seule.
 */

export interface FakeRun {
  name: string;
  status: string;
  conclusion: string | null;
}

export interface FakeRepo {
  defaultBranch?: string;
  pulls?: Record<string, unknown>[];
  issues?: Record<string, unknown>[];
  /** Check-runs par sha de commit. */
  checks?: Record<string, FakeRun[]>;
  /** Colonnes du tableau GitHub Projects, dans l'ordre ; une issue y est par son champ `status`. Absent : lecture refusée. */
  board?: string[];
  /** Compte d'une organisation ; sinon personnel. */
  org?: boolean;
  /** Réponse HTTP 500. */
  fail?: boolean;
  /** Réponse 200 avec une erreur GraphQL de ce type (ex. `NOT_FOUND`). */
  graphqlError?: string;
  /** Le fetch lui-même échoue avec ce message (ex. celui de Cloudflare sur les sous-requêtes). */
  throws?: string;
}

export interface FakeCall {
  url: string;
  method: string;
  auth: string | null;
  query?: string;
}

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

const upper = (s: string | null) => (s === null ? null : s.toUpperCase());

function headCommit(repo: FakeRepo, pr: Record<string, unknown>) {
  const sha = (pr.head as { sha?: string } | undefined)?.sha ?? '';
  const runs = repo.checks?.[sha] ?? [];
  const suites = runs.length ? [{ checkRuns: { nodes: runs.map((r) => ({ name: r.name, status: upper(r.status), conclusion: upper(r.conclusion) })) } }] : [];
  return { nodes: [{ commit: { checkSuites: { nodes: suites } } }] };
}

const isIssue = (i: Record<string, unknown>) => !i.pull_request;
const hasLabel = (i: Record<string, unknown>, label: string) =>
  ((i.labels as { name: string }[] | undefined) ?? []).some((l) => l.name === label);

function author(pr: Record<string, unknown>) {
  const login = (pr.user as { login?: string } | null | undefined)?.login;
  if (!login) return null;
  // GraphQL rend les bots sans le suffixe `[bot]`.
  return login.endsWith('[bot]') ? { __typename: 'Bot', login: login.slice(0, -'[bot]'.length) } : { __typename: 'User', login };
}

function projet(full: string, repo: FakeRepo) {
  return {
    repository: {
      url: `https://github.com/${full}`,
      owner: { __typename: repo.org ? 'Organization' : 'User' },
      defaultBranchRef: { name: repo.defaultBranch ?? 'main' },
      pullRequests: {
        nodes: (repo.pulls ?? []).slice(0, 30).map((pr) => ({
          number: pr.number,
          title: pr.title,
          body: pr.body ?? null,
          authorAssociation: pr.author_association ?? 'NONE',
          isDraft: pr.draft ?? false,
          url: pr.html_url,
          baseRefName: (pr.base as { ref?: string } | undefined)?.ref ?? 'main',
          // Champ REST `mergeable_state` du faux dépôt ; GitHub rend DRAFT pour un brouillon.
          mergeStateStatus: pr.draft ? 'DRAFT' : upper((pr.mergeable_state as string | undefined) ?? 'unknown'),
          headCommit: headCommit(repo, pr),
        })),
      },
      issues: {
        totalCount: (repo.issues ?? []).filter(isIssue).length,
        nodes: (repo.issues ?? []).filter(isIssue).slice(0, 100).map((i) => ({ number: i.number, title: i.title, url: i.html_url, labels: { nodes: i.labels ?? [] } })),
      },
    },
  };
}

function states(repo: FakeRepo) {
  const options = (repo.board ?? []).map((name) => ({ name }));
  const nodes = (repo.issues ?? []).filter(isIssue).map((i) => ({
    number: i.number,
    projectItems: {
      nodes: [
        { project: { closed: true }, fieldValueByName: { name: 'Ancien tableau', field: { options: [] } } },
        ...(i.status ? [{ project: { closed: false }, fieldValueByName: { name: i.status, field: { options } } }] : []),
      ],
    },
  }));
  return { repository: { issues: { nodes } } };
}

function decisions(repo: FakeRepo) {
  return {
    repository: {
      issues: {
        nodes: (repo.issues ?? [])
          .filter((i) => isIssue(i) && hasLabel(i, 'decision'))
          .slice(0, 50)
          .map((i) => ({ number: i.number, body: i.body ?? null, createdAt: i.created_at, authorAssociation: i.author_association ?? 'NONE' })),
      },
      pullRequests: {
        nodes: (repo.pulls ?? []).slice(0, 30).map((pr) => ({
          number: pr.number,
          title: pr.title,
          body: pr.body ?? null,
          createdAt: pr.created_at,
          authorAssociation: pr.author_association ?? 'NONE',
          author: author(pr),
          headCommit: headCommit(repo, pr),
        })),
      },
    },
  };
}

export function fakeGithub(repos: Record<string, FakeRepo>, opts: { tokenExpiresAt?: string } = {}) {
  const calls: FakeCall[] = [];
  const fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const call: FakeCall = { url: input, method: init?.method ?? 'GET', auth: headers.get('Authorization') };
    calls.push(call);
    const path = input.replace('https://api.github.com', '');
    if (path.startsWith('/app/installations/')) {
      return ok({ token: 'ghs_FAKE', expires_at: opts.tokenExpiresAt ?? '2099-01-01T00:00:00Z' });
    }
    if (path !== '/graphql' || call.method !== 'POST') return new Response('{}', { status: 404 });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: { owner: string; repo: string } };
    call.query = query;
    const full = `${variables.owner}/${variables.repo}`;
    const repo = repos[full];
    if (!repo) return ok({ data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: `Could not resolve to a Repository with the name '${full}'.` }] });
    if (repo.throws) throw new Error(repo.throws);
    if (repo.fail) return new Response('{}', { status: 500 });
    if (repo.graphqlError) return ok({ data: { repository: null }, errors: [{ type: repo.graphqlError, message: 'refusé' }] });
    if (/^\s*query EtatIssues\b/.test(query)) {
      if (!repo.board) return ok({ data: { repository: null }, errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] });
      return ok({ data: states(repo) });
    }
    if (/^\s*query Projet\b/.test(query)) return ok({ data: projet(full, repo) });
    if (/^\s*query Decisions\b/.test(query)) return ok({ data: decisions(repo) });
    return ok({ errors: [{ type: 'PARSE', message: 'requête inconnue du faux GitHub' }] });
  };
  return { fetch, calls };
}

/** Écritures vers GitHub : tout ce qui n'est ni un GET, ni une demande de jeton, ni une requête GraphQL `query`. */
export const writes = (calls: FakeCall[]) =>
  calls.filter(
    (c) => c.method !== 'GET' && !c.url.endsWith('/access_tokens') && !(c.url.endsWith('/graphql') && /^\s*query\b/.test(c.query ?? '')),
  );
