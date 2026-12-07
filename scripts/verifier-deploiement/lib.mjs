// Vérifie qu'un `wrangler deploy` a vraiment publié quelque chose sur Cloudflare (#101).
// Le code de sortie de wrangler ne suffit pas : lancé par bun, il sort en 0 sans rien déployer.
// Les messages ne recopient jamais la sortie de wrangler : elle peut contenir l'adresse de l'auteur d'un déploiement,
// et les journaux d'Actions de ce dépôt public sont lisibles par tous.

/** Lit la sortie de `wrangler deployments list --json` (tableau JSON, parfois précédé de lignes de wrangler). */
export function parseDeployments(text) {
  const start = text.search(/^\s*\[/m);
  if (start === -1) throw new Error('Sortie de « wrangler deployments list --json » illisible : pas de tableau JSON.');
  let list;
  try {
    list = JSON.parse(text.slice(start));
  } catch {
    throw new Error('Sortie de « wrangler deployments list --json » illisible : JSON invalide.');
  }
  if (!Array.isArray(list)) throw new Error('Sortie de « wrangler deployments list --json » inattendue : pas un tableau.');
  return list;
}

/** Le déploiement le plus récent (par date de création), ou null s'il n'y en a aucun. */
export function latestDeployment(list) {
  let latest = null;
  for (const d of list) {
    if (!latest || Date.parse(d.created_on) > Date.parse(latest.created_on)) latest = d;
  }
  return latest;
}

/** La version publiée, lue dans le fichier de sortie de wrangler (WRANGLER_OUTPUT_FILE_PATH, une entrée JSON par ligne). */
export function deployedVersionId(ndjson) {
  let versionId = null;
  for (const line of ndjson.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.type === 'deploy' && typeof entry.version_id === 'string') versionId = entry.version_id;
  }
  return versionId;
}

/** Compare les déploiements avant et après : il faut un nouveau déploiement qui sert la version publiée à 100 %. */
export function checkDeployment({ before, after, versionId }) {
  if (!versionId) {
    return { ok: false, message: 'wrangler deploy n’a annoncé aucune version publiée : rien n’a été déployé.' };
  }
  const previous = latestDeployment(before);
  const latest = latestDeployment(after);
  if (!latest || (previous && latest.id === previous.id)) {
    return { ok: false, message: 'Cloudflare ne montre aucun nouveau déploiement : le dernier est toujours le même.' };
  }
  const served = (latest.versions ?? []).find((v) => v.version_id === versionId);
  if (!served || served.percentage !== 100) {
    return {
      ok: false,
      message: `Le dernier déploiement Cloudflare ne sert pas la version ${versionId} à 100 %.`,
    };
  }
  return { ok: true, message: `Déploiement vérifié : version ${versionId} servie à 100 % depuis ${latest.created_on}.` };
}
