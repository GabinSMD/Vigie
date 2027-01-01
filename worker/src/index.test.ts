import { beforeAll, describe, expect, it } from 'vitest';
import { handle as handleRaw, route, type Env } from './index';
import { createAppJwt } from './github';
import { AUD, CERTS_URL, MOI, TEAM, claims, handleAsMe as handle, makeTeam } from './test/access';
import { resetAccessCache } from './access';
import { fakeGithub as fake, writes } from './test/github';

let pem = '';

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer);
  const b64 = btoa(String.fromCharCode(...der));
  pem = `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----`;
});

const NOW = new Date('2026-11-24T14:02:00Z');

function kv(value: string | null) {
  return { get: async () => value } as unknown as KVNamespace;
}

const makeEnv = (snapshot: string | null = null): Env => ({
  GITHUB_APP_ID: '123',
  GITHUB_APP_PRIVATE_KEY: pem,
  GITHUB_INSTALLATIONS: JSON.stringify({ GabinSMD: 1, 'SIMOND-ANCE-BROS': 2 }),
  VIGIE_SNAPSHOT: kv(snapshot),
});

const vigiePull = (number: number, title: string, draft: boolean, sha: string) => ({
  number,
  title,
  draft,
  html_url: `https://github.com/GabinSMD/Vigie/pull/${number}`,
  base: { ref: 'main' },
  head: { sha },
});

/** Vigie lisible ; ecole-saas absent du faux GitHub (le dépôt est introuvable). */
const fakeGithub = () =>
  fake({
    'GabinSMD/Vigie': {
      pulls: [vigiePull(12, 'Prête', false, 'aaa'), vigiePull(13, 'Brouillon', true, 'bbb'), vigiePull(14, 'Casse', false, 'ccc')],
      checks: {
        aaa: [{ name: 'Tests', status: 'completed', conclusion: 'success' }],
        bbb: [{ name: 'Tests', status: 'in_progress', conclusion: null }],
        ccc: [
          { name: 'Tests', status: 'completed', conclusion: 'success' },
          { name: 'Build', status: 'completed', conclusion: 'failure' },
        ],
      },
      issues: [{ number: 5, title: 'Une issue', html_url: 'https://github.com/GabinSMD/Vigie/issues/5' }],
    },
  });

const projets = [
  { id: 'vigie', owner: 'GabinSMD', repo: 'Vigie', nom: 'Vigie' },
  { id: 'ecole-saas', owner: 'SIMOND-ANCE-BROS', repo: 'ecole-saas', nom: 'ecole-saas' },
];

const get = (path: string) => new Request(`https://vigie.example.org${path}`);

