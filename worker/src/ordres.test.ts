import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Decision, DecisionsResponse, Ordre, OrdreResponse, OrdresResponse } from '../../src/data/api';
import { SECRET_WARNING, orderExpiresAt } from '../../src/data/ordre';
import { CERTS_FORCE_MIN_MS, resetAccessCache, teamIssuer, verifyAccess } from './access';
import { configured, handle, type Deps, type Env } from './index';
import { ABANDONED_REASON, ANSWER_BATCH, MESSAGES, REPLACED_ABANDONED_REASON, TAKEN_TTL_MS, attachAnswers, newOrdreId } from './ordres';
import { AUD, CERTS_URL, TEAM, claims, makeTeam, type TestTeam } from './test/access';
import { fakeD1 } from './test/d1';

/** 14 h 05 à Paris. */
const NOW = new Date('2026-11-26T13:05:00Z');
const GABIN = { email: 'gabin@example.org' };
const PILOTE = { common_name: 'client-id-test.access' };
/** Jeton factice, généré pour les tests. */
const PILOT_TOKEN = `test-${crypto.randomUUID()}`;

let team: TestTeam;
let other: TestTeam;
let pem = '';

beforeAll(async () => {
  team = await makeTeam();
  other = await makeTeam('kid-test-1'); // Même kid, autre clé : signature fausse.
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer);
  pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der)).match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----`;
});

beforeEach(() => resetAccessCache());

const snapshot = {
  version: 1,
  generatedAt: '2026-11-26T12:00:00Z',
  sessions: [
    {
      id: 'session_01ABC',
      projectId: 'vigie',
      role: 'Développeur',
      ref: '#1039',
      title: 'Critère de reprise',
      status: 'attention',
      statusLabel: 'Attend toi',
      line: 'Attend ta réponse',
      summary: '',
      events: [],
      questions: [
        {
          id: '1039-critere-reprise',
          title: 'Quel critère pour reprendre les mises en production sur staging ?',
          detail: 'Les tests échouent 1 fois sur 10.',
          prRef: '#1039',
          options: [
            { id: 'trois-verts', label: "3 passages verts d'affilée" },
            { id: 'taux', label: "Moins de 2 % d'échecs" },
          ],
          recommended: 'trois-verts',
          reversible: true,
          topic: 'technique',
          freeText: 'facultatif',
          links: [{ kind: 'pr', number: 1039 }, { kind: 'issue', number: 1020 }],
          blocking: true,
        },
        {
          id: 'nom-depot',
          title: 'Quel nom pour le dépôt ?',
          detail: 'Le dépôt finaliste reste à créer.',
          prRef: '',
          options: [
            { id: 'finaliste', label: 'finaliste' },
            { id: 'autre', label: 'Un autre nom' },
          ],
          reversible: false,
          freeText: 'obligatoire',
        },
        { id: 'oui-non-simple', title: 'On garde le thème sombre ?', detail: 'Question simple.', prRef: '', reversible: true, freeText: 'non' },
        {
          id: 'test-android',
          title: 'As-tu fait le test Android ?',
          detail: 'Il faut le téléphone.',
          prRef: '',
          kind: 'action',
          options: [
            { id: 'fait', label: 'Fait, ça marche' },
            { id: 'pas-encore', label: 'Pas encore' },
          ],
          reversible: true,
        },
      ],
      deliverables: [{ id: 'livrable-ecran', title: "L'écran des décisions" }],
    },
  ],
};

const projets = [{ id: 'vigie', owner: 'GabinSMD', repo: 'Vigie', nom: 'Vigie' }];

const kv = (value: string | null) => ({ get: async () => value }) as unknown as KVNamespace;

/** GitHub (aucune issue ni PR) et certificats Access simulés : jamais de réseau. */
function fakeFetch(calls: string[] = []): Deps['fetch'] {
  return async (input) => {
    calls.push(input);
    if (input === CERTS_URL) return new Response(JSON.stringify(team.certs), { status: 200 });
    if (input.includes('/app/installations/')) return new Response(JSON.stringify({ token: 'ghs_FAKE', expires_at: '2026-11-26T15:00:00Z' }), { status: 200 });
    if (input.includes('/issues?') || input.includes('/pulls?')) return new Response('[]', { status: 200 });
    return new Response('{}', { status: 404 });
  };
}

function setup(overrides: Partial<Env> = {}) {
  const { d1, sqlite } = fakeD1();
  const logs: string[] = [];
  let now = NOW;
  const env: Env = {
    GITHUB_APP_ID: '1',
    GITHUB_APP_PRIVATE_KEY: pem,
    GITHUB_INSTALLATIONS: JSON.stringify({ GabinSMD: 1 }),
    VIGIE_SNAPSHOT: kv(JSON.stringify(snapshot)),
    VIGIE_DB: d1,
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    PILOT_TOKEN,
    ACCESS_ALLOWED_EMAIL: 'Gabin@Example.org ',
    ACCESS_PILOT_CLIENT_ID: PILOTE.common_name,
    ...overrides,
  };
  const deps: Deps = { fetch: fakeFetch(), projets, now: () => now, log: (l) => logs.push(l) };
  const count = (table: 'ordres' | 'journal') => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  const dump = () => JSON.stringify([sqlite.prepare('SELECT * FROM ordres').all(), sqlite.prepare('SELECT * FROM journal').all()]);
  const journal = () => sqlite.prepare('SELECT * FROM journal ORDER BY seq').all() as Record<string, unknown>[];
  return { env, deps, sqlite, logs, count, dump, journal, setNow: (d: Date) => (now = d) };
}

type Ctx = ReturnType<typeof setup>;

const url = (path: string) => `https://vigie.example.org${path}`;

