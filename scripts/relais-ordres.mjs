#!/usr/bin/env node
// Relais des ordres : transmet en une minute les réponses et les consignes de Vigie aux sessions cloud, sans passer
// par une session Claude. À lancer sur penny par un minuteur (docs/relais-ordres.md).
//
//   node scripts/relais-ordres.mjs            un passage
//   node scripts/relais-ordres.mjs --dry-run  lit la file, ne prend et n'envoie rien

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { nodeIsRecentEnough, NODE_MIN, parseArgs, parseSendResult, readConfig, retryOnce, runPass } from './relais-ordres/lib.mjs';

const HTTP_TIMEOUT = 15_000;
const CLI_TIMEOUT = 60_000;

const say = (line) => console.log(line);
const fail = (line) => {
  console.error(`relais-ordres : ${line}`);
  process.exit(1);
};

/** Lance une commande sans shell, écrit `input` sur son entrée standard, rend le code et la sortie. */
function run(command, args, input = '') {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], timeout: CLI_TIMEOUT });
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.on('error', () => resolve({ code: -1, stdout: '' }));
    child.on('close', (code) => resolve({ code: code ?? -1, stdout }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    fail(error.message);
  }
  if (options.help) {
    say('Usage : node scripts/relais-ordres.mjs [--dry-run]');
    say('Variables : VIGIE_URL, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET, VIGIE_PILOT_TOKEN ; CLAUDE_BIN (facultatif).');
    say('Guide : docs/relais-ordres.md');
    return;
  }
  if (!nodeIsRecentEnough(process.versions.node)) fail(`Node ${NODE_MIN.join('.')} ou plus récent est requis (ici ${process.versions.node}).`);

  let config;
  try {
    config = readConfig(process.env);
  } catch (error) {
    fail(error.message);
  }
  const claude = process.env.CLAUDE_BIN?.trim() || 'claude';

  // Sans la CLI, on ne prend rien : les ordres attendent le passage du pilote.
  if (!options.dryRun && (await run(claude, ['--version'])).code !== 0) fail('la CLI claude est introuvable (CLAUDE_BIN).');

  const { looksLikeSecret } = await import('../src/data/secrets.ts');
  const { redactPersonalData } = await import('../src/data/personalData.ts');
  const hasPersonalData = (text) => redactPersonalData(text) !== text;
  const { projets } = JSON.parse(readFileSync(new URL('../config/projets.json', import.meta.url), 'utf8'));
  const hasGh = (await run('gh', ['--version'])).code === 0;

  const request = (path, init = {}) =>
    fetch(`${config.base}${path}`, {
      ...init,
      headers: { ...config.headers, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      redirect: 'error', // Une redirection vers la page de connexion Access n'est pas une réponse.
      signal: AbortSignal.timeout(HTTP_TIMEOUT),
    });

  const api = {
    // Une seule nouvelle tentative, et seulement ici : relire la file ne change rien (voir retryOnce).
    // Au pire 15 s + 3 s + 15 s, bien sous la minute du minuteur.
    list: () =>
      retryOnce(async () => {
        const response = await request('/api/ordres?status=en_attente');
        if (!response.ok) throw new Error(`lecture de la file refusée (${response.status})`);
        const body = await response.json();
        return Array.isArray(body.ordres) ? body.ordres : [];
      }),
    patch: async (id, body) => {
      const response = await request(`/api/ordres/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
      return { status: response.status };
    },
  };

  const send = async (sessionId, message) => {
    const { code, stdout } = await run(claude, ['-p', '--cloud', sessionId, '--output-format', 'json'], message);
    return parseSendResult(stdout, code);
  };

  const comment = hasGh
    ? async (projet, number, body) => {
        const path = `repos/${projet.owner}/${projet.repo}/issues/${number}/comments`;
        return (await run('gh', ['api', '-X', 'POST', path, '--input', '-'], JSON.stringify({ body }))).code === 0;
      }
    : null;

  let summary;
  try {
    summary = await runPass({ api, send, comment, looksLikeSecret, hasPersonalData, projets, log: say, dryRun: options.dryRun });
  } catch (error) {
    fail(error.name === 'TimeoutError' ? 'Vigie ne répond pas.' : error.message);
  }
  if (summary.errors) process.exit(1);
}

await main();
