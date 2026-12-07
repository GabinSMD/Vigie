#!/usr/bin/env node
// Vérifie après coup qu'un déploiement a bien eu lieu sur Cloudflare (job `deploy` de .github/workflows/ci.yml, #101).
// Usage : node scripts/verifier-deploiement.mjs <avant.json> <apres.json> <sortie-wrangler.ndjson>
//   avant.json / apres.json : sorties de `npx wrangler deployments list --json` avant et après `wrangler deploy` ;
//   sortie-wrangler.ndjson  : fichier écrit par `wrangler deploy` quand WRANGLER_OUTPUT_FILE_PATH est posé.
// Sort en 1 si Cloudflare ne montre pas un nouveau déploiement qui sert la version publiée.

import { readFile } from 'node:fs/promises';
import { checkDeployment, deployedVersionId, parseDeployments } from './verifier-deploiement/lib.mjs';

const [beforePath, afterPath, outputPath] = process.argv.slice(2);
if (!beforePath || !afterPath || !outputPath) {
  console.error('Usage : node scripts/verifier-deploiement.mjs <avant.json> <apres.json> <sortie-wrangler.ndjson>');
  process.exit(2);
}

try {
  const before = parseDeployments(await readFile(beforePath, 'utf8'));
  const after = parseDeployments(await readFile(afterPath, 'utf8'));
  const versionId = deployedVersionId(await readFile(outputPath, 'utf8').catch(() => ''));
  const result = checkDeployment({ before, after, versionId });
  (result.ok ? console.log : console.error)(result.message);
  process.exit(result.ok ? 0 : 1);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Vérification du déploiement impossible.');
  process.exit(1);
}
