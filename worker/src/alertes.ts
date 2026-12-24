import type { AlertesRequest, AlertesResponse } from '../../src/data/api';
import { buildLiveData } from '../../src/data/live';
import type { SessionSnapshot } from '../../src/data/snapshot';
import type { TodoItem } from '../../src/data/types';
import type { FetchFn, GithubClient } from './github';
import { OrdreError } from './ordres';
import { readProjects, type ProjetConfig } from './projets';
import { Vapid, fromB64url, send, type Appareil } from './webpush';

/**
 * Notifications (docs/alertes.md) : un passage toutes les dix minutes compare les PR à ce qui a déjà été vu,
 * et alerte une seule fois pour une PR qui attend depuis `ATTENTE_MS`.
 */

type Log = (line: string) => void;

/**
 * Délai avant d'alerter : une session Claude répare ou fusionne souvent sa PR dans ce laps de temps.
 * Une minute de moins que deux passages, pour qu'un passage un peu en avance compte quand même.
 */
export const ATTENTE_MS = 19 * 60_000;
/** Pas d'alerte la nuit, heure de Paris : ce qui attend encore part au matin. */
const DEBUT = 8;
const FIN = 22;
/** Avec 20 dépôts (un appel chacun) et 3 comptes, reste loin des 50 sous-requêtes d'un Worker gratuit. */
export const APPAREILS_MAX = 10;

/** Services de push des navigateurs. Tout autre hôte est refusé : le Worker n'appelle pas n'importe quelle adresse. */
const HOSTS = /^(?:fcm\.googleapis\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;

export interface AlerteMessage {
  title: string;
  body: string;
  /** Regroupe les alertes d'une même PR dans le centre de notifications. */
  tag: string;
  /** Écran à ouvrir, sans domaine. */
  path: string;
}

const fail = (status: number, error: string, message: string): never => {
  throw new OrdreError(status, { error, message });
};

async function readVapid(db: D1Database): Promise<Vapid> {
  const read = () => db.prepare('SELECT cle FROM alertes_etat WHERE id = 1').first<{ cle: string | null }>();
  const row = await read();
  if (row?.cle) return Vapid.parse(row.cle);
  // Deux premières visites simultanées : la première clé écrite gagne, et chacun relit celle-là.
  await db
    .prepare('INSERT INTO alertes_etat (id, cle) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET cle = COALESCE(cle, excluded.cle)')
    .bind((await Vapid.create()).serialize())
    .run();
  return Vapid.parse((await read())!.cle!);
}

export async function etatAlertes(db: D1Database): Promise<AlertesResponse> {
  const vapid = await readVapid(db);
  const row = await db.prepare('SELECT passage FROM alertes_etat WHERE id = 1').first<{ passage: string | null }>();
  return { publicKey: vapid.publicKey, checkedAt: row?.passage ?? null };
}

function readAppareil(value: unknown): Appareil {
  const { endpoint, p256dh, auth } = (value ?? {}) as Record<string, unknown>;
  const refuse = () => fail(422, 'abonnement_invalide', "Ce navigateur a donné un abonnement que Vigie ne reconnaît pas.");
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || typeof p256dh !== 'string' || typeof auth !== 'string') return refuse();
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || url.username || !HOSTS.test(url.hostname)) return refuse();
    const point = fromB64url(p256dh);
    if (point.length !== 65 || point[0] !== 4 || fromB64url(auth).length !== 16) return refuse();
  } catch {
    return refuse();
  }
  return { endpoint, p256dh, auth };
}

/** `activer` enregistre l'appareil et lui envoie un essai ; `desactiver` l'oublie. */
export async function reglerAlertes(db: D1Database, fetch: FetchFn, body: Record<string, unknown>, now: Date, log: Log = () => {}): Promise<{ ok: true }> {
  const request = body as unknown as AlertesRequest;
  if (request.action === 'desactiver' && typeof request.endpoint === 'string') {
    await db.prepare('DELETE FROM alertes_appareils WHERE endpoint = ?').bind(request.endpoint).run();
    return { ok: true };
  }
  if (request.action !== 'activer') return fail(400, 'bad_request', 'Requête illisible : recharge la page et réessaie.');
  const appareil = readAppareil(request.device);
  const others = await db.prepare('SELECT COUNT(*) AS n FROM alertes_appareils WHERE endpoint <> ?').bind(appareil.endpoint).first<{ n: number }>();
  if ((others?.n ?? 0) >= APPAREILS_MAX) return fail(409, 'trop_d_appareils', `Vigie prévient ${APPAREILS_MAX} appareils au plus : désactive-en un d'abord.`);
  const essai: AlerteMessage = { title: 'Vigie', body: 'Les notifications marchent sur cet appareil.', tag: 'essai', path: '/' };
  const result = await send(fetch, await readVapid(db), appareil, JSON.stringify(essai), now, log);
  if (result !== 'parti') return fail(502, 'essai_refuse', "Le service de notifications a refusé l'essai : réessaie dans un instant.");
  await db
    .prepare(
      `INSERT INTO alertes_appareils (endpoint, p256dh, auth, cree_le) VALUES (?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
    )
    .bind(appareil.endpoint, appareil.p256dh, appareil.auth, now.toISOString())
    .run();
  return { ok: true };
}

interface Vue {
  depot: string;
  pr: number;
  genre: 'echec' | 'prete';
  vu_le: string;
  envoye_le: string | null;
}

const LABEL = { echec: 'à réparer', prete: 'prête à fusionner' } as const;

/** Une PR : son titre et son écran. Plusieurs : un seul message, qui ouvre « À faire ». */
export function message(due: { item: TodoItem; pr: number; genre: Vue['genre'] }[], name: (repoId: string) => string): AlerteMessage {
  if (due.length === 1) {
    const { item, pr, genre } = due[0]!;
    return {
      title: `${name(item.repoId)} : PR ${LABEL[genre]}`,
      body: `#${pr} ${item.title}\n${item.detail ?? ''}`.trim(),
      tag: `pr-${item.repoId}-${pr}`,
      path: `/depots/${item.repoId}/pr/${pr}`,
    };
  }
  const lines = due.slice(0, 4).map(({ item, pr, genre }) => `${name(item.repoId)} #${pr} ${LABEL[genre]}`);
  if (due.length > 4) lines.push(`et ${due.length - 4} de plus`);
  return { title: `${due.length} PR t'attendent`, body: lines.join('\n'), tag: 'plusieurs', path: '/' };
}

