import { describe, expect, it } from 'vitest';
import type { ProjetsResponse } from '../../src/data/api';
import { readSuivi } from './espaces';
import { readProjects } from './projets';
import type { GithubClient } from './github';
import { fakeD1 } from './test/d1';

const config = [
  { id: 'vigie', owner: 'exemple', repo: 'vigie', nom: 'Vigie' },
  { id: 'jeu', owner: 'exemple', repo: 'jeu', nom: 'jeu' },
];
const URL_A = 'https://claude.ai/code/project/chan_01AB';

function filled() {
  const { d1, sqlite } = fakeD1();
  sqlite.exec(`INSERT INTO espaces (id, nom, url, rang) VALUES ('b', 'Beta', 'javascript:alert(1)', 2), ('a', 'Alpha', '${URL_A}', 1);
    INSERT INTO depots (id, owner, repo, nom, espace_id) VALUES ('vigie', 'autre', 'autre', 'Vigie 2', 'a'), ('secret', 'exemple', 'secret', 'Secret', 'b'), ('seul', 'exemple', 'seul', 'Seul', NULL);`);
  return d1;
}

describe('readSuivi', () => {
  it('sans base, garde la liste publique telle quelle', async () => {
    expect(await readSuivi(undefined, config)).toEqual({ projets: config, espaces: [] });
  });

  it('base vide : même liste, aucun espace', async () => {
    expect(await readSuivi(fakeD1().d1, config)).toEqual({ projets: config, espaces: [] });
  });

  it('range, renomme et ajoute, sans laisser changer le dépôt d\'un projet public', async () => {
    const { projets, espaces } = await readSuivi(filled(), config);
    expect(espaces).toEqual([{ id: 'a', name: 'Alpha', url: URL_A }, { id: 'b', name: 'Beta' }]);
    expect(projets).toEqual([
      { id: 'vigie', owner: 'exemple', repo: 'vigie', nom: 'Vigie 2', espaceId: 'a' },
      { id: 'jeu', owner: 'exemple', repo: 'jeu', nom: 'jeu' },
      { id: 'secret', owner: 'exemple', repo: 'secret', nom: 'Secret', ajoute: true, espaceId: 'b' },
      { id: 'seul', owner: 'exemple', repo: 'seul', nom: 'Seul', ajoute: true },
    ]);
  });

  it('base en panne : liste publique, et le journal le dit', async () => {
    const logs: string[] = [];
    const broken = { prepare: () => ({ all: async () => Promise.reject(new Error('D1_ERROR')) }) } as unknown as D1Database;
    expect(await readSuivi(broken, config, (l) => logs.push(l))).toEqual({ projets: config, espaces: [] });
    expect(logs).toEqual(['espaces: lecture de la base impossible, dépôts affichés sans rangement']);
  });
});

describe('fil d\'une PR', () => {
  const FIL = `${URL_A}?thread=cmsg_01CD`;
  const read = async (authorAssociation: string): Promise<ProjetsResponse> => {
    const pr = { number: 1, title: 'x', body: `[project thread](${FIL})`, authorAssociation, isDraft: false, url: 'u', baseRefName: 'main', mergeStateStatus: 'CLEAN', headCommit: { nodes: [] } };
    const gh = { graphql: async () => ({ repository: { url: 'u', owner: { __typename: 'User' }, defaultBranchRef: null, pullRequests: { nodes: [pr] }, issues: { totalCount: 0, nodes: [] } } }) } as unknown as GithubClient;
    return readProjects(gh, [{ ...config[0]!, espaceId: 'a' }], new Date('2026-12-24T14:00:00Z'));
  };

  it('suit le lien d\'un auteur de confiance, jamais celui d\'un inconnu', async () => {
    const project = (await read('OWNER')).projects[0]!;
    expect(project.spaceId).toBe('a');
    expect(project.pullRequests[0]!.threadUrl).toBe(FIL);
    expect((await read('NONE')).projects[0]!.pullRequests[0]).not.toHaveProperty('threadUrl');
  });
});