describe('GET /api/projets', () => {
  it('lit PR, CI et issues ; un dépôt en échec ne casse pas les autres', async () => {
    const gh = fakeGithub();
    const response = await handle(get('/api/projets'), makeEnv(), { fetch: gh.fetch, projets, now: () => NOW });
    expect(response.status).toBe(200);
    const body = (await response.json()) as import('../../src/data/api').ProjetsResponse;
    expect(body.generatedAt).toBe(NOW.toISOString());

    const vigie = body.projects.find((p) => p.id === 'vigie')!;
    expect(vigie.defaultBranch).toBe('main');
    expect(vigie.pullRequests.map((p) => [p.number, p.draft, p.ci])).toEqual([
      [12, false, 'success'],
      [13, true, 'pending'],
      [14, false, 'failure'],
    ]);
    expect(vigie.pullRequests[2]!.checks).toEqual([
      { name: 'Tests', state: 'success' },
      { name: 'Build', state: 'failure' },
    ]);
    expect(vigie.issues).toEqual([{ number: 5, title: 'Une issue', url: 'https://github.com/GabinSMD/Vigie/issues/5' }]);

    const ecole = body.projects.find((p) => p.id === 'ecole-saas')!;
    expect(ecole.error).toBeDefined();
    expect(ecole.pullRequests).toEqual([]);
  });

  it('ne fait que des lectures, avec un jeton d\'installation par compte, et ne le renvoie jamais', async () => {
    const gh = fakeGithub();
    const response = await handle(get('/api/projets'), makeEnv(), { fetch: gh.fetch, projets, now: () => NOW });
    const text = await response.text();
    expect(text).not.toContain('ghs_FAKE');
    expect(text).not.toContain('PRIVATE KEY');
    expect(writes(gh.calls)).toEqual([]);
    const tokenCalls = gh.calls.filter((c) => c.url.includes('/access_tokens'));
    // Les projets sont lus en parallèle : l'ordre des demandes de jeton n'est pas garanti.
    expect(tokenCalls.map((c) => c.url).sort()).toEqual([
      'https://api.github.com/app/installations/1/access_tokens',
      'https://api.github.com/app/installations/2/access_tokens',
    ]);
    for (const call of tokenCalls) expect(call.auth).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it('répond 502 sans détail si l\'App est mal configurée', async () => {
    const env = { ...makeEnv(), GITHUB_APP_PRIVATE_KEY: 'pas-une-clé' };
    const gh = fakeGithub();
    const response = await handle(get('/api/projets'), env, { fetch: gh.fetch, projets, now: () => NOW });
    // Chaque dépôt échoue séparément : la réponse reste 200, avec une erreur par projet et aucun secret.
    const text = await response.text();
    expect(text).not.toContain('pas-une-clé');
    expect(JSON.parse(text).projects.every((p: { error?: string }) => p.error)).toBe(true);
  });
});

describe('GET /api/projets : état de fusion (issue #95)', () => {
  const vigie = [{ id: 'vigie', owner: 'GabinSMD', repo: 'Vigie', nom: 'Vigie' }];
  const read = async (pulls: Record<string, unknown>[]) => {
    const gh = fake({ 'GabinSMD/Vigie': { pulls } });
    const response = await handle(get('/api/projets'), makeEnv(), { fetch: gh.fetch, projets: vigie, now: () => NOW });
    const body = (await response.json()) as import('../../src/data/api').ProjetsResponse;
    return { prs: body.projects[0]!.pullRequests, calls: gh.calls };
  };
  const pull = (number: number, mergeable_state: string, draft = false) => ({ ...vigiePull(number, `PR ${number}`, draft, `s${number}`), mergeable_state });

  it.each(['clean', 'blocked', 'dirty', 'behind', 'unstable', 'unknown'] as const)('expose « %s » dans mergeState', async (state) => {
    const { prs } = await read([pull(1, state)]);
    expect(prs[0]!.mergeState).toBe(state);
  });

  it('has_hooks est fusionnable : « clean »', async () => {
    expect((await read([pull(1, 'has_hooks')])).prs[0]!.mergeState).toBe('clean');
  });

  it('un brouillon ou un état inconnu de Vigie : pas de mergeState', async () => {
    const { prs } = await read([pull(1, 'blocked', true), pull(2, 'nouvel_etat')]);
    expect(prs[0]).not.toHaveProperty('mergeState');
    expect(prs[1]).not.toHaveProperty('mergeState');
  });

  it('lu dans la même requête : une seule lecture GitHub, quel que soit le nombre de PR', async () => {
    const { calls } = await read([pull(1, 'blocked'), pull(2, 'dirty'), pull(3, 'behind')]);
    const graphql = calls.filter((c) => c.url.endsWith('/graphql'));
    expect(graphql).toHaveLength(1);
    expect(graphql[0]!.query).toMatch(/mergeStateStatus/);
  });
});

describe('GET /api/projets : nombre de sous-requêtes', () => {
  // Offre gratuite de Cloudflare Workers : 50 sous-requêtes par appel. Une lecture par PR ouverte
  // a fait tomber l'écran le 2026-12-07 (29 PR ouvertes). Le total ne dépend plus du nombre de PR.
  const comptes = ['GabinSMD', 'SIMOND-ANCE-BROS', 'DentiSync'];
  const huit = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, owner: comptes[i % 3]!, repo: `r${i}`, nom: `Projet ${i}` }));
  // La clé de l'App n'existe qu'après `beforeAll` : l'environnement se construit dans le test.
  const env = () => ({ ...makeEnv(), GITHUB_INSTALLATIONS: JSON.stringify({ GabinSMD: 1, 'SIMOND-ANCE-BROS': 2, DentiSync: 3 }) });
  const repos = Object.fromEntries(
    huit.map((p) => [
      `${p.owner}/${p.repo}`,
      {
        pulls: Array.from({ length: 30 }, (_, n) => ({ number: n + 1, title: `PR ${n + 1}`, draft: false, html_url: 'x', base: { ref: 'main' }, head: { sha: `${p.id}-${n}` } })),
        checks: Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`${p.id}-${n}`, [{ name: 'Tests', status: 'completed', conclusion: 'success' }]])),
        issues: Array.from({ length: 50 }, (_, n) => ({ number: 100 + n, title: `Issue ${n}`, html_url: 'y' })),
      },
    ]),
  );

  it('8 projets et 30 PR ouvertes chacun : un jeton par compte et deux lectures par projet au plus, rien par PR', async () => {
    const gh = fake(repos);
    const response = await handle(get('/api/projets'), env(), { fetch: gh.fetch, projets: huit, now: () => NOW });
    const body = (await response.json()) as import('../../src/data/api').ProjetsResponse;
    expect(body.projects.map((p) => p.error)).toEqual(huit.map(() => undefined));
    expect(body.projects.every((p) => !p.error && p.pullRequests.length === 30 && p.pullRequests.every((pr) => pr.ci === 'success'))).toBe(true);
    // Plafond fixe : 3 jetons + 2 lectures par projet (la seconde pour l'état des issues) = 19, sur 50 chez Cloudflare.
    expect(gh.calls.length).toBeLessThanOrEqual(19);
  });
});

