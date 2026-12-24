import type { ApiProject, ApiPullRequest, Decision, DecisionsResponse, ProjetsResponse, SessionsResponse } from './api';
import { groupIssues } from './issueStates';
import { buildLiveData, pending, repoLine, summary } from './live';

const NOW = new Date('2026-12-24T14:00:00Z');
const PROJET = 'https://claude.ai/code/project/chan_01AB';
const FIL = `${PROJET}?thread=cmsg_01CD`;

const pr = (number: number, rest: Partial<ApiPullRequest> = {}): ApiPullRequest => ({
  number,
  title: `PR ${number}`,
  draft: false,
  url: `https://github.com/exemple/jeu/pull/${number}`,
  baseRef: 'main',
  ci: 'success',
  checks: [{ name: 'Tests', state: 'success' }],
  mergeState: 'clean',
  ...rest,
});
const repo = (rest: Partial<ApiProject> = {}): ApiProject => ({
  id: 'jeu',
  owner: 'exemple',
  repo: 'Jeu',
  name: 'Jeu',
  spaceId: 'a',
  url: 'https://github.com/exemple/jeu',
  defaultBranch: 'main',
  pullRequests: [],
  issues: [],
  ...rest,
});
const decision = (rest: Partial<Decision> = {}): Decision => ({
  id: 'couleur',
  projectId: 'jeu',
  kind: 'choix',
  question: 'Quelle couleur ?',
  context: ['Ligne 1.', 'Ligne 2.'],
  options: [],
  reversible: true,
  topic: 'produit',
  freeText: 'non',
  blocking: false,
  links: [],
  askedAt: NOW.toISOString(),
  askedBy: { kind: 'issue', number: 5 },
  source: 'issue',
  ...rest,
});
const answers = (decisions: Decision[], errors: DecisionsResponse['errors'] = []): DecisionsResponse => ({ generatedAt: '', snapshotAt: null, decisions, errors });
const NO_SNAPSHOT: SessionsResponse = { snapshotAt: null, snapshot: null };

const build = (projects: ApiProject[], decisions: DecisionsResponse | null = answers([]), sessions = NO_SNAPSHOT) =>
  buildLiveData({ generatedAt: NOW.toISOString(), spaces: [{ id: 'a', name: 'Alpha', url: PROJET }], projects } satisfies ProjetsResponse, sessions, decisions, NOW);

describe('À faire', () => {
  it('range les PR : échecs et conflits, puis prêtes ; ni brouillon ni CI en cours', () => {
    const { todo } = build([
      repo({
        pullRequests: [
          pr(1),
          pr(2, { ci: 'none', checks: [] }),
          pr(3, { draft: true, ci: 'failure' }),
          pr(4, { ci: 'pending' }),
          pr(5, { mergeState: 'dirty' }),
          pr(6, { ci: 'failure', checks: [{ name: 'Tests', state: 'failure' }, { name: 'Types', state: 'success' }] }),
        ],
      }),
    ]);
    expect(todo.map((i) => [i.ref, i.kind, i.statusLabel, i.detail])).toEqual([
      ['PR #5', 'echec', 'Conflit', 'Conflit avec la branche cible'],
      ['PR #6', 'echec', 'CI en échec', 'Le contrôle « Tests » échoue'],
      ['PR #1', 'prete', 'CI verte', 'Rien ne bloque la fusion'],
      ['PR #2', 'prete', 'Sans CI', 'Aucun contrôle sur cette PR'],
    ]);
  });

  it.each([
    [2, 'Les contrôles « C0 » et « C1 » échouent'],
    [3, 'Les contrôles « C0 », « C1 » et 1 autre échouent'],
    [5, 'Les contrôles « C0 », « C1 » et 3 autres échouent'],
  ])('résume %i contrôles en échec', (n, text) => {
    const checks = Array.from({ length: n }, (_, i) => ({ name: `C${i}`, state: 'failure' as const }));
    expect(build([repo({ pullRequests: [pr(1, { ci: 'failure', checks })] })]).todo[0]!.detail).toBe(text);
  });

  it.each([
    ['blocked', 'Bloquée par une règle de la branche'],
    ['behind', 'En retard sur la branche cible'],
    ['unstable', 'Rien ne bloque la fusion'],
    [undefined, 'Rien ne bloque la fusion'],
  ] as const)('PR prête, fusion %s : « %s »', (mergeState, text) => {
    expect(build([repo({ pullRequests: [pr(1, { mergeState })] })]).todo[0]!.detail).toBe(text);
  });

  it('ouvre le fil de la PR, à défaut le projet Claude, à défaut GitHub seul', () => {
    const { todo } = build([repo({ pullRequests: [pr(1, { threadUrl: FIL }), pr(2)] }), repo({ id: 'seul', spaceId: 'inconnu', pullRequests: [pr(3)] })]);
    expect(todo.map((i) => i.thread)).toEqual([{ url: FIL, kind: 'fil' }, { url: PROJET, kind: 'projet' }, undefined]);
    expect(todo[2]).not.toHaveProperty('spaceId', 'inconnu');
  });

  it('une question sur une issue ouvre cette issue ; déjà répondue, elle disparaît', () => {
    const answered = decision({ id: 'x', answer: { status: 'fait', optionId: 'oui', createdAt: '', expiresAt: '' } });
    const { todo } = build([repo()], answers([decision(), answered]));
    expect(todo).toHaveLength(1);
    expect(todo[0]).toMatchObject({ kind: 'decision', ref: 'Issue #5', detail: 'Ligne 1. Ligne 2.', url: 'https://github.com/exemple/jeu/issues/5', thread: { kind: 'projet' } });
  });

  it('une PR qui pose une question n\'apparaît qu\'une fois ; une PR seulement citée reste prête', () => {
    const projects = [repo({ pullRequests: [pr(7, { threadUrl: FIL })] })];
    const asking = build(projects, answers([decision({ askedBy: { kind: 'pr', number: 7 } })])).todo;
    expect(asking.map((i) => i.kind)).toEqual(['decision']);
    expect(asking[0]!.thread).toEqual({ url: FIL, kind: 'fil' });
    expect(build(projects, answers([decision({ links: [{ kind: 'pr', number: 7 }] })])).todo.map((i) => i.kind)).toEqual(['prete', 'decision']);
  });

  it('une PR déjà suivie sort du compte, avec la raison du pilote', () => {
    const snapshot = { version: 1 as const, generatedAt: '', sessions: [], pullRequests: [{ repo: 'exemple/jeu', number: 1, handledBy: 'pilote' as const, reason: 'Mise à jour mineure.' }] };
    const { todo } = build([repo({ pullRequests: [pr(1), pr(2)] })], answers([]), { snapshotAt: '', snapshot });
    expect(pending(todo).map((i) => i.ref)).toEqual(['PR #2']);
    expect(todo.at(-1)).toMatchObject({ kind: 'suivie', statusLabel: 'Pilote', detail: 'Mise à jour mineure.' });
  });

  it('une session du pilote qui attend apparaît, une seule fois si elle a posé une question', () => {
    const session = (id: string) => ({ id, projectId: 'jeu', role: '', title: '', status: 'attention' as const, statusLabel: '', line: 'Détail', summary: '', waitingFor: `Réponse ${id}`, events: [] });
    const snapshot = { version: 1 as const, generatedAt: '', sessions: [session('s1'), session('s2')] };
    const { todo } = build([repo()], answers([decision({ askedBy: { kind: 'session', id: 's1' } })]), { snapshotAt: '', snapshot });
    expect(todo.map((i) => i.title).sort()).toEqual(['Quelle couleur ?', 'Réponse s2']);
  });
});

