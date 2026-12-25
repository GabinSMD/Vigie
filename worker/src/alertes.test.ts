import { createECDH } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AlertesResponse } from '../../src/data/api';
import { resetAccessCache } from './access';
import { APPAREILS_MAX } from './alertes';
import { handle, passage, type Deps, type Env } from './index';
import { AUD, CERTS_URL, TEAM, claims, makeTeam, type TestTeam } from './test/access';
import { fakeD1 } from './test/d1';
import { fakeGithub, writes, type FakeRepo } from './test/github';
import { b64url } from './webpush';

const MOI = { email: 'moi@example.org' };
const REPO = 'exemple/jeu';
const APPLE = 'https://web.push.apple.com/';

let team: TestTeam;
let pem = '';
beforeAll(async () => {
  team = await makeTeam();
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer)))}\n-----END PRIVATE KEY-----`;
});
beforeEach(() => resetAccessCache());

/** Navigateur simulé : il déchiffre ce qu'il reçoit, comme le ferait un vrai. */
function navigateur(name: string) {
  const ecdh = createECDH('prime256v1');
  const p256dh = b64url(new Uint8Array(ecdh.generateKeys()));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (salt: Uint8Array, secret: Uint8Array, info: string | Uint8Array, bits: number) =>
    new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info: typeof info === 'string' ? new TextEncoder().encode(info) : info },
        await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']),
        bits,
      ),
    );
  const read = async (body: Uint8Array) => {
    const theirs = body.slice(21, 86);
    const shared = new Uint8Array(ecdh.computeSecret(theirs));
    const secret = await hkdf(auth, shared, new Uint8Array([...new TextEncoder().encode('WebPush: info\0'), ...ecdh.getPublicKey(), ...theirs]), 256);
    const key = await crypto.subtle.importKey('raw', await hkdf(body.slice(0, 16), secret, 'Content-Encoding: aes128gcm\0', 128), 'AES-GCM', false, ['decrypt']);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hkdf(body.slice(0, 16), secret, 'Content-Encoding: nonce\0', 96) }, key, body.slice(86)));
    return JSON.parse(new TextDecoder().decode(plain.slice(0, -1))) as { title: string; body: string; tag: string; path: string };
  };
  return { device: { endpoint: `${APPLE}${name}`, p256dh, auth: b64url(auth) }, read };
}

const pr = (number: number, state: 'echec' | 'prete' | 'cours') => ({
  number,
  title: `Titre ${number}`,
  html_url: `https://github.com/${REPO}/pull/${number}`,
  mergeable_state: 'clean',
  head: { sha: `${state}${number}` },
});
const depot = (...pulls: ReturnType<typeof pr>[]): FakeRepo => ({
  pulls,
  checks: Object.fromEntries(
    pulls.map((p) => [
      p.head.sha,
      [{ name: 'Tests', status: p.head.sha.startsWith('cours') ? 'in_progress' : 'completed', conclusion: p.head.sha.startsWith('cours') ? null : p.head.sha.startsWith('echec') ? 'failure' : 'success' }],
    ]),
  ),
});

function setup(start = '2026-12-24T14:00:00Z') {
  const { d1, sqlite } = fakeD1();
  const repos: Record<string, FakeRepo> = { [REPO]: depot() };
  const phone = navigateur('telephone');
  const state = { now: new Date(start), push: 201, snapshot: null as string | null };
  const sent: Awaited<ReturnType<typeof phone.read>>[] = [];
  const pushed: string[] = [];
  const gh = fakeGithub(repos);
  const env = {
    GITHUB_APP_ID: '1',
    GITHUB_APP_PRIVATE_KEY: pem,
    GITHUB_INSTALLATIONS: JSON.stringify({ exemple: 1 }),
    VIGIE_DB: d1,
    VIGIE_SNAPSHOT: { get: async () => state.snapshot },
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    ACCESS_ALLOWED_EMAIL: MOI.email,
  } as unknown as Env;
  const deps: Deps = {
    fetch: async (input, init) => {
      if (input === CERTS_URL) return new Response(JSON.stringify(team.certs));
      if (input.startsWith('https://api.github.com')) return gh.fetch(input, init);
      pushed.push(input);
      if (state.push < 300 && input === phone.device.endpoint) sent.push(await phone.read(init!.body as Uint8Array));
      return new Response(null, { status: state.push });
    },
    projets: [{ id: 'jeu', owner: 'exemple', repo: 'jeu', nom: 'Jeu' }],
    now: () => state.now,
  };
  const call = async (method: string, body?: unknown, who: Parameters<typeof claims>[1] | null = MOI) => {
    const jwt: Record<string, string> = who ? { 'Cf-Access-Jwt-Assertion': await team.sign(claims(state.now.getTime(), who)) } : {};
    const response = await handle(
      new Request('https://vigie.example.org/api/alertes', { method, headers: { 'Content-Type': 'application/json', ...jwt }, ...(body ? { body: JSON.stringify(body) } : {}) }),
      env,
      deps,
    );
    return { status: response.status, body: (await response.json()) as AlertesResponse & { error?: string } };
  };
  /** `n` passages, un toutes les dix minutes. */
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.now = new Date(state.now.getTime() + 10 * 60_000);
      await passage(env, deps);
    }
  };
  const abonner = async () => {
    expect((await call('POST', { action: 'activer', device: phone.device })).status).toBe(200);
    sent.length = 0;
    pushed.length = 0;
  };
  const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { call, tick, abonner, count, repos, state, sent, pushed, phone, calls: gh.calls };
}