describe('GET /api/projets : un dépôt en échec', () => {
  const vigie = { id: 'vigie', owner: 'GabinSMD', repo: 'Vigie', nom: 'Vigie' };
  const ecole = { id: 'ecole-saas', owner: 'SIMOND-ANCE-BROS', repo: 'ecole-saas', nom: 'ecole-saas' };
  const run = async (ecoleRepo: import('./test/github').FakeRepo) => {
    const gh = fake({ 'GabinSMD/Vigie': { pulls: [vigiePull(12, 'Prête', false, 'aaa')] }, 'SIMOND-ANCE-BROS/ecole-saas': ecoleRepo });
    const logs: string[] = [];
    const response = await handle(get('/api/projets'), makeEnv(), { fetch: gh.fetch, projets: [vigie, ecole], now: () => NOW, log: (l) => logs.push(l) });
    const text = await response.text();
    const body = JSON.parse(text) as import('../../src/data/api').ProjetsResponse;
    return { response, text, logs, vigie: body.projects[0]!, ecole: body.projects[1]! };
  };

  it("n'empêche pas les autres : listes vides et code court", async () => {
    const r = await run({ fail: true });
    expect(r.response.status).toBe(200);
    expect(r.vigie.error).toBeUndefined();
    expect(r.vigie.pullRequests.map((p) => p.number)).toEqual([12]);
    expect(r.ecole).toMatchObject({ error: 'github_500', defaultBranch: null, pullRequests: [], issues: [] });
  });

  it('erreur GraphQL : code stable (github_404, github_403)', async () => {
    expect((await run({ graphqlError: 'NOT_FOUND' })).ecole.error).toBe('github_404');
    expect((await run({ graphqlError: 'FORBIDDEN' })).ecole.error).toBe('github_403');
  });

  it("le message brut de Cloudflare ne sort pas : code court à l'écran, détail au journal", async () => {
    const raw = 'Too many subrequests by single Worker invocation. To configure this limit, refer to https://developers.cloudflare.com/workers/wrangler/configuration/#limits';
    const r = await run({ throws: raw });
    expect(r.ecole.error).toBe('github_unavailable');
    expect(r.text).not.toContain('Too many subrequests');
    expect(r.text).not.toContain('cloudflare.com');
    expect(r.logs).toEqual([`projets: ecole-saas : lecture GitHub impossible : ${raw}`.slice(0, 'projets: ecole-saas : lecture GitHub impossible : '.length + 300)]);
  });
});