async function asUser(ctx: Ctx, body: unknown, who: { email: string } | { common_name: string } = GABIN) {
  const jwt = await team.sign(claims(ctx.deps.now().getTime(), who));
  return handle(
    new Request(url('/api/ordres'), { method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': jwt, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    ctx.env,
    ctx.deps,
  );
}

async function asPilot(ctx: Ctx, method: 'GET' | 'PATCH', path: string, body?: unknown, token: string | null = PILOT_TOKEN) {
  const jwt = await team.sign(claims(ctx.deps.now().getTime(), PILOTE));
  const headers: Record<string, string> = { 'Cf-Access-Jwt-Assertion': jwt, 'Content-Type': 'application/json' };
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  return handle(new Request(url(path), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), ctx.env, ctx.deps);
}

const answer = (decisionId: string, optionId: string, text?: string) => ({ type: 'repondre', projectId: 'vigie', decisionId, optionId, ...(text !== undefined ? { text } : {}) });

async function created(response: Response): Promise<Ordre> {
  expect(response.status).toBe(201);
  return ((await response.json()) as OrdreResponse).ordre;
}

describe('POST /api/ordres : contrôle 1, identité Access', () => {
  it('refuse sans en-tête, avec une signature fausse, une autre audience, un autre émetteur ou un jeton expiré (401)', async () => {
    const ctx = setup();
    const t = NOW.getTime();
    const bad = [
      undefined,
      'pas.un.jwt',
      await other.sign(claims(t, GABIN)),
      await team.sign(claims(t, GABIN, { aud: ['autre-application'] })),
      await team.sign(claims(t, GABIN, { iss: 'https://autre.cloudflareaccess.com' })),
      await team.sign(claims(t, GABIN, { exp: Math.floor(t / 1000) - 120 })),
      await team.sign(claims(t, GABIN, { nbf: Math.floor(t / 1000) + 600 })),
      await team.sign(claims(t, GABIN), { alg: 'HS256' }),
      await team.sign(claims(t, GABIN), { kid: 'kid-inconnu' }),
      await team.sign(claims(t, { email: '' })),
    ];
    for (const jwt of bad) {
      const headers: Record<string, string> = jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {};
      const response = await handle(new Request(url('/api/ordres'), { method: 'POST', headers, body: JSON.stringify(answer('1039-critere-reprise', 'trois-verts')) }), ctx.env, ctx.deps);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: 'unauthorized' });
    }
    expect(ctx.count('ordres')).toBe(0);
    // Le journal du Worker dit pourquoi, jamais le jeton.
    expect(ctx.logs.join('\n')).not.toMatch(/eyJ/);
  });

  it("refuse tant qu'Access n'est pas configuré (valeurs factices ou absentes)", async () => {
    for (const env of [{ ACCESS_TEAM_DOMAIN: undefined }, { ACCESS_AUD: '' }, { ACCESS_TEAM_DOMAIN: 'exemple.org' }]) {
      const ctx = setup(env);
      expect((await asUser(ctx, answer('1039-critere-reprise', 'trois-verts'))).status).toBe(401);
    }
  });

  it('le pilote (jeton de service) ne peut pas créer d\'ordre (403)', async () => {
    const ctx = setup();
    const response = await asUser(ctx, answer('1039-critere-reprise', 'trois-verts'), PILOTE);
    expect(response.status).toBe(403);
    expect(ctx.count('ordres')).toBe(0);
  });
});