describe('lecture incomplète', () => {
  it('signale des questions manquantes, sauf pour un dépôt déjà signalé illisible', () => {
    const lost = [{ projectId: 'jeu', error: 'github_404' }];
    expect(build([repo()], null).decisionsMissing).toBe(true);
    expect(build([repo()], answers([], lost)).decisionsMissing).toBe(true);
    expect(build([repo({ error: 'github_404' })], answers([], lost)).decisionsMissing).toBe(false);
  });
});

describe('résumés', () => {
  it('compte les issues en cours dans la ligne du dépôt', () => {
    const issues = [{ number: 1, title: '', url: '', state: 'En cours' }, { number: 2, title: '', url: '' }];
    const { repos } = build([repo({ issues, issueCount: 120, pullRequests: [pr(1)] }), repo({ id: 'vide' }), repo({ id: 'non', error: 'github_404' })]);
    expect(repos.map(repoLine)).toEqual(['1 PR ouverte · 120 issues, dont 1 en cours', 'Aucune PR ouverte', 'Accès GitHub à autoriser']);
  });

  it('donne les pastilles de la plus urgente à la moins urgente', () => {
    const { repos, todo } = build([repo({ pullRequests: [pr(1), pr(2), pr(3, { ci: 'failure' })] }), repo({ id: 'non', error: 'github_404' })], answers([decision()]));
    expect(summary(repos, todo).map((s) => s.label)).toEqual(['1 en échec', '2 prêtes', '1 à trancher', '1 illisible']);
    expect(summary([], todo).map((s) => s.label)).toEqual(['Rien à signaler']);
  });
});

describe('issues par état', () => {
  const issue = (number: number, state?: string, stateRank?: number) => ({ number, title: `Issue ${number}`, url: '', state, stateRank });
  const groups = (...issues: ReturnType<typeof issue>[]) => groupIssues(build([repo({ issues })]).repos[0]!.issues).map((g) => [g.title, g.issues.map((i) => i.number), g.folded]);

  it('en cours d\'abord, puis l\'ordre du tableau, et replie le plus tard et le terminé', () => {
    expect(groups(issue(1), issue(2, 'Done', 4), issue(3, 'Backlog', 0), issue(4, 'À valider', 3), issue(5, 'À faire', 1), issue(6, 'En cours', 2))).toEqual([
      ['En cours', [6], false],
      ['À faire', [5], false],
      ['À valider', [4], false],
      ['Sans état', [1], false],
      ['Backlog', [3], true],
      ['Done, à fermer', [2], true],
    ]);
  });

  it('sans aucun état connu : une seule liste', () => {
    expect(groups(issue(1), issue(2))).toEqual([['Ouvertes', [1, 2], false]]);
    expect(groups()).toEqual([]);
  });
});