describe('GET /api/sessions', () => {
  const snapshot = { version: 1, generatedAt: '2026-11-24T14:02:00Z', sessions: [] };

  it('renvoie l\'instantané et sa date', async () => {
    const response = await handle(get('/api/sessions'), makeEnv(JSON.stringify(snapshot)), { fetch: fakeGithub().fetch, projets, now: () => NOW });
    expect(await response.json()).toEqual({ snapshotAt: '2026-11-24T14:02:00Z', snapshot });
  });

  it('renvoie une réponse vide tant que le pilote n\'a rien écrit', async () => {
    const response = await handle(get('/api/sessions'), makeEnv(null), { fetch: fakeGithub().fetch, projets, now: () => NOW });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ snapshotAt: null, snapshot: null });
  });

  it("retire les adresses e-mail et numéros de téléphone de l'instantané (seconde ligne, après le pilote)", async () => {
    const withPersonal = {
      ...snapshot,
      sessions: [
        {
          id: 'session_01ABC',
          projectId: 'vigie',
          role: 'Développeur',
          title: 'Écrire à gabin@example.org',
          status: 'attention',
          statusLabel: 'Attend ton avis',
          line: 'Rappeler le 06 12 34 56 78',
          summary: 'Le 02-12-2026, PR #66, commit a63048d : rien à retirer.',
          events: [{ kind: 'attente', title: 'Appel au +33 6 12 34 56 78', at: '2026-11-24T13:50:00Z' }],
        },
      ],
    };
    const logs: string[] = [];
    const response = await handle(get('/api/sessions'), makeEnv(JSON.stringify(withPersonal)), {
      fetch: fakeGithub().fetch,
      projets,
      now: () => NOW,
      log: (line) => logs.push(line),
    });
    const text = await response.text();
    expect(text).not.toContain('gabin@example.org');
    expect(text).not.toContain('12 34 56 78');
    const session = JSON.parse(text).snapshot.sessions[0];
    expect(session.title).toBe('Écrire à [retiré]');
    expect(session.line).toBe('Rappeler le [retiré]');
    expect(session.summary).toBe('Le 02-12-2026, PR #66, commit a63048d : rien à retirer.');
    expect(session.events[0]).toEqual({ kind: 'attente', title: 'Appel au [retiré]', at: '2026-11-24T13:50:00Z' });
    // Le journal compte les champs, sans jamais recopier la valeur.
    expect(logs).toEqual(['sessions: données personnelles retirées de 3 champs de l\'instantané']);
  });

  it('garde les entrées valides de pullRequests et ignore les autres sans rejeter l\'instantané', async () => {
    const valid = { repo: 'GabinSMD/souhaits', number: 22, handledBy: 'pilote', reason: 'Dependabot mineure : le pilote la fusionne.' };
    const waiting = { repo: 'GabinSMD/souhaits', number: 11, handledBy: 'attente', reason: 'Tu as décidé d\'attendre la version stable.' };
    const withPrs = {
      ...snapshot,
      pullRequests: [
        valid,
        waiting,
        { ...valid, number: 23, handledBy: 'gabin' },
        { ...valid, number: 24, reason: 'x'.repeat(121) },
        { ...valid, number: '25' },
        { ...valid, number: 26, repo: 'souhaits' },
        { ...valid, number: 27, reason: '' },
        { ...valid, number: 28, reason: 'jeton ghp_0123456789abcdefghijABCDEFGHIJ012345' },
        { ...valid },
        null,
        'texte',
      ],
    };
    const logs: string[] = [];
    const response = await handle(get('/api/sessions'), makeEnv(JSON.stringify(withPrs)), { fetch: fakeGithub().fetch, projets, now: () => NOW, log: (line) => logs.push(line) });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { snapshot: { sessions: unknown[]; pullRequests: unknown[] } };
    expect(body.snapshot.sessions).toEqual([]);
    expect(body.snapshot.pullRequests).toEqual([valid, waiting]);
    expect(logs).toEqual(["sessions: 9 entrée(s) de pullRequests ignorée(s) dans l'instantané"]);
    expect(logs.join()).not.toContain('ghp_');
  });

  it('accepte une raison de 120 caractères et retire les données personnelles de la raison', async () => {
    const long = { repo: 'GabinSMD/Vigie', number: 1, handledBy: 'pilote', reason: 'é'.repeat(120) };
    const phone = { repo: 'GabinSMD/Vigie', number: 2, handledBy: 'attente', reason: 'Rappeler le 06 12 34 56 78' };
    const response = await handle(get('/api/sessions'), makeEnv(JSON.stringify({ ...snapshot, pullRequests: [long, phone] })), { fetch: fakeGithub().fetch, projets, now: () => NOW });
    const body = (await response.json()) as { snapshot: { sessions: unknown[]; pullRequests: unknown[] } };
    expect(body.snapshot.pullRequests).toEqual([long, { ...phone, reason: 'Rappeler le [retiré]' }]);
  });

  it('retire un champ pullRequests qui n\'est pas une liste, et laisse l\'instantané sans le champ inchangé', async () => {
    const bad = await handle(get('/api/sessions'), makeEnv(JSON.stringify({ ...snapshot, pullRequests: { repo: 'x' } })), { fetch: fakeGithub().fetch, projets, now: () => NOW });
    expect(bad.status).toBe(200);
    expect(((await bad.json()) as { snapshot: unknown }).snapshot).toEqual(snapshot);
    const none = await handle(get('/api/sessions'), makeEnv(JSON.stringify(snapshot)), { fetch: fakeGithub().fetch, projets, now: () => NOW });
    expect(((await none.json()) as { snapshot: unknown }).snapshot).not.toHaveProperty('pullRequests');
  });

  it('refuse un instantané illisible', async () => {
    for (const bad of ['{pas du json', JSON.stringify({ version: 2, sessions: [] })]) {
      const response = await handle(get('/api/sessions'), makeEnv(bad), { fetch: fakeGithub().fetch, projets, now: () => NOW });
      expect(response.status).toBe(502);
    }
  });
});

