import type { ApiSpace } from '../../src/data/api';
import { projectUrl } from '../../src/data/threadLink';
import type { Log } from './decisions';
import type { ProjetConfig } from './projets';

/** Dépôts suivis et leur rangement par projet Claude. */
export interface Suivi {
  projets: ProjetConfig[];
  espaces: ApiSpace[];
}

interface EspaceRow {
  id: string;
  nom: string;
  url: string | null;
}
interface DepotRow {
  id: string;
  owner: string;
  repo: string;
  nom: string;
  espace_id: string | null;
}

/**
 * Complète `config/projets.json` avec la base privée (tables `espaces` et `depots`, docs/espaces.md) :
 * une ligne de même `id` ne change que le nom et l'espace, une autre ajoute un dépôt suivi.
 * Sans la base, ou si elle ne répond pas, la liste publique reste seule, sans rangement.
 */
export async function readSuivi(db: D1Database | undefined, config: ProjetConfig[], log: Log = () => {}): Promise<Suivi> {
  if (!db) return { projets: config, espaces: [] };
  let espaces: EspaceRow[];
  let depots: DepotRow[];
  try {
    [espaces, depots] = await Promise.all([
      db.prepare('SELECT id, nom, url FROM espaces ORDER BY rang, nom').all<EspaceRow>().then((r) => r.results),
      db.prepare('SELECT id, owner, repo, nom, espace_id FROM depots ORDER BY rang, nom').all<DepotRow>().then((r) => r.results),
    ]);
  } catch {
    log('espaces: lecture de la base impossible, dépôts affichés sans rangement');
    return { projets: config, espaces: [] };
  }
  const known = new Set(espaces.map((e) => e.id));
  const rows = new Map(depots.map((d) => [d.id, d]));
  const space = (d: DepotRow) => (d.espace_id && known.has(d.espace_id) ? { espaceId: d.espace_id } : {});
  const fromConfig = config.map((p) => {
    const row = rows.get(p.id);
    return row ? { ...p, nom: row.nom, ...space(row) } : p;
  });
  const configIds = new Set(config.map((p) => p.id));
  const added = depots
    .filter((d) => !configIds.has(d.id))
    .map((d): ProjetConfig => ({ id: d.id, owner: d.owner, repo: d.repo, nom: d.nom, ajoute: true, ...space(d) }));
  return {
    projets: [...fromConfig, ...added],
    espaces: espaces.map((e) => {
      const url = projectUrl(e.url);
      return { id: e.id, name: e.nom, ...(url ? { url } : {}) };
    }),
  };
}