describe('POST et PATCH /api/ordres : requêtes intersites (CSRF) et rôles', () => {
  const post = async (ctx: Ctx, headers: Record<string, string>) => {
    const jwt = await team.sign(claims(NOW.getTime(), GABIN));
    return handle(
      new Request(url('/api/ordres'), { method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': jwt, ...headers }, body: JSON.stringify(answer('1039-critere-reprise', 'trois-verts')) }),
      ctx.env,
      ctx.deps,
    );
  };

  it('415 sans `Content-Type: application/json` (formulaire « simple »), rien écrit', async () => {
    const ctx = setup();
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      expect((await post(ctx, { 'Content-Type': type })).status).toBe(415);
    }
    expect((await post(ctx, {})).status).toBe(415);
    expect(ctx.count('ordres')).toBe(0);
    expect(ctx.count('journal')).toBe(0);
  });

  it('403 si `Origin` ou `Sec-Fetch-Site` désignent un autre site, rien écrit ; même origine acceptée', async () => {
    const ctx = setup();
    const json = { 'Content-Type': 'application/json' };
    expect((await post(ctx, { ...json, Origin: 'https://attaquant.example.com' })).status).toBe(403);
    expect((await post(ctx, { ...json, Origin: 'null' })).status).toBe(403);
    expect((await post(ctx, { ...json, 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await post(ctx, { ...json, 'Sec-Fetch-Site': 'same-site' })).status).toBe(403);
    expect(ctx.count('ordres')).toBe(0);
    expect(ctx.count('journal')).toBe(0);
    expect((await post(ctx, { 'Content-Type': 'application/json; charset=utf-8', Origin: 'https://vigie.example.org', 'Sec-Fetch-Site': 'same-origin' })).status).toBe(201);
  });

  it('PATCH du pilote : même garde (415 et 403), ordre inchangé', async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    const jwt = await team.sign(claims(NOW.getTime(), PILOTE));
    const patch = (headers: Record<string, string>) =>
      handle(
        new Request(url(`/api/ordres/${ordre.id}`), {
          method: 'PATCH',
          headers: { 'Cf-Access-Jwt-Assertion': jwt, Authorization: `Bearer ${PILOT_TOKEN}`, ...headers },
          body: JSON.stringify({ status: 'pris' }),
        }),
        ctx.env,
        ctx.deps,
      );
    expect((await patch({ 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await patch({ 'Content-Type': 'application/json', Origin: 'https://attaquant.example.com' })).status).toBe(403);
    expect(ctx.sqlite.prepare('SELECT status FROM ordres').all()).toEqual([{ status: 'en_attente' }]);
  });

  it('D2 : une autre adresse, même avec un JWT valide, reçoit 403 et rien n\'est écrit', async () => {
    const ctx = setup();
    const response = await asUser(ctx, answer('1039-critere-reprise', 'trois-verts'), { email: 'intrus@example.com' });
    expect(response.status).toBe(403);
    // Message propre à l'adresse, pas celui du jeton de service.
    expect(await response.json()).toEqual({ error: 'forbidden', message: MESSAGES.adresse_non_autorisee });
    expect(ctx.count('ordres')).toBe(0);
    expect(ctx.count('journal')).toBe(0);
    // Pas de comparaison par suffixe ni par inclusion.
    expect((await asUser(ctx, answer('1039-critere-reprise', 'trois-verts'), { email: 'xgabin@example.org' })).status).toBe(403);
    expect((await asUser(ctx, answer('1039-critere-reprise', 'trois-verts'), { email: 'gabin@example.org.evil.com' })).status).toBe(403);
    expect(ctx.count('ordres')).toBe(0);
  });

  it('ACCESS_ALLOWED_EMAIL absente ou factice : 401 access_not_configured', async () => {
    for (const ACCESS_ALLOWED_EMAIL of [undefined, '  ', 'a-remplacer@example.org', ' A-Remplacer@example.org ']) {
      const ctx = setup({ ACCESS_ALLOWED_EMAIL });
      const response = await asUser(ctx, answer('1039-critere-reprise', 'trois-verts'));
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: 'access_not_configured' });
    }
  });

  it('routes du pilote : une connexion personnelle avec le bon jeton reçoit 403 (GET et PATCH)', async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    const jwt = await team.sign(claims(NOW.getTime(), GABIN));
    const headers = { 'Cf-Access-Jwt-Assertion': jwt, Authorization: `Bearer ${PILOT_TOKEN}`, 'Content-Type': 'application/json' };
    expect((await handle(new Request(url('/api/ordres'), { headers }), ctx.env, ctx.deps)).status).toBe(403);
    const patch = new Request(url(`/api/ordres/${ordre.id}`), { method: 'PATCH', headers, body: JSON.stringify({ status: 'pris' }) });
    expect((await handle(patch, ctx.env, ctx.deps)).status).toBe(403);
    expect(ctx.sqlite.prepare('SELECT status FROM ordres').all()).toEqual([{ status: 'en_attente' }]);
  });

  it('routes du pilote : un autre jeton de service reçoit 403 ; ACCESS_PILOT_CLIENT_ID absent : 401', async () => {
    const ctx = setup();
    const jwt = await team.sign(claims(NOW.getTime(), { common_name: 'autre-client.access' }));
    const headers = { 'Cf-Access-Jwt-Assertion': jwt, Authorization: `Bearer ${PILOT_TOKEN}` };
    expect((await handle(new Request(url('/api/ordres'), { headers }), ctx.env, ctx.deps)).status).toBe(403);
    for (const ACCESS_PILOT_CLIENT_ID of [undefined, 'a-remplacer.access']) {
      const ctx2 = setup({ ACCESS_PILOT_CLIENT_ID });
      const response = await asPilot(ctx2, 'GET', '/api/ordres');
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: 'access_not_configured' });
    }
  });

  it('configured : écarte les valeurs absentes, vides ou factices, garde les vraies', () => {
    for (const value of [undefined, '', '  ', 'a-remplacer', 'a-remplacer.access', 'a-remplacer@example.org', 'A-REMPLACER.cloudflareaccess.com']) {
      expect(configured(value)).toBeNull();
    }
    expect(configured(' abc123.access ')).toBe('abc123.access');
    expect(configured('a-remplacerx@example.org')).toBe('a-remplacerx@example.org');
  });
});

describe('POST /api/ordres : contrôles 2 et 3', () => {
  it('404 pour une décision ou un projet inconnus', async () => {
    const ctx = setup();
    expect((await asUser(ctx, answer('inconnue', 'oui'))).status).toBe(404);
    expect((await asUser(ctx, { ...answer('1039-critere-reprise', 'trois-verts'), projectId: 'autre' })).status).toBe(404);
    expect(ctx.count('ordres')).toBe(0);
  });

  it('422 pour un type hors de la liste fermée', async () => {
    const ctx = setup();
    const response = await asUser(ctx, { ...answer('1039-critere-reprise', 'trois-verts'), type: 'fusionner' });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: 'type_inconnu' });
  });

  it('400 pour un corps illisible', async () => {
    const ctx = setup();
    const jwt = await team.sign(claims(NOW.getTime(), GABIN));
    const response = await handle(
      new Request(url('/api/ordres'), { method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': jwt, 'Content-Type': 'application/json' }, body: '{pas du json' }),
      ctx.env,
      ctx.deps,
    );
    expect(response.status).toBe(400);
  });

  it.each([
    ['option inconnue', answer('1039-critere-reprise', 'manuel'), 'option_inconnue'],
    ['texte obligatoire manquant', answer('nom-depot', 'autre', '   '), 'texte_manquant'],
    ['texte alors que freeText vaut non', answer('oui-non-simple', 'oui', 'précision'), 'texte_interdit'],
    ['texte trop long', answer('1039-critere-reprise', 'taux', 'é'.repeat(2001)), 'texte_trop_long'],
  ])('422 : %s', async (_name, body, error) => {
    const ctx = setup();
    const response = await asUser(ctx, body);
    expect(response.status).toBe(422);
    const json = (await response.json()) as { error: string; message: string };
    expect(json.error).toBe(error);
    expect(json.message).toBeTruthy();
    expect(ctx.count('ordres')).toBe(0);
    expect(ctx.count('journal')).toBe(0);
  });

  it("422 avec le message de l'écran pour un texte qui ressemble à un secret, et rien n'est stocké ni journalisé", async () => {
    const ctx = setup();
    const secret = `ghp_${'A1b2C3d4'.repeat(5)}`;
    const response = await asUser(ctx, answer('1039-critere-reprise', 'taux', `voici la clé ${secret}`));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'secret', message: SECRET_WARNING });
    expect(ctx.count('ordres')).toBe(0);
    expect(ctx.count('journal')).toBe(0);
    expect(ctx.dump()).not.toContain(secret);
    expect(ctx.logs.join('\n')).not.toContain(secret);
  });
});