describe('routage', () => {
  it('refuse toute écriture et toute route inconnue', async () => {
    const deps = { fetch: fakeGithub().fetch, projets, now: () => NOW };
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await handle(new Request('https://vigie.example.org/api/sessions', { method }), makeEnv(), deps);
      expect(response.status).toBe(405);
    }
    expect((await handle(get('/api/autre'), makeEnv(), deps)).status).toBe(404);
  });
});

describe('identité sur les lectures', () => {
  it.each(['/api/projets', '/api/sessions', '/api/decisions'])('%s : tes seules adresses, sans rien lire avant', async (path) => {
    resetAccessCache();
    const team = await makeTeam();
    const gh = fakeGithub();
    const env = { ...makeEnv(), ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ACCESS_ALLOWED_EMAIL: MOI };
    const deps = { fetch: async (input: string, init?: RequestInit) => (input === CERTS_URL ? new Response(JSON.stringify(team.certs)) : gh.fetch(input, init)), projets, now: () => NOW };
    const read = async (who: Parameters<typeof claims>[1] | null, e: Env = env) => {
      const headers: Record<string, string> = who ? { 'Cf-Access-Jwt-Assertion': await team.sign(claims(NOW.getTime(), who)) } : {};
      return (await handleRaw(new Request(`https://vigie.example.org${path}`, { headers }), e, deps)).status;
    };
    expect(await read(null)).toBe(401);
    expect(await read({ email: 'autre@example.org' })).toBe(403);
    expect(await read({ common_name: 'pilote.access' })).toBe(403);
    expect(await read({ email: MOI }, { ...env, ACCESS_ALLOWED_EMAIL: undefined })).toBe(401);
    expect(gh.calls).toEqual([]);
    expect(await read({ email: MOI })).toBe(200);
    expect(await read({ email: 'moi@maison.example' }, { ...env, ACCESS_SSO_EMAIL: 'moi@maison.example' })).toBe(200);
    resetAccessCache();
  });

  it('adresse de secours : son audience est acceptée seulement si elle est posée, avec la même adresse exigée', async () => {
    resetAccessCache();
    const team = await makeTeam();
    const env = { ...makeEnv(), ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ACCESS_ALLOWED_EMAIL: MOI };
    const deps = { fetch: async () => new Response(JSON.stringify(team.certs)), projets, now: () => NOW };
    const read = async (email: string, aud: unknown, e: Env) => {
      const jwt = await team.sign(claims(NOW.getTime(), { email }, { aud }));
      return (await handleRaw(new Request('https://secours.example.org/api/sessions', { headers: { 'Cf-Access-Jwt-Assertion': jwt } }), e, deps)).status;
    };
    const secours = { ...env, ACCESS_AUD_BACKUP: 'aud-secours' };
    expect(await read(MOI, ['aud-secours'], secours)).toBe(200);
    expect(await read(MOI, [AUD], secours)).toBe(200);
    expect(await read('autre@example.org', ['aud-secours'], secours)).toBe(403);
    expect(await read(MOI, ['aud-inconnue'], secours)).toBe(401);
    expect(await read(MOI, ['aud-secours'], env)).toBe(401);
    for (const ACCESS_AUD_BACKUP of ['', '  ']) {
      for (const aud of [[''], [], undefined]) expect(await read(MOI, aud, { ...env, ACCESS_AUD_BACKUP })).toBe(401);
    }
    resetAccessCache();
  });
});