describe('/api/alertes', () => {
  it("réservé à l'adresse autorisée", async () => {
    const { call, count, phone } = setup();
    expect((await call('GET', undefined, null)).status).toBe(401);
    expect((await call('GET', undefined, { email: 'autre@example.org' })).status).toBe(403);
    expect((await call('POST', { action: 'activer', device: phone.device }, { common_name: 'pilote.access' })).status).toBe(403);
    expect((await call('DELETE')).status).toBe(405);
    expect(count('alertes_appareils')).toBe(0);
  });

  it('garde la même clé publique et ne montre jamais la privée', async () => {
    const { call } = setup();
    const { body } = await call('GET');
    expect(body.publicKey).toMatch(/^B[\w-]{86}$/);
    expect((await call('GET')).body).toEqual({ publicKey: body.publicKey, checkedAt: null });
  });

  it('activer enregistre une fois et envoie un essai lisible ; désactiver oublie', async () => {
    const { call, count, sent, phone } = setup();
    await call('POST', { action: 'activer', device: phone.device });
    await call('POST', { action: 'activer', device: phone.device });
    expect(count('alertes_appareils')).toBe(1);
    expect(sent.map((m) => m.tag)).toEqual(['essai', 'essai']);
    await call('POST', { action: 'desactiver', endpoint: phone.device.endpoint });
    expect(count('alertes_appareils')).toBe(0);
  });

  it("n'enregistre rien si l'essai est refusé", async () => {
    const { call, count, state, phone } = setup();
    state.push = 403;
    expect((await call('POST', { action: 'activer', device: phone.device })).body.error).toBe('essai_refuse');
    expect(count('alertes_appareils')).toBe(0);
  });

  it.each([
    'http://web.push.apple.com/a',
    'https://example.org/a',
    'https://web.push.apple.com.example.org/a',
    'https://web.push.apple.com:8443/a',
    'https://moi@web.push.apple.com/a',
    'pas une adresse',
  ])("refuse l'adresse %s sans l'appeler", async (endpoint) => {
    const { call, pushed, phone } = setup();
    expect((await call('POST', { action: 'activer', device: { ...phone.device, endpoint } })).body.error).toBe('abonnement_invalide');
    expect(pushed).toEqual([]);
  });

  it('refuse des clés mal formées, une action inconnue et un appareil de trop', async () => {
    const { call, phone } = setup();
    expect((await call('POST', { action: 'activer', device: { ...phone.device, auth: 'AAAA' } })).status).toBe(422);
    expect((await call('POST', { action: 'activer', device: { ...phone.device, p256dh: '%' } })).status).toBe(422);
    expect((await call('POST', { action: 'autre' })).status).toBe(400);
    for (let i = 0; i < APPAREILS_MAX; i++) await call('POST', { action: 'activer', device: navigateur(`n${i}`).device });
    expect((await call('POST', { action: 'activer', device: phone.device })).body.error).toBe('trop_d_appareils');
  });
});