describe('POST /api/ordres : écriture', () => {
  it("crée l'ordre : id, target, question et option recopiés depuis la décision, expiration D10, journal", async () => {
    const ctx = setup();
    const ordre = await created(
      await asUser(ctx, { ...answer('1039-critere-reprise', 'trois-verts', "  D'accord, mais on repasse au taux.  "), target: { kind: 'issue', number: 1 }, id: 'ord_FAUX', by: 'pirate' }),
    );
    expect(ordre).toMatchObject({
      type: 'repondre',
      createdAt: '2026-11-26T13:05:00.000Z',
      expiresAt: '2026-11-26T16:05:00.000Z',
      by: 'gabin',
      projectId: 'vigie',
      decisionId: '1039-critere-reprise',
      question: 'Quel critère pour reprendre les mises en production sur staging ?',
      target: { kind: 'session', id: 'session_01ABC', fallbackIssue: 1020 },
      optionId: 'trois-verts',
      optionLabel: "3 passages verts d'affilée",
      text: "D'accord, mais on repasse au taux.",
      status: 'en_attente',
    });
    expect(ordre.id).toMatch(/^ord_[0-9A-Z]{22}$/);
    expect(ctx.journal()).toEqual([
      expect.objectContaining({ who: 'gabin@example.org', action: 'creer', ordre_id: ordre.id, decision_id: '1039-critere-reprise', option_id: 'trois-verts', result: 'en_attente' }),
    ]);
    // Le journal ne recopie jamais le texte ; l'adresse n'y est que dans `who`, jamais dans l'ordre.
    expect(JSON.stringify(ctx.journal())).not.toContain('repasse');
    expect(JSON.stringify(ordre)).not.toContain('@');
    expect(ctx.sqlite.prepare('SELECT by FROM ordres').all()).toEqual([{ by: 'gabin' }]);
  });

  it('accepte un oui/non sans texte, et la réponse à un livrable', async () => {
    const ctx = setup();
    expect((await created(await asUser(ctx, answer('oui-non-simple', 'non')))).text).toBeUndefined();
    expect((await created(await asUser(ctx, answer('livrable-ecran', 'oui')))).target).toEqual({ kind: 'session', id: 'session_01ABC' });
  });

  it('remplace la réponse encore en attente (« Modifier »), une seule réponse active', async () => {
    const ctx = setup();
    const first = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    ctx.setNow(new Date(NOW.getTime() + 60_000));
    const second = await created(await asUser(ctx, answer('1039-critere-reprise', 'taux', 'Finalement le taux.')));
    const rows = ctx.sqlite.prepare('SELECT id, status, reason FROM ordres ORDER BY created_at').all();
    expect(rows).toEqual([
      { id: first.id, status: 'refuse', reason: 'Remplacée par une nouvelle réponse.' },
      { id: second.id, status: 'en_attente', reason: null },
    ]);
    expect(ctx.journal().map((j) => [j.action, j.result])).toEqual([
      ['creer', 'en_attente'],
      ['remplacer', `remplace ${first.id}`],
    ]);
  });

  it('409 « Déjà transmise » une fois l\'ordre pris par le pilote', async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' })).status).toBe(200);
    const response = await asUser(ctx, answer('1039-critere-reprise', 'taux'));
    expect(response.status).toBe(409);
    // La réponse prise est renvoyée : la carte l'affiche « Envoyée », non modifiable, au lieu de « Refusée ».
    expect(await response.json()).toMatchObject({
      error: 'deja_transmise',
      message: expect.stringContaining('Déjà transmise'),
      answer: { id: ordre.id, status: 'pris', optionId: 'trois-verts', expiresAt: ordre.expiresAt },
    });
    expect(ctx.count('ordres')).toBe(1);
  });

  it('409 avec la réponse prise si le pilote la prend entre la lecture et l\'écriture', async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    const db = ctx.env.VIGIE_DB!;
    ctx.env.VIGIE_DB = {
      prepare: (sql: string) => db.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        ctx.sqlite.exec(`UPDATE ordres SET status = 'pris', taken_at = '${NOW.toISOString()}' WHERE status = 'en_attente'`);
        return db.batch(statements);
      },
    } as unknown as D1Database;
    const response = await asUser(ctx, answer('1039-critere-reprise', 'taux'));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'deja_transmise', answer: { id: ordre.id, status: 'pris', optionId: 'trois-verts' } });
    expect(ctx.count('ordres')).toBe(1);
    expect(ctx.count('journal')).toBe(1);
  });

  it('409 « Déjà répondue » après `fait`, sauf pour une action (« Pas encore » ne clôt pas)', async () => {
    const ctx = setup();
    for (const [decision, option] of [['1039-critere-reprise', 'trois-verts'], ['test-android', 'pas-encore']]) {
      const ordre = await created(await asUser(ctx, answer(decision, option)));
      await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' });
      await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'fait', result: 'Transmis à la session' });
    }
    const response = await asUser(ctx, answer('1039-critere-reprise', 'taux'));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: 'deja_repondue',
      answer: { status: 'fait', optionId: 'trois-verts', result: 'Transmis à la session' },
    });
    await created(await asUser(ctx, answer('test-android', 'fait')));
  });

  it('un ordre expiré se renvoie (« Renvoyer ») : il passe à `expire`, le nouveau part', async () => {
    const ctx = setup();
    const first = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    ctx.setNow(new Date(first.expiresAt));
    const again = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    expect(ctx.sqlite.prepare('SELECT id, status FROM ordres ORDER BY created_at').all()).toEqual([
      { id: first.id, status: 'expire' },
      { id: again.id, status: 'en_attente' },
    ]);
  });
});