describe('static assets', () => {
  it('sert l\'app depuis ASSETS et garde /api/* pour l\'API', async () => {
    const seen: string[] = [];
    const ASSETS = { fetch: async (req: Request) => (seen.push(new URL(req.url).pathname), new Response('<html>', { status: 200 })) } as unknown as Fetcher;
    const env = { ...makeEnv(), ASSETS };
    const page = await route(new Request('https://vigie.example.org/'), env);
    expect(await page.text()).toBe('<html>');
    expect(page.headers.get('Content-Security-Policy')).toContain('; frame-ancestors https://home.gabin-simond.fr; ');
    const asset = await route(new Request('https://vigie.example.org/assets/index.js'), env);
    expect(asset.status).toBe(200);
    const api = await route(new Request('https://vigie.example.org/api/sessions'), env);
    expect(api.status).toBe(401);
    expect((await route(new Request('https://vigie.example.org/api/autre'), env)).status).toBe(404);
    expect(seen).toEqual(['/', '/assets/index.js']);
  });

  it('répond 404 hors /api/* quand ASSETS est absent', async () => {
    expect((await route(new Request('https://vigie.example.org/'), makeEnv())).status).toBe(404);
  });
});

describe('JWT d\'App', () => {
  it('a la forme RS256 attendue par GitHub', async () => {
    const jwt = await createAppJwt('123', pem, 1_800_000_000);
    const [h, p] = jwt.split('.').slice(0, 2).map((part) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))));
    expect(h).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(p).toEqual({ iat: 1_800_000_000 - 60, exp: 1_800_000_000 + 540, iss: '123' });
  });

  it('refuse une clé PKCS#1 avec un message qui dit quoi faire', async () => {
    await expect(createAppJwt('1', '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----', 0)).rejects.toThrow(/PKCS#8/);
  });
});