const parisHour = (now: Date) => Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).find((p) => p.type === 'hour')!.value);

export interface Passage {
  db: D1Database;
  gh: GithubClient;
  fetch: FetchFn;
  projets: ProjetConfig[];
  snapshot: SessionSnapshot | null;
  now: Date;
  log: Log;
}

export async function verifierAlertes({ db, gh, fetch, projets, snapshot, now, log }: Passage): Promise<void> {
  await db.prepare('INSERT INTO alertes_etat (id, passage) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET passage = excluded.passage').bind(now.toISOString()).run();
  const hour = parisHour(now);
  if (hour < DEBUT || hour >= FIN) return;
  const appareils = (await db.prepare('SELECT endpoint, p256dh, auth FROM alertes_appareils').all<Appareil>()).results;
  if (appareils.length === 0) return;

  const read = await readProjects(gh, projets, now, log, { states: false });
  const { repos, todo } = buildLiveData(read, { snapshotAt: null, snapshot }, null, now);
  const active = todo.flatMap((item) => {
    const pr = item.id.startsWith('pr-') ? Number(item.ref.replace(/\D/g, '')) : 0;
    return pr && (item.kind === 'echec' || item.kind === 'prete') ? [{ item, pr, genre: item.kind }] : [];
  });
  const isActive = (v: Pick<Vue, 'depot' | 'pr'>, genre: string) => active.some((a) => a.item.repoId === v.depot && a.pr === v.pr && a.genre === genre);

  const vues = (await db.prepare('SELECT depot, pr, genre, vu_le, envoye_le FROM alertes_vues').all<Vue>()).results;
  const kept = vues.filter((v) => {
    const repo = repos.find((r) => r.id === v.depot);
    if (!repo) return false;
    // Dépôt illisible cette fois : on ne sait rien de plus, donc on n'oublie rien.
    if (repo.unreadable) return true;
    if (isActive(v, v.genre)) return true;
    if (!v.envoye_le) return false;
    // Déjà annoncée : oubliée seulement si la PR est fermée ou passée dans l'autre état. Un nouveau push qui
    // relance la CI ne redonne donc pas la même alerte.
    return repo.pullRequests.some((p) => p.number === v.pr) && !isActive(v, v.genre === 'echec' ? 'prete' : 'echec');
  });

  const statements = vues
    .filter((v) => !kept.includes(v))
    .map((v) => db.prepare('DELETE FROM alertes_vues WHERE depot = ? AND pr = ? AND genre = ?').bind(v.depot, v.pr, v.genre));
  const due: typeof active = [];
  for (const a of active) {
    const seen = kept.find((v) => v.depot === a.item.repoId && v.pr === a.pr && v.genre === a.genre);
    if (!seen) {
      statements.push(db.prepare('INSERT INTO alertes_vues (depot, pr, genre, vu_le) VALUES (?, ?, ?, ?)').bind(a.item.repoId, a.pr, a.genre, now.toISOString()));
    } else if (!seen.envoye_le && now.getTime() - Date.parse(seen.vu_le) >= ATTENTE_MS) {
      due.push(a);
    }
  }

  if (due.length > 0) {
    const vapid = await readVapid(db);
    const text = JSON.stringify(message(due, (id) => repos.find((r) => r.id === id)?.name ?? id));
    const results = await Promise.all(appareils.map((a) => send(fetch, vapid, a, text, now, log)));
    results.forEach((r, i) => {
      if (r === 'perdu') statements.push(db.prepare('DELETE FROM alertes_appareils WHERE endpoint = ?').bind(appareils[i]!.endpoint));
    });
    // Aucun appareil servi : rien n'est marqué envoyé, le prochain passage réessaie.
    if (results.includes('parti')) {
      for (const { item, pr, genre } of due) {
        statements.push(db.prepare('UPDATE alertes_vues SET envoye_le = ? WHERE depot = ? AND pr = ? AND genre = ?').bind(now.toISOString(), item.repoId, pr, genre));
      }
    }
  }
  if (statements.length > 0) await db.batch(statements);
}
