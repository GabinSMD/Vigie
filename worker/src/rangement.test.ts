import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetAccessCache } from './access';
import { readSuivi } from './espaces';
import { handle, type Deps, type Env } from './index';
import { DEPOTS_MAX } from './rangement';
import { AUD, CERTS_URL, TEAM, claims, makeTeam, type TestTeam } from './test/access';
import { fakeD1 } from './test/d1';

const NOW = new Date('2026-12-24T14:00:00Z');
const MOI = { email: 'moi@example.org' };
const URL_A = 'https://claude.ai/code/project/chan_01AB';
const projets = [{ id: 'vigie', owner: 'exemple', repo: 'Vigie', nom: 'Vigie' }];

let team: TestTeam;
beforeAll(async () => {
  team = await makeTeam();
});
beforeEach(() => resetAccessCache());

function setup(overrides: Partial<Env> = {}) {
  const { d1, sqlite } = fakeD1();
  sqlite.exec(`INSERT INTO espaces (id, nom, url, rang) VALUES ('a', 'Alpha', NULL, 1), ('b', 'Beta', NULL, 2);
    INSERT INTO depots (id, owner, repo, nom, espace_id) VALUES ('outil', 'exemple', 'outil', 'Outil', 'a');`);
  const env = {
    GITHUB_INSTALLATIONS: JSON.stringify({ exemple: 1, Autre: 2 }),
    VIGIE_DB: d1,
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    ACCESS_ALLOWED_EMAIL: MOI.email,
    ...overrides,
  } as Env;
  const deps: Deps = {
    fetch: async (input) => (input === CERTS_URL ? new Response(JSON.stringify(team.certs)) : new Response('{}', { status: 404 })),
    projets,
    now: () => NOW,
  };
  const post = async (body: unknown, who: Parameters<typeof claims>[1] | null = MOI, headers: Record<string, string> = {}, method = 'POST') => {
    const jwt: Record<string, string> = who ? { 'Cf-Access-Jwt-Assertion': await team.sign(claims(NOW.getTime(), who)) } : {};
    const response = await handle(
      new Request('https://vigie.example.org/api/rangement', { method, headers: { 'Content-Type': 'application/json', ...jwt, ...headers }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) }),
      env,
      deps,
    );
    return { status: response.status, body: (await response.json()) as { id?: string; error?: string; message?: string } };
  };
  return { post, sqlite, suivi: () => readSuivi(d1, projets) };
}

