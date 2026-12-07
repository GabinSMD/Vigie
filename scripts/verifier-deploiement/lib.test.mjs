// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkDeployment, deployedVersionId, latestDeployment, parseDeployments } from './lib.mjs';

const dep = (id, created_on, versions = [{ version_id: `v-${id}`, percentage: 100 }]) => ({
  id,
  created_on,
  author_email: 'quelquun@example.com',
  versions,
});

describe('parseDeployments', () => {
  it('lit le tableau JSON, même précédé de lignes de wrangler', () => {
    const text = `⛅️ wrangler 4\n-----\n${JSON.stringify([dep('a', '2026-12-01T10:00:00Z')], null, 2)}\n`;
    expect(parseDeployments(text).map((d) => d.id)).toEqual(['a']);
  });

  it('lit directement un tableau JSON, même si une ligne de préfixe commence par « [ »', () => {
    const json = JSON.stringify([dep('a', '2026-12-01T10:00:00Z')]);
    expect(parseDeployments(json).map((d) => d.id)).toEqual(['a']);
    expect(parseDeployments(`[wrangler] note\n${json}`).map((d) => d.id)).toEqual(['a']);
  });

  it('accepte une liste vide (premier déploiement)', () => {
    expect(parseDeployments('[]')).toEqual([]);
  });

  it('refuse une sortie sans tableau JSON, sans recopier la sortie', () => {
    expect(() => parseDeployments('Error: auth quelquun@example.com')).toThrow(/^[^@]*$/);
  });
});

describe('latestDeployment', () => {
  it('prend le plus récent, quel que soit l’ordre de la liste', () => {
    const list = [dep('b', '2026-12-02T10:00:00Z'), dep('c', '2026-12-03T10:00:00Z'), dep('a', '2026-12-01T10:00:00Z')];
    expect(latestDeployment(list)?.id).toBe('c');
  });

  it('rend null pour une liste vide', () => {
    expect(latestDeployment([])).toBeNull();
  });
});

describe('deployedVersionId', () => {
  it('lit la version de l’entrée « deploy » du fichier de sortie de wrangler', () => {
    const ndjson = [
      JSON.stringify({ type: 'wrangler-session', version: 1 }),
      JSON.stringify({ type: 'deploy', version: 1, worker_name: 'vigie-api', version_id: 'v-new' }),
      '',
    ].join('\n');
    expect(deployedVersionId(ndjson)).toBe('v-new');
  });

  it('rend null sans entrée « deploy »', () => {
    expect(deployedVersionId(JSON.stringify({ type: 'wrangler-session' }))).toBeNull();
    expect(deployedVersionId('')).toBeNull();
  });
});

describe('checkDeployment', () => {
  const before = [dep('a', '2026-12-01T10:00:00Z')];

  it('accepte un nouveau déploiement qui sert la version publiée à 100 %', () => {
    const after = [...before, dep('b', '2026-12-07T10:00:00Z', [{ version_id: 'v-new', percentage: 100 }])];
    const r = checkDeployment({ before, after, versionId: 'v-new' });
    expect(r.ok).toBe(true);
    expect(r.message).toContain('v-new');
    expect(r.message).not.toContain('@');
  });

  it('accepte le tout premier déploiement', () => {
    const after = [dep('b', '2026-12-07T10:00:00Z', [{ version_id: 'v-new', percentage: 100 }])];
    expect(checkDeployment({ before: [], after, versionId: 'v-new' }).ok).toBe(true);
  });

  it('refuse quand le dernier déploiement n’a pas changé (wrangler sorti sans rien faire)', () => {
    const r = checkDeployment({ before, after: before, versionId: 'v-new' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/aucun nouveau déploiement/i);
  });

  it('refuse sans version publiée dans la sortie de wrangler', () => {
    const after = [...before, dep('b', '2026-12-07T10:00:00Z')];
    expect(checkDeployment({ before, after, versionId: null }).ok).toBe(false);
  });

  it('refuse quand le nouveau déploiement ne sert pas cette version à 100 %', () => {
    const after = [
      ...before,
      dep('b', '2026-12-07T10:00:00Z', [
        { version_id: 'v-new', percentage: 50 },
        { version_id: 'v-a', percentage: 50 },
      ]),
    ];
    const r = checkDeployment({ before, after, versionId: 'v-new' });
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain('@');
  });
});