describe('passage planifié', () => {
  it("note son heure, et ne lit pas GitHub sans appareil", async () => {
    const { call, tick, calls, state } = setup();
    await tick();
    expect((await call('GET')).body.checkedAt).toBe(state.now.toISOString());
    expect(calls).toEqual([]);
  });

  it('alerte après 20 minutes, une seule fois, et ouvre la PR', async () => {
    const { abonner, tick, repos, sent, calls } = setup();
    await abonner();
    repos[REPO] = depot(pr(7, 'echec'));
    await tick(2);
    expect(sent).toEqual([]);
    await tick(6);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: 'Jeu : PR à réparer', tag: 'pr-jeu-7', path: '/depots/jeu/pr/7' });
    expect(sent[0]!.body).toContain('#7 Titre 7');
    expect(writes(calls)).toEqual([]);
    expect(calls.some((c) => c.query?.includes('EtatIssues'))).toBe(false);
  });

  it('se tait si la PR est réparée ou fermée à temps', async () => {
    const { abonner, tick, repos, sent, count } = setup();
    await abonner();
    repos[REPO] = depot(pr(7, 'echec'));
    await tick(2);
    repos[REPO] = depot();
    await tick(3);
    expect(sent).toEqual([]);
    expect(count('alertes_vues')).toBe(0);
  });

  it('relancer la CI ne répète pas ; changer d\'état alerte de nouveau', async () => {
    const { abonner, tick, repos, sent } = setup();
    await abonner();
    repos[REPO] = depot(pr(7, 'echec'));
    await tick(3);
    repos[REPO] = depot(pr(7, 'cours'));
    await tick(2);
    repos[REPO] = depot(pr(7, 'echec'));
    await tick(4);
    expect(sent).toHaveLength(1);
    repos[REPO] = depot(pr(7, 'prete'));
    await tick(4);
    expect(sent.map((m) => m.title)).toEqual(['Jeu : PR à réparer', 'Jeu : PR prête à fusionner']);
  });

  it('regroupe plusieurs PR', async () => {
    const { abonner, tick, repos, sent } = setup();
    await abonner();
    repos[REPO] = depot(pr(1, 'echec'), pr(2, 'prete'), pr(3, 'echec'), pr(4, 'echec'), pr(5, 'echec'));
    await tick(4);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: "5 PR t'attendent", path: '/' });
    expect(sent[0]!.body.split('\n')).toHaveLength(5);
  });

  it("alerte aussi pour une PR que l'instantané du pilote dit suivie", async () => {
    const { abonner, tick, repos, sent, state } = setup();
    await abonner();
    state.snapshot = JSON.stringify({ version: 1, generatedAt: state.now.toISOString(), sessions: [], pullRequests: [{ repo: REPO, number: 7, handledBy: 'pilote', reason: 'Réparation en cours' }] });
    repos[REPO] = depot(pr(7, 'echec'));
    await tick(4);
    expect(sent).toHaveLength(1);
  });

  it('attend le matin, heure de Paris', async () => {
    // 21 h 30 à Paris en hiver.
    const { abonner, tick, repos, sent, state } = setup('2026-12-24T20:30:00Z');
    await abonner();
    await tick(2);
    repos[REPO] = depot(pr(7, 'prete'));
    await tick(12);
    expect(sent).toEqual([]);
    state.now = new Date('2026-12-25T06:40:00Z');
    await tick(1);
    expect(sent).toEqual([]);
    await tick(4);
    expect(sent).toHaveLength(1);
  });

  it('dépôt illisible : ni oubli ni répétition', async () => {
    const { abonner, tick, repos, sent } = setup();
    await abonner();
    repos[REPO] = depot(pr(7, 'echec'));
    await tick(3);
    repos[REPO] = { fail: true };
    await tick(2);
    repos[REPO] = depot(pr(7, 'echec'));
    await tick(4);
    expect(sent).toHaveLength(1);
  });

  it('envoi raté : réessaie ; abonnement mort : supprimé', async () => {
    const { abonner, tick, repos, sent, state, count } = setup();
    await abonner();
    repos[REPO] = depot(pr(7, 'echec'));
    state.push = 500;
    await tick(3);
    expect(count('alertes_appareils')).toBe(1);
    state.push = 201;
    await tick(2);
    expect(sent).toHaveLength(1);
    repos[REPO] = depot(pr(8, 'echec'));
    state.push = 410;
    await tick(3);
    expect(count('alertes_appareils')).toBe(0);
  });
});