describe('POST /api/rangement : accès', () => {
  const body = { action: 'supprimer-projet', id: 'b' };
  it('réservé à l\'adresse autorisée, depuis la même origine, en JSON', async () => {
    const { post, suivi } = setup();
    expect((await post(body, null)).status).toBe(401);
    expect((await post(body, { email: 'autre@example.org' })).status).toBe(403);
    expect((await post(body, { common_name: 'pilote.access' })).status).toBe(403);
    expect((await post(body, MOI, { Origin: 'https://ailleurs.example.org' })).status).toBe(403);
    expect((await post(body, MOI, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await post(body, MOI, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await post(null, MOI, {}, 'GET')).status).toBe(405);
    expect((await suivi()).espaces).toHaveLength(2);
  });

  it('503 sans base, 400 pour une action inconnue ou mal formée', async () => {
    expect((await setup({ VIGIE_DB: undefined }).post(body)).status).toBe(503);
    const { post } = setup();
    for (const bad of [{}, { action: 'x' }, { action: 'supprimer-projet' }, { action: 'deplacer-depot', id: 'outil' }, { action: 'enregistrer-projet', name: 3, url: '' }]) {
      expect((await post(bad)).status).toBe(400);
    }
  });
});

describe('projets Claude', () => {
  it('crée à la fin de la liste, renomme, nettoie l\'adresse et l\'efface', async () => {
    const { post, suivi } = setup();
    const { status, body } = await post({ action: 'enregistrer-projet', name: ' Gamma ', url: `${URL_A}?thread=cmsg_01` });
    expect(status).toBe(200);
    expect((await suivi()).espaces.at(-1)).toEqual({ id: body.id, name: 'Gamma', url: URL_A });
    await post({ action: 'enregistrer-projet', id: body.id, name: 'Delta', url: '' });
    expect((await suivi()).espaces.at(-1)).toEqual({ id: body.id, name: 'Delta' });
  });

  it.each([
    [{ name: ' ', url: '' }, 'nom_manquant'],
    [{ name: 'x'.repeat(41), url: '' }, 'nom_trop_long'],
    [{ name: 'a\u200Bb', url: '' }, 'nom_invalide'],
    [{ name: 'a', url: 'https://example.org/code/project/chan_01AB' }, 'adresse_invalide'],
    [{ name: 'a', url: 'javascript:alert(1)' }, 'adresse_invalide'],
  ])('refuse %o', async (fields, error) => {
    const { status, body } = await setup().post({ action: 'enregistrer-projet', ...fields });
    expect([status, body.error]).toEqual([422, error]);
    expect(body.message).toBeTruthy();
  });

  it('ne supprime qu\'un projet vide, et dit si un projet n\'existe pas', async () => {
    const { post, suivi } = setup();
    expect((await post({ action: 'supprimer-projet', id: 'a' })).body.error).toBe('projet_non_vide');
    expect((await post({ action: 'supprimer-projet', id: 'b' })).status).toBe(200);
    expect((await suivi()).espaces.map((e) => e.id)).toEqual(['a']);
    expect((await post({ action: 'supprimer-projet', id: 'b' })).status).toBe(404);
    expect((await post({ action: 'enregistrer-projet', id: 'b', name: 'x', url: '' })).status).toBe(404);
    expect((await post({ action: 'deplacer-depot', id: 'outil', spaceId: 'b' })).status).toBe(404);
  });
});

describe('dépôts', () => {
  it('ajoute depuis « compte/depot » ou une adresse GitHub, avec la casse du compte installé', async () => {
    const { post, suivi } = setup();
    expect((await post({ action: 'ajouter-depot', repo: ' https://github.com/autre/Mon.Jeu.git ', spaceId: 'b' })).body).toEqual({ id: 'mon-jeu' });
    // Même nom de dépôt chez un autre compte : l'identifiant reste unique.
    expect((await post({ action: 'ajouter-depot', repo: 'Autre/outil', spaceId: null })).body).toEqual({ id: 'autre-outil' });
    expect((await suivi()).projets.slice(-2)).toEqual([
      { id: 'mon-jeu', owner: 'Autre', repo: 'Mon.Jeu', nom: 'Mon.Jeu', ajoute: true, espaceId: 'b' },
      { id: 'autre-outil', owner: 'Autre', repo: 'outil', nom: 'outil', ajoute: true },
    ]);
  });

  it.each([
    ['pas un depot', 422, 'depot_invalide'],
    ['https://example.org/exemple/x', 422, 'depot_invalide'],
    ['inconnu/x', 422, 'compte_inconnu'],
    ['EXEMPLE/vigie', 409, 'depot_deja_suivi'],
    ['exemple/OUTIL', 409, 'depot_deja_suivi'],
  ])('refuse « %s »', async (repo, status, error) => {
    const result = await setup().post({ action: 'ajouter-depot', repo, spaceId: null });
    expect([result.status, result.body.error]).toEqual([status, error]);
  });

  it('s\'arrête au nombre de dépôts que le Worker peut lire', async () => {
    const { post, suivi } = setup();
    for (let i = (await suivi()).projets.length; i < DEPOTS_MAX; i++) expect((await post({ action: 'ajouter-depot', repo: `exemple/d${i}`, spaceId: null })).status).toBe(200);
    expect((await post({ action: 'ajouter-depot', repo: 'exemple/trop', spaceId: null })).body.error).toBe('trop_de_depots');
  });

  it('déplace un dépôt de la liste de base ou ajouté, y compris hors de tout projet', async () => {
    const { post, suivi } = setup();
    const space = async (id: string) => (await suivi()).projets.find((p) => p.id === id)!.espaceId;
    for (const id of ['vigie', 'outil']) {
      expect((await post({ action: 'deplacer-depot', id, spaceId: 'b' })).status).toBe(200);
      expect(await space(id)).toBe('b');
      await post({ action: 'deplacer-depot', id, spaceId: null });
      expect(await space(id)).toBeUndefined();
    }
    expect((await post({ action: 'deplacer-depot', id: 'rien', spaceId: null })).status).toBe(404);
  });

  it('retire un dépôt ajouté, jamais un dépôt de la liste de base', async () => {
    const { post, suivi } = setup();
    expect((await post({ action: 'retirer-depot', id: 'vigie' })).body.error).toBe('depot_de_base');
    expect((await post({ action: 'retirer-depot', id: 'outil' })).status).toBe(200);
    expect((await suivi()).projets.map((p) => p.id)).toEqual(['vigie']);
  });
});