describe('expiration (D10, heure de Paris)', () => {
  it.each([
    ['jour : 14 h 05 → 17 h 05', '2026-11-26T13:05:00Z', '2026-11-26T16:05:00.000Z'],
    ['soir : 20 h 30 → 23 h 30 (le passage de 21 h la prend)', '2026-11-26T19:30:00Z', '2026-11-26T22:30:00.000Z'],
    ['nuit : 23 h → le lendemain 9 h', '2026-11-26T22:00:00Z', '2026-11-27T08:00:00.000Z'],
    ['nuit : 21 h 30 → le lendemain 9 h', '2026-11-26T20:30:00Z', '2026-11-27T08:00:00.000Z'],
    ['petit matin : 5 h → 9 h', '2026-11-26T04:00:00Z', '2026-11-26T08:00:00.000Z'],
    ['matin : 7 h → 10 h', '2026-11-26T06:00:00Z', '2026-11-26T09:00:00.000Z'],
    ["heure d'été : 23 h → 9 h (UTC+2)", '2026-07-01T21:00:00Z', '2026-07-02T07:00:00.000Z'],
  ])('%s', (_name, created, expected) => {
    expect(orderExpiresAt(new Date(created)).toISOString()).toBe(expected);
  });
});

describe('ordres côté pilote', () => {
  it('jeton du pilote absent ou faux : 401 ; bon : 200', async () => {
    const ctx = setup();
    await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    expect((await asPilot(ctx, 'GET', '/api/ordres?status=en_attente', undefined, null)).status).toBe(401);
    expect((await asPilot(ctx, 'GET', '/api/ordres?status=en_attente', undefined, 'faux')).status).toBe(401);
    expect((await asPilot(ctx, 'GET', '/api/ordres?status=en_attente', undefined, `${PILOT_TOKEN}x`)).status).toBe(401);
    const ok = await asPilot(ctx, 'GET', '/api/ordres?status=en_attente');
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as OrdresResponse;
    expect(body.ordres.map((o) => [o.decisionId, o.status, o.text])).toEqual([['1039-critere-reprise', 'en_attente', undefined]]);
    // L'adresse de Gabin ne circule pas jusqu'au pilote.
    expect(JSON.stringify(body)).not.toContain('gabin@example.org');
    expect(ctx.logs.join('\n')).not.toContain(PILOT_TOKEN);
  });

  it('sans PILOT_TOKEN posé, ou sans Access, tout est refusé', async () => {
    const ctx = setup({ PILOT_TOKEN: undefined });
    expect((await asPilot(ctx, 'GET', '/api/ordres')).status).toBe(401);
    const ctx2 = setup();
    const response = await handle(new Request(url('/api/ordres'), { headers: { Authorization: `Bearer ${PILOT_TOKEN}` } }), ctx2.env, ctx2.deps);
    expect(response.status).toBe(401);
  });

  it("ne liste pas les ordres expirés parmi ceux en attente ; refuse de prendre un ordre expiré", async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    ctx.setNow(new Date(ordre.expiresAt));
    expect(((await (await asPilot(ctx, 'GET', '/api/ordres')).json()) as OrdresResponse).ordres).toEqual([]);
    expect(((await (await asPilot(ctx, 'GET', '/api/ordres?status=expire')).json()) as OrdresResponse).ordres.map((o) => o.id)).toEqual([ordre.id]);
    const response = await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' });
    expect(response.status).toBe(409);
  });

  it('en_attente → pris → fait, avec doneAt et result, et le journal', async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts', 'Le texte')));
    ctx.setNow(new Date('2026-11-26T14:00:30Z'));
    const taken = (await (await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' })).json()) as OrdreResponse;
    expect(taken.ordre).toMatchObject({ status: 'pris', takenAt: '2026-11-26T14:00:30.000Z', text: 'Le texte' });
    ctx.setNow(new Date('2026-11-26T14:01:00Z'));
    const done = (await (await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'fait', result: 'Transmis à la session' })).json()) as OrdreResponse;
    expect(done.ordre).toMatchObject({ status: 'fait', doneAt: '2026-11-26T14:01:00.000Z', result: 'Transmis à la session' });
    expect(ctx.journal().map((j) => [j.who, j.action, j.result])).toEqual([
      ['gabin@example.org', 'creer', 'en_attente'],
      ['pilote', 'prendre', 'pris'],
      ['pilote', 'fait', 'Transmis à la session'],
    ]);
  });

  it('pris → refuse avec la raison ; transitions interdites : 409, ordre inconnu : 404', async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'fait', result: 'x' })).status).toBe(409);
    await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' });
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' })).status).toBe(409);
    const refused = await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'refuse', reason: 'Session fermée, aucune issue liée' });
    expect(((await refused.json()) as OrdreResponse).ordre).toMatchObject({ status: 'refuse', reason: 'Session fermée, aucune issue liée' });
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'fait', result: 'x' })).status).toBe(409);
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${newOrdreId(NOW)}`, { status: 'pris' })).status).toBe(404);
    expect((await asPilot(ctx, 'PATCH', '/api/ordres/pas-un-id', { status: 'pris' })).status).toBe(404);
    expect(ctx.journal().filter((j) => j.who === 'pilote').map((j) => j.action)).toEqual(['prendre', 'refuse']);
  });

  it('refuse un result ou une reason qui ressemble à un secret, ou un statut inconnu', async () => {
    const ctx = setup();
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' });
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'fait', result: 'token=abc' })).status).toBe(422);
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'expire' })).status).toBe(400);
    expect((await asPilot(ctx, 'GET', '/api/ordres?status=nimporte')).status).toBe(400);
  });

  it('les routes d\'ordres répondent 503 tant que la base D1 n\'existe pas', async () => {
    const ctx = setup({ VIGIE_DB: undefined });
    expect((await asUser(ctx, answer('1039-critere-reprise', 'trois-verts'))).status).toBe(503);
    expect((await asPilot(ctx, 'GET', '/api/ordres')).status).toBe(503);
  });

  it('405 pour une autre méthode', async () => {
    const ctx = setup();
    expect((await handle(new Request(url('/api/ordres'), { method: 'DELETE' }), ctx.env, ctx.deps)).status).toBe(405);
  });
});

describe('attachAnswers : seulement les ordres des décisions servies', () => {
  const decisionOf = (projectId: string, id: string) => ({ projectId, id }) as Decision;
  function insert(sqlite: ReturnType<typeof fakeD1>['sqlite'], projectId: string, decisionId: string, createdAt: string, optionId: string) {
    sqlite
      .prepare(
        `INSERT INTO ordres (id, type, created_at, expires_at, by, project_id, decision_id, question, target, option_id, option_label, status)
         VALUES (?, 'repondre', ?, '2099-01-01T00:00:00.000Z', 'gabin@example.org', ?, ?, 'Q', '{"kind":"issue","number":1}', ?, ?, 'fait')`,
      )
      .run(newOrdreId(new Date(createdAt)), createdAt, projectId, decisionId, optionId, optionId);
  }

  it('dernier ordre de chaque décision, par paquets sous la limite de 100 paramètres de D1, en un seul lot', async () => {
    const { d1, sqlite } = fakeD1();
    const ids = Array.from({ length: ANSWER_BATCH * 2 + 5 }, (_, i) => `decision-${i}`);
    for (const id of ids) {
      insert(sqlite, 'vigie', id, '2026-11-26T10:00:00.000Z', 'ancien');
      insert(sqlite, 'vigie', id, '2026-11-26T11:00:00.000Z', 'recent');
    }
    insert(sqlite, 'vigie', 'decision-close', '2026-11-26T12:00:00.000Z', 'hors-liste');
    insert(sqlite, 'autre', 'decision-0', '2026-11-26T12:00:00.000Z', 'autre-projet');

    const bound: number[] = [];
    let batches = 0;
    const spy = {
      prepare: (sql: string) => {
        const statement = d1.prepare(sql);
        return { bind: (...values: unknown[]) => (bound.push(values.length), statement.bind(...values)) };
      },
      batch: (statements: D1PreparedStatement[]) => (batches++, d1.batch(statements)),
    } as unknown as D1Database;

    const decisions = [...ids.map((id) => decisionOf('vigie', id)), decisionOf('treizero', 'sans-ordre')];
    const out = await attachAnswers(spy, decisions, new Date('2026-11-27T00:00:00Z'));

    expect(out.slice(0, ids.length).every((d) => d.answer?.optionId === 'recent')).toBe(true);
    expect(out.at(-1)!.answer).toBeUndefined();
    // 3 paquets pour « vigie » (90 + 90 + 5) et 1 pour « treizero », chacun ≤ 100 paramètres, en un seul aller-retour.
    expect(bound).toEqual([ANSWER_BATCH + 1, ANSWER_BATCH + 1, 6, 2]);
    expect(Math.max(...bound)).toBeLessThanOrEqual(100);
    expect(batches).toBe(1);
  });

  it('ne lit pas la base sans décision', async () => {
    const broken = { prepare: () => { throw new Error('lu'); }, batch: () => { throw new Error('lu'); } } as unknown as D1Database;
    expect(await attachAnswers(broken, [], new Date())).toEqual([]);
  });
});

describe('ordre pris puis abandonné par le pilote', () => {
  /** Dépose un ordre et le fait prendre par le pilote ; renvoie l'ordre et l'heure de la prise. */
  async function taken(ctx: Ctx) {
    const ordre = await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts', 'Le texte')));
    const at = new Date(NOW.getTime() + 60_000);
    ctx.setNow(at);
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'pris' })).status).toBe(200);
    return { ordre, at };
  }
  const decisionAnswer = async (ctx: Ctx) =>
    ((await (await handle(new Request(url('/api/decisions')), ctx.env, ctx.deps)).json()) as DecisionsResponse).decisions.find((d) => d.id === '1039-critere-reprise')!
      .answer;

  it('avant 2 h : toujours « pris » et 409 « Déjà transmise »', async () => {
    const ctx = setup();
    const { ordre, at } = await taken(ctx);
    ctx.setNow(new Date(at.getTime() + TAKEN_TTL_MS - 60_000));
    expect(await decisionAnswer(ctx)).toMatchObject({ status: 'pris' });
    for (const status of ['pris', 'fait', 'refuse']) expect((await asPilot(ctx, 'GET', `/api/ordres?status=${status}`)).status).toBe(200);
    const pris = ((await (await asPilot(ctx, 'GET', '/api/ordres?status=pris')).json()) as OrdresResponse).ordres;
    expect(pris.map((o) => o.id)).toEqual([ordre.id]);
    const response = await asUser(ctx, answer('1039-critere-reprise', 'taux'));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'deja_transmise' });
  });

  it('après 2 h : rendu « refuse » avec la raison, sans écriture', async () => {
    const ctx = setup();
    const { at } = await taken(ctx);
    ctx.setNow(new Date(at.getTime() + TAKEN_TTL_MS));
    expect(await decisionAnswer(ctx)).toMatchObject({ status: 'refuse', reason: ABANDONED_REASON });
    const list = async (status: string) => ((await (await asPilot(ctx, 'GET', `/api/ordres?status=${status}`)).json()) as OrdresResponse).ordres;
    // Plus dans les ordres pris : dans les refusés, avec la raison.
    expect(await list('pris')).toEqual([]);
    expect((await list('refuse')).map((o) => [o.status, o.reason])).toEqual([['refuse', ABANDONED_REASON]]);
    expect(ctx.sqlite.prepare('SELECT status FROM ordres').all()).toEqual([{ status: 'pris' }]);
  });

  it('après 2 h : une nouvelle réponse part, l\'ancien ordre passe à `refuse` et le journal le dit', async () => {
    const ctx = setup();
    const { ordre, at } = await taken(ctx);
    const later = new Date(at.getTime() + TAKEN_TTL_MS + 60_000);
    ctx.setNow(later);
    const again = await created(await asUser(ctx, answer('1039-critere-reprise', 'taux')));
    expect(ctx.sqlite.prepare('SELECT id, status, reason, done_at FROM ordres ORDER BY created_at').all()).toEqual([
      { id: ordre.id, status: 'refuse', reason: REPLACED_ABANDONED_REASON, done_at: later.toISOString() },
      { id: again.id, status: 'en_attente', reason: null, done_at: null },
    ]);
    expect(ctx.journal().map((j) => [j.who, j.action, j.ordre_id])).toEqual([
      ['gabin@example.org', 'creer', ordre.id],
      ['pilote', 'prendre', ordre.id],
      ['vigie', 'refuse', ordre.id],
      ['gabin@example.org', 'creer', again.id],
    ]);
    // La trace écrite ne dit pas que le pilote peut encore la transmettre : il ne le peut plus.
    expect(ctx.journal().find((j) => j.who === 'vigie')?.result).toBe(REPLACED_ABANDONED_REASON);
    // Le pilote qui finit en retard l'ancien ordre est refusé : la nouvelle réponse fait foi.
    expect((await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'fait', result: 'Transmis à la session' })).status).toBe(409);
  });

  it('après 2 h sans nouvelle réponse, le pilote peut encore la terminer', async () => {
    const ctx = setup();
    const { ordre, at } = await taken(ctx);
    ctx.setNow(new Date(at.getTime() + TAKEN_TTL_MS + 60_000));
    const done = await asPilot(ctx, 'PATCH', `/api/ordres/${ordre.id}`, { status: 'fait', result: 'Transmis à la session' });
    expect(done.status).toBe(200);
    expect(((await done.json()) as OrdreResponse).ordre).toMatchObject({ status: 'fait', result: 'Transmis à la session' });
    expect(await decisionAnswer(ctx)).toMatchObject({ status: 'fait' });
  });
});

describe('GET /api/decisions avec les ordres', () => {
  it("joint l'ordre le plus récent à chaque décision ; un ordre en attente expiré est rendu `expire`", async () => {
    const ctx = setup();
    await created(await asUser(ctx, answer('1039-critere-reprise', 'trois-verts')));
    const latest = await created(await asUser(ctx, answer('1039-critere-reprise', 'taux', 'Le taux.')));
    const nom = await created(await asUser(ctx, answer('nom-depot', 'finaliste', 'finaliste')));
    await asPilot(ctx, 'PATCH', `/api/ordres/${nom.id}`, { status: 'pris' });
    await asPilot(ctx, 'PATCH', `/api/ordres/${nom.id}`, { status: 'fait', result: "Posé sur l'issue #1020" });

    const read = async () =>
      ((await (await handle(new Request(url('/api/decisions')), ctx.env, ctx.deps)).json()) as DecisionsResponse).decisions;
    let decisions = await read();
    expect(decisions.find((d) => d.id === '1039-critere-reprise')!.answer).toEqual({
      id: latest.id,
      status: 'en_attente',
      optionId: 'taux',
      text: 'Le taux.',
      createdAt: latest.createdAt,
      expiresAt: latest.expiresAt,
    });
    expect(decisions.find((d) => d.id === 'nom-depot')!.answer).toMatchObject({ status: 'fait', result: "Posé sur l'issue #1020" });
    expect(decisions.find((d) => d.id === 'oui-non-simple')!.answer).toBeUndefined();
    expect(decisions.find((d) => d.id === 'livrable-ecran')).toMatchObject({ kind: 'validation', freeText: 'non', reversible: true });

    ctx.setNow(new Date(latest.expiresAt));
    decisions = await read();
    expect(decisions.find((d) => d.id === '1039-critere-reprise')!.answer).toMatchObject({ status: 'expire', reason: expect.any(String) });
  });

  it('sans base, ou si la lecture des ordres échoue, les décisions restent lisibles sans réponse', async () => {
    const ctx = setup({ VIGIE_DB: undefined });
    const response = await handle(new Request(url('/api/decisions')), ctx.env, ctx.deps);
    expect(response.status).toBe(200);
    const broken = { prepare: () => { throw new Error('panne'); } } as unknown as D1Database;
    const ctx2 = setup({ VIGIE_DB: broken });
    const body = (await (await handle(new Request(url('/api/decisions')), ctx2.env, ctx2.deps)).json()) as DecisionsResponse;
    expect(body.decisions.length).toBeGreaterThan(0);
    expect(body.decisions.every((d) => !d.answer)).toBe(true);
  });
});

describe('vérification Access', () => {
  it("relit les certificats une fois si la clé a tourné, et les garde en mémoire sinon", async () => {
    const calls: string[] = [];
    const fetchFn = fakeFetch(calls);
    const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
    const t = NOW.getTime();
    const req = async () => new Request(url('/api/ordres'), { headers: { 'Cf-Access-Jwt-Assertion': await team.sign(claims(t, GABIN)) } });
    expect(await verifyAccess(await req(), env, fetchFn, t)).toEqual({ ok: true, identity: { kind: 'user', email: 'gabin@example.org' } });
    expect(await verifyAccess(await req(), env, fetchFn, t)).toMatchObject({ ok: true });
    expect(calls.filter((c) => c === CERTS_URL)).toHaveLength(1);
    const unknown = async (at: number) =>
      new Request(url('/'), { headers: { 'Cf-Access-Jwt-Assertion': await team.sign(claims(at, GABIN), { kid: 'autre' }) } });
    // Certificats lus il y a moins d'une minute : pas de relecture pour un kid inconnu.
    expect(await verifyAccess(await unknown(t), env, fetchFn, t)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(calls.filter((c) => c === CERTS_URL)).toHaveLength(1);
    // Plus d'une minute après : une relecture forcée…
    const t2 = t + CERTS_FORCE_MIN_MS;
    expect(await verifyAccess(await unknown(t2), env, fetchFn, t2)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(calls.filter((c) => c === CERTS_URL)).toHaveLength(2);
    // … puis plus aucune pendant une minute, même avec beaucoup de kid inconnus.
    for (let i = 1; i <= 20; i++) {
      expect(await verifyAccess(await unknown(t2 + i * 1000), env, fetchFn, t2 + i * 1000)).toEqual({ ok: false, reason: 'unknown_key' });
    }
    expect(calls.filter((c) => c === CERTS_URL)).toHaveLength(2);
  });

  it('une clé tournée est trouvée par la relecture forcée, une fois la minute passée', async () => {
    const calls: string[] = [];
    const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
    const t = NOW.getTime();
    let keys = { keys: [] as JsonWebKey[] };
    const fetchFn: Deps['fetch'] = async (input) => {
      calls.push(input);
      return new Response(JSON.stringify(keys), { status: 200 });
    };
    const req = async (at: number) => new Request(url('/'), { headers: { 'Cf-Access-Jwt-Assertion': await team.sign(claims(at, GABIN)) } });
    // Première lecture : la clé n'est pas encore publiée.
    expect(await verifyAccess(await req(t), env, fetchFn, t)).toEqual({ ok: false, reason: 'unknown_key' });
    keys = team.certs;
    const t2 = t + CERTS_FORCE_MIN_MS;
    expect(await verifyAccess(await req(t2), env, fetchFn, t2)).toMatchObject({ ok: true });
    expect(calls).toHaveLength(2);
  });

  it('certificats injoignables : au plus une relecture forcée par minute', async () => {
    const calls: string[] = [];
    const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
    const t = NOW.getTime();
    let up = true;
    const fetchFn: Deps['fetch'] = async (input) => {
      calls.push(input);
      return up ? new Response(JSON.stringify(team.certs), { status: 200 }) : new Response('', { status: 500 });
    };
    const unknown = async (at: number) =>
      new Request(url('/'), { headers: { 'Cf-Access-Jwt-Assertion': await team.sign(claims(at, GABIN), { kid: 'autre' }) } });
    await verifyAccess(await unknown(t), env, fetchFn, t);
    up = false;
    const t2 = t + CERTS_FORCE_MIN_MS;
    expect(await verifyAccess(await unknown(t2), env, fetchFn, t2)).toEqual({ ok: false, reason: 'certs_unavailable' });
    // Les clés déjà lues restent ; la relecture n'est pas retentée avant une minute.
    expect(await verifyAccess(await unknown(t2 + 1000), env, fetchFn, t2 + 1000)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(calls).toHaveLength(2);
  });

  it("reconnaît un jeton de service et refuse si les certificats sont injoignables", async () => {
    const t = NOW.getTime();
    const env = { ACCESS_TEAM_DOMAIN: `https://${TEAM}/`, ACCESS_AUD: AUD };
    const req = new Request(url('/'), { headers: { 'Cf-Access-Jwt-Assertion': await team.sign(claims(t, PILOTE)) } });
    expect(await verifyAccess(req, env, fakeFetch(), t)).toEqual({ ok: true, identity: { kind: 'service', clientId: PILOTE.common_name } });
    resetAccessCache();
    const down = async () => new Response('', { status: 500 });
    expect(await verifyAccess(req, env, down, t)).toEqual({ ok: false, reason: 'certs_unavailable' });
  });

  it("n'accepte que les domaines d'équipe Access", () => {
    expect(teamIssuer('Equipe.cloudflareaccess.com')).toBe('https://equipe.cloudflareaccess.com');
    expect(teamIssuer('https://equipe.cloudflareaccess.com/')).toBe('https://equipe.cloudflareaccess.com');
    expect(teamIssuer('evil.example.org')).toBeNull();
    expect(teamIssuer('equipe.cloudflareaccess.com.evil.org')).toBeNull();
  });
});