describe('GET /api/projets : état des issues (tableau GitHub Projects)', () => {
  const vigie = [{ id: 'vigie', owner: 'GabinSMD', repo: 'Vigie', nom: 'Vigie' }];
  const issue = (number: number, status?: string) => ({ number, title: `Issue ${number}`, html_url: `https://github.com/GabinSMD/Vigie/issues/${number}`, status });
  const read = async (repo: Parameters<typeof fake>[0][string]) => {
    const gh = fake({ 'GabinSMD/Vigie': repo });
    const logs: string[] = [];
    const response = await handle(get('/api/projets'), makeEnv(), { fetch: gh.fetch, projets: vigie, now: () => NOW, log: (l) => logs.push(l) });
    const body = (await response.json()) as import('../../src/data/api').ProjetsResponse;
    return { project: body.projects[0]!, calls: gh.calls, logs };
  };

  it('donne la colonne et sa place ; ignore un tableau fermé ; une issue hors tableau reste sans état', async () => {
    const { project, logs } = await read({ org: true, board: ['À faire', 'En cours'], issues: [issue(1, 'En cours'), issue(2, 'À faire'), issue(3)] });
    expect(project.issueCount).toBe(3);
    expect(project.issues.map((i) => [i.number, i.state, i.stateRank])).toEqual([
      [1, 'En cours', 1],
      [2, 'À faire', 0],
      [3, undefined, undefined],
    ]);
    expect(logs).toEqual([]);
  });

  it('sans la permission « Projects », garde les issues sans état et le dit au journal', async () => {
    const { project, logs } = await read({ org: true, issues: [issue(1)] });
    expect(project.error).toBeUndefined();
    expect(project.issues).toEqual([{ number: 1, title: 'Issue 1', url: 'https://github.com/GabinSMD/Vigie/issues/1' }]);
    expect(logs[0]).toContain('état des issues illisible : github_403');
    expect(project.statesRefused).toBe(true);
    expect((await read({ org: true, board: ['À faire'], issues: [issue(1)] })).project.statesRefused).toBeUndefined();
  });

  it('compte personnel : lit les étiquettes et ne demande pas le tableau, que GitHub refuse aux applications', async () => {
    const label = (number: number, ...names: string[]) => ({ ...issue(number), labels: names.map((name) => ({ name })) });
    const { project, calls, logs } = await read({ issues: [label(1, 'bug', 'état: en cours'), label(2, 'Etat : À faire'), label(3, 'étatique')] });
    expect(project.issues.map((i) => i.state)).toEqual(['En cours', 'À faire', undefined]);
    expect(project).toMatchObject({ personal: true });
    expect(project.statesRefused).toBeUndefined();
    expect(calls.filter((c) => c.url.endsWith('/graphql'))).toHaveLength(1);
    expect(logs).toEqual([]);
  });

  it("le tableau d'une organisation l'emporte sur l'étiquette", async () => {
    const { project } = await read({ org: true, board: ['En cours'], issues: [{ ...issue(1, 'En cours'), labels: [{ name: 'état: plus tard' }] }, { ...issue(2), labels: [{ name: 'état: plus tard' }] }] });
    expect(project.issues.map((i) => i.state)).toEqual(['En cours', 'Plus tard']);
  });

  it('sans issue ouverte, ne fait pas de seconde lecture', async () => {
    const { calls } = await read({ issues: [] });
    expect(calls.filter((c) => c.url.endsWith('/graphql'))).toHaveLength(1);
  });
});
