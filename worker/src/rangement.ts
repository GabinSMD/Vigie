import type { RangementResponse } from '../../src/data/api';
import { cleanProjectUrl } from '../../src/data/threadLink';
import { readSuivi } from './espaces';
import { MESSAGES, OrdreError } from './ordres';
import type { ProjetConfig } from './projets';

/**
 * Au-delà, `GET /api/projets` dépasserait les 50 sous-requêtes d'un Worker gratuit :
 * un jeton par compte GitHub, puis deux lectures par dépôt.
 */
export const DEPOTS_MAX = 20;
export const NOM_MAX = 40;

const fail = (status: number, error: string, message: string): never => {
  throw new OrdreError(status, { error, message });
};
const badRequest = () => fail(400, 'bad_request', MESSAGES.bad_request);

const REPO = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;

function readName(value: unknown): string {
  if (typeof value !== 'string') return badRequest();
  const name = value.trim();
  if (!name) return fail(422, 'nom_manquant', 'Donne un nom au projet.');
  if ([...name].length > NOM_MAX) return fail(422, 'nom_trop_long', `Le nom dépasse ${NOM_MAX} caractères.`);
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name)) return fail(422, 'nom_invalide', 'Le nom contient des caractères invisibles : retape-le.');
  return name;
}

function readUrl(value: unknown): string | null {
  if (typeof value !== 'string') return badRequest();
  if (!value.trim()) return null;
  return cleanProjectUrl(value) ?? fail(422, 'adresse_invalide', 'Adresse non reconnue : ouvre le projet dans Claude et copie l’adresse de la page.');
}

/** Applique une modification (`RangementRequest`). Rien n'est cru de la requête : chaque identifiant est relu dans la base. */
export async function ranger(db: D1Database, config: ProjetConfig[], comptes: string[], body: Record<string, unknown>): Promise<RangementResponse> {
  const spaceExists = async (id: string) => (await db.prepare('SELECT id FROM espaces WHERE id = ?').bind(id).first()) !== null;
  const checkSpace = async (id: string) => {
    if (!(await spaceExists(id))) fail(404, 'projet_inconnu', 'Projet introuvable : recharge la page.');
  };
  const readSpaceId = async (value: unknown): Promise<string | null> => {
    if (value === null) return null;
    if (!isId(value)) return badRequest();
    await checkSpace(value);
    return value;
  };
  const findDepot = async (id: unknown): Promise<ProjetConfig> => {
    if (!isId(id)) return badRequest();
    const { projets } = await readSuivi(db, config);
    return projets.find((p) => p.id === id) ?? fail(404, 'depot_inconnu', 'Dépôt introuvable : recharge la page.');
  };

  switch (body.action) {
    case 'enregistrer-projet': {
      const name = readName(body.name);
      const url = readUrl(body.url);
      if (body.id === undefined) {
        const id = `p-${crypto.randomUUID().slice(0, 8)}`;
        await db
          .prepare('INSERT INTO espaces (id, nom, url, rang) SELECT ?, ?, ?, COALESCE(MAX(rang), 0) + 1 FROM espaces')
          .bind(id, name, url)
          .run();
        return { id };
      }
      if (!isId(body.id)) return badRequest();
      await checkSpace(body.id);
      await db.prepare('UPDATE espaces SET nom = ?, url = ? WHERE id = ?').bind(name, url, body.id).run();
      return { id: body.id };
    }
    case 'supprimer-projet': {
      if (!isId(body.id)) return badRequest();
      await checkSpace(body.id);
      if (await db.prepare('SELECT id FROM depots WHERE espace_id = ? LIMIT 1').bind(body.id).first()) {
        return fail(409, 'projet_non_vide', 'Déplace d’abord ses dépôts vers un autre projet.');
      }
      await db.prepare('DELETE FROM espaces WHERE id = ?').bind(body.id).run();
      return { id: body.id };
    }
    case 'ajouter-depot': {
      const match = typeof body.repo === 'string' ? REPO.exec(body.repo.trim()) : null;
      if (!match) return fail(422, 'depot_invalide', 'Écris le dépôt sous la forme compte/depot, ou colle son adresse GitHub.');
      const [, compte, repo] = match as unknown as [string, string, string];
      const owner = comptes.find((c) => c.toLowerCase() === compte.toLowerCase());
      if (!owner) return fail(422, 'compte_inconnu', `Vigie n’est pas installée sur le compte GitHub « ${compte} ».`);
      const spaceId = await readSpaceId(body.spaceId);
      const { projets } = await readSuivi(db, config);
      if (projets.some((p) => `${p.owner}/${p.repo}`.toLowerCase() === `${owner}/${repo}`.toLowerCase())) {
        return fail(409, 'depot_deja_suivi', 'Ce dépôt est déjà suivi : déplace-le depuis la liste.');
      }
      if (projets.length >= DEPOTS_MAX) return fail(409, 'trop_de_depots', `Vigie suit ${DEPOTS_MAX} dépôts au plus : retires-en un d’abord.`);
      const slug = repo.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      const id = projets.some((p) => p.id === slug) ? `${owner.toLowerCase()}-${slug}` : slug;
      await db
        .prepare('INSERT INTO depots (id, owner, repo, nom, espace_id, rang) SELECT ?, ?, ?, ?, ?, COALESCE(MAX(rang), 0) + 1 FROM depots')
        .bind(id, owner, repo, repo, spaceId)
        .run();
      return { id };
    }
    case 'deplacer-depot': {
      const depot = await findDepot(body.id);
      const spaceId = await readSpaceId(body.spaceId);
      await db
        .prepare(
          `INSERT INTO depots (id, owner, repo, nom, espace_id, rang) SELECT ?, ?, ?, ?, ?, COALESCE(MAX(rang), 0) + 1 FROM depots WHERE true
           ON CONFLICT (id) DO UPDATE SET espace_id = excluded.espace_id`,
        )
        .bind(depot.id, depot.owner, depot.repo, depot.nom, spaceId)
        .run();
      return { id: depot.id };
    }
    case 'retirer-depot': {
      const depot = await findDepot(body.id);
      if (!depot.ajoute) return fail(409, 'depot_de_base', 'Ce dépôt fait partie de la liste de base de Vigie : il ne se retire pas ici.');
      await db.prepare('DELETE FROM depots WHERE id = ?').bind(depot.id).run();
      return { id: depot.id };
    }
    default:
      return badRequest();
  }
}
