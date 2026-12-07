// @vitest-environment node
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const script = join(import.meta.dirname, 'verifier-deploiement.mjs');

async function cli(args) {
  try {
    const { stdout, stderr } = await run(process.execPath, [script, ...args]);
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

const dep = (id, created_on, version_id) => ({
  id,
  created_on,
  author_email: 'quelquun@example.com',
  versions: [{ version_id, percentage: 100 }],
});

describe('scripts/verifier-deploiement.mjs', () => {
  let dir;
  let before;
  let after;
  let output;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'verifier-deploiement-'));
    before = join(dir, 'avant.json');
    after = join(dir, 'apres.json');
    output = join(dir, 'sortie.ndjson');
    await writeFile(before, JSON.stringify([dep('a', '2026-12-01T10:00:00Z', 'v-old')]));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('sort en 2 sans les trois chemins', async () => {
    const r = await cli([before, after]);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/Usage/);
  });

  it('sort en 0 pour un nouveau déploiement qui sert la version publiée', async () => {
    await writeFile(
      after,
      JSON.stringify([dep('a', '2026-12-01T10:00:00Z', 'v-old'), dep('b', '2026-12-07T10:00:00Z', 'v-new')]),
    );
    await writeFile(output, `${JSON.stringify({ type: 'deploy', version_id: 'v-new' })}\n`);
    const r = await cli([before, after, output]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('v-new');
    expect(r.stdout + r.stderr).not.toContain('@');
  });

  it('sort en 1 quand le fichier de sortie de wrangler manque', async () => {
    await writeFile(after, JSON.stringify([dep('b', '2026-12-07T10:00:00Z', 'v-new')]));
    const r = await cli([before, after, output]);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/aucune version publiée/);
  });

  it('sort en 1 sans recopier une sortie illisible', async () => {
    await writeFile(after, 'Error: quelquun@example.com');
    await writeFile(output, `${JSON.stringify({ type: 'deploy', version_id: 'v-new' })}\n`);
    const r = await cli([before, after, output]);
    expect(r.code).toBe(1);
    expect(r.stderr).not.toContain('@');
  });
});
