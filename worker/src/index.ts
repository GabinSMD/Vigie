import type { ConsigneRequest, ConsignesResponse, DecisionsResponse, OrdreResponse, OrdresResponse, OrdreStatus, ProjetsResponse, SessionsResponse } from '../../src/data/api';
import { sanitizeSnapshotPullRequests, type SessionSnapshot } from '../../src/data/snapshot';
import config from '../../config/projets.json';
import { sessionIsOver } from '../../src/data/consigne';
import { redactPersonalDataDeep } from '../../src/data/personalData';
import { etatAlertes, reglerAlertes, verifierAlertes } from './alertes';
import { sameSecret, verifyAccess, type AccessEnv, type AccessIdentity } from './access';
import { readDecisions, type Log } from './decisions';
import { readSuivi } from './espaces';
import { GithubClient, type FetchFn, type GithubEnv } from './github';
import {
  MESSAGES,
  OrdreError,
  STATUSES,
  attachAnswers,
  checkAnswer,
  checkConsigne,
  createConsigne,
  createOrdre,
  listConsignes,
  listOrdres,
  parseOrdreRequest,
  parseUpdate,
  readJson,
  updateOrdre,
} from './ordres';
import { readProjects, type ProjetConfig } from './projets';
import { ranger } from './rangement';

export interface Env extends GithubEnv, AccessEnv {
  VIGIE_SNAPSHOT: KVNamespace;
  /** File des ordres et journal (D1). Absente tant que la base n'est pas créée : les routes d'ordres répondent 503. */
  VIGIE_DB?: D1Database;
  /** Jeton porteur du pilote (secret Wrangler), exigé en plus d'Access sur GET et PATCH /api/ordres. */
  PILOT_TOKEN?: string;
  /** Ton adresse (D2), exigée pour lire et pour répondre. Absente : 401. */
  ACCESS_ALLOWED_EMAIL?: string;
  /** Ta deuxième adresse, celle que donne la connexion unique (secret Wrangler, facultatif). */
  ACCESS_SSO_EMAIL?: string;
  /** Client ID du jeton de service Access du pilote, comparé à `common_name`. Absent : routes du pilote en 401. */
  ACCESS_PILOT_CLIENT_ID?: string;
  /** Fichiers de l'app (`dist/`), servis par le même Worker (static assets). Absent en test. */
  ASSETS?: Fetcher;
}

export interface Deps {
  fetch: FetchFn;
  projets: ProjetConfig[];
  now: () => Date;
  /** Journal du Worker (`wrangler tail`). Jamais le contenu d'un bloc ni un secret. */
  log?: Log;
}

export const SNAPSHOT_KEY = 'snapshot';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const defaults = (): Deps => ({
  fetch: (input, init) => fetch(input, init),
  projets: (config.projets as { id: string; owner: string; repo: string; nom: string }[]),
  now: () => new Date(),
  log: (line) => console.warn(line),
});

/** Instantané écrit par le pilote : null s'il n'existe pas encore, `invalid` s'il est illisible. */
async function readSnapshot(env: Env, log: Log = () => {}): Promise<SessionSnapshot | null | 'invalid'> {
  const raw = await env.VIGIE_SNAPSHOT.get(SNAPSHOT_KEY);
  if (raw === null) return null;
  let snapshot: SessionSnapshot;
  try {
    snapshot = JSON.parse(raw) as SessionSnapshot;
  } catch {
    return 'invalid';
  }
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.sessions) || typeof snapshot.generatedAt !== 'string') return 'invalid';
  // `pullRequests` (issue #93) : une entrée invalide est ignorée, sans rejeter l'instantané. Le journal compte, sans recopier.
  const { snapshot: clean, dropped } = sanitizeSnapshotPullRequests(snapshot);
  if (dropped > 0) log(`sessions: ${dropped} entrée(s) de pullRequests ignorée(s) dans l'instantané`);
  return clean;
}

async function loadDecisions(env: Env, deps: Deps, projets: ProjetConfig[]): Promise<DecisionsResponse> {
  const log = deps.log ?? (() => {});
  let snapshot = await readSnapshot(env, log);
  if (snapshot === 'invalid') {
    log('decisions: instantané illisible, questions des sessions ignorées');
    snapshot = null;
  }
  const gh = new GithubClient(env, deps.fetch, () => deps.now().getTime());
  return readDecisions(gh, projets, snapshot, deps.now(), log);
}

const READS = new Set(['/api/projets', '/api/sessions', '/api/decisions']);

const ORDRE_PATH = /^\/api\/ordres\/(ord_[0-9A-Z]{22})$/;

type Auth = { ok: true; identity: AccessIdentity } | { ok: false; response: Response };

/** Contrôle 1 du § 4.2 : identité Access valide, sinon 401. La raison va au journal, jamais le jeton. */
async function access(request: Request, env: Env, deps: Deps): Promise<Auth> {
  const result = await verifyAccess(request, env, deps.fetch, deps.now().getTime());
  if (result.ok) return result;
  (deps.log ?? (() => {}))(`ordres: identité Access refusée (${result.reason})`);
  return { ok: false, response: json({ error: 'unauthorized', message: MESSAGES.unauthorized }, 401) };
}

/**
 * Valeur de configuration utilisable, ou `null` si elle est absente, vide ou encore factice
 * (`a-remplacer…`, valeurs livrées dans `worker/wrangler.toml` avant la mise en route) :
 * une valeur factice donne 401 `access_not_configured`, pas un 403 trompeur.
 */
export function configured(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || /^a-remplacer(?:$|[.@])/i.test(trimmed)) return null;
  return trimmed;
}

const notConfigured = () => json({ error: 'access_not_configured', message: MESSAGES.unauthorized }, 401);

/**
 * Le pilote : Access par son jeton de service (et lui seul : `common_name` = `ACCESS_PILOT_CLIENT_ID`),
 * puis `Authorization: Bearer <PILOT_TOKEN>`. Une connexion personnelle reçoit 403, même avec le bon jeton.
 */
async function pilot(request: Request, env: Env, deps: Deps): Promise<Auth> {
  const auth = await access(request, env, deps);
  if (!auth.ok) return auth;
  const clientId = configured(env.ACCESS_PILOT_CLIENT_ID);
  if (!clientId) return { ok: false, response: notConfigured() };
  if (auth.identity.kind !== 'service' || auth.identity.clientId !== clientId) {
    (deps.log ?? (() => {}))('ordres: route du pilote appelée sans son jeton de service');
    return { ok: false, response: json({ error: 'forbidden', message: 'Réservé au pilote.' }, 403) };
  }
  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!env.PILOT_TOKEN || !token || !(await sameSecret(token, env.PILOT_TOKEN))) {
    (deps.log ?? (() => {}))('ordres: jeton du pilote absent ou faux');
    return { ok: false, response: json({ error: 'unauthorized', message: 'Jeton du pilote absent ou faux.' }, 401) };
  }
  return auth;
}

/**
 * Garde contre les requêtes intersites (CSRF) sur POST et PATCH, avant de lire le corps :
 * `Content-Type: application/json` exigé (un formulaire ne peut pas l'envoyer sans requête préalable CORS,
 * à laquelle le Worker ne répond pas), puis `Sec-Fetch-Site` et `Origin`, s'ils sont présents, doivent
 * désigner la même origine.
 */
function sameOriginJson(request: Request): Response | null {
  const type = (request.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') return json({ error: 'unsupported_media_type', message: MESSAGES.bad_request }, 415);
  const site = request.headers.get('Sec-Fetch-Site');
  if (site !== null && site !== 'same-origin') return json({ error: 'cross_site', message: MESSAGES.cross_site }, 403);
  const origin = request.headers.get('Origin');
  if (origin !== null && origin !== new URL(request.url).origin) return json({ error: 'cross_site', message: MESSAGES.cross_site }, 403);
  return null;
}

/**
 * Toi, et toi seul : identité Access d'une personne (un jeton de service reçoit 403 : le pilote ne crée
 * ni ne lit jamais un ordre de l'app), dont l'adresse est exactement `ACCESS_ALLOWED_EMAIL` ou `ACCESS_SSO_EMAIL` (D2).
 * `guard` : la garde CSRF, pour les écritures, passe entre l'identité et l'adresse.
 */
async function owner(request: Request, env: Env, deps: Deps, guard: boolean): Promise<{ ok: true; email: string } | { ok: false; response: Response }> {
  const auth = await access(request, env, deps);
  if (!auth.ok) return auth;
  if (guard) {
    const refused = sameOriginJson(request);
    if (refused) return { ok: false, response: refused };
  }
  if (auth.identity.kind !== 'user') return { ok: false, response: json({ error: 'forbidden', message: MESSAGES.forbidden }, 403) };
  // D2 : tes seules adresses, comparées exactement, même si la politique Access était élargie.
  const allowed = configured(env.ACCESS_ALLOWED_EMAIL)?.toLowerCase();
  if (!allowed) return { ok: false, response: notConfigured() };
  const sso = configured(env.ACCESS_SSO_EMAIL)?.toLowerCase();
  const email = auth.identity.email.trim().toLowerCase();
  if (email !== allowed && email !== sso) {
    (deps.log ?? (() => {}))('ordres: adresse non autorisée');
    return { ok: false, response: json({ error: 'forbidden', message: MESSAGES.adresse_non_autorisee }, 403) };
  }
  return { ok: true, email: auth.identity.email };
}

/**
 * Consigne (#94) : la session doit être dans l'instantané courant, dans le même projet, et ne pas être
 * terminée ni déconnectée. Rien d'autre n'est cru de la requête : la cible est recopiée depuis l'instantané.
 */
async function postConsigne(env: Env, deps: Deps, db: D1Database, req: ConsigneRequest, email: string): Promise<Response> {
  const { projets } = await readSuivi(db, deps.projets, deps.log);
  if (!projets.some((p) => p.id === req.projectId)) return json({ error: 'session_inconnue', message: MESSAGES.session_inconnue }, 404);
  const snapshot = await readSnapshot(env);
  const session = snapshot && snapshot !== 'invalid' ? snapshot.sessions.find((s) => s?.id === req.sessionId && s.projectId === req.projectId) : undefined;
  if (!session || typeof session.id !== 'string') return json({ error: 'session_inconnue', message: MESSAGES.session_inconnue }, 404);
  if (sessionIsOver({ statusLabel: String(session.statusLabel ?? ''), disconnected: session.disconnected })) {
    return json({ error: 'session_terminee', message: MESSAGES.session_terminee }, 422);
  }
  const text = checkConsigne(req);
  const ordre = await createConsigne(db, { projectId: session.projectId, sessionId: session.id }, text, email, deps.now());
  const body: OrdreResponse = { ordre };
  return json(body, 201);
}

async function ordres(request: Request, env: Env, deps: Deps, pathname: string): Promise<Response> {
  const db = env.VIGIE_DB;
  if (pathname === '/api/consignes') {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    const me = await owner(request, env, deps, false);
    if (!me.ok) return me.response;
    if (!db) return json({ error: 'db_unavailable' }, 503);
    const sessionId = new URL(request.url).searchParams.get('sessionId') ?? '';
    if (!sessionId || sessionId.length > 200) return json({ error: 'bad_request', message: MESSAGES.bad_request }, 400);
    const body: ConsignesResponse = { generatedAt: deps.now().toISOString(), consignes: await listConsignes(db, sessionId, deps.now()) };
    return json(body);
  }
  if (pathname === '/api/ordres' && request.method === 'POST') {
    const me = await owner(request, env, deps, true);
    if (!me.ok) return me.response;
    if (!db) return json({ error: 'db_unavailable' }, 503);
    const req = parseOrdreRequest(await readJson(request));
    if (req.type === 'consigne') return postConsigne(env, deps, db, req, me.email);
    const { projets } = await readSuivi(db, deps.projets, deps.log);
    const projet = projets.find((p) => p.id === req.projectId);
    if (!projet) return json({ error: 'decision_inconnue', message: MESSAGES.decision_inconnue }, 404);
    let known: DecisionsResponse;
    try {
      known = await loadDecisions(env, deps, [projet]);
    } catch {
      return json({ error: 'decisions_unavailable' }, 502);
    }
    const decision = known.decisions.find((d) => d.id === req.decisionId);
    if (!decision) return json({ error: 'decision_inconnue', message: MESSAGES.decision_inconnue }, 404);
    const text = checkAnswer(decision, req);
    const ordre = await createOrdre(db, decision, req, text, me.email, deps.now());
    const body: OrdreResponse = { ordre };
    return json(body, 201);
  }
  if (pathname === '/api/ordres' && request.method === 'GET') {
    const auth = await pilot(request, env, deps);
    if (!auth.ok) return auth.response;
    if (!db) return json({ error: 'db_unavailable' }, 503);
    const status = (new URL(request.url).searchParams.get('status') ?? 'en_attente') as OrdreStatus;
    if (!STATUSES.includes(status)) return json({ error: 'bad_request', message: `status : ${STATUSES.join(', ')}.` }, 400);
    const body: OrdresResponse = { generatedAt: deps.now().toISOString(), ordres: await listOrdres(db, status, deps.now()) };
    return json(body);
  }
  const match = ORDRE_PATH.exec(pathname);
  if (match && request.method === 'PATCH') {
    const auth = await pilot(request, env, deps);
    if (!auth.ok) return auth.response;
    const guard = sameOriginJson(request);
    if (guard) return guard;
    if (!db) return json({ error: 'db_unavailable' }, 503);
    const ordre = await updateOrdre(db, match[1], parseUpdate(await readJson(request)), deps.now());
    const body: OrdreResponse = { ordre };
    return json(body);
  }
  if (pathname === '/api/ordres' || match) return json({ error: 'method_not_allowed' }, 405);
  return json({ error: 'not_found' }, 404);
}

/** `POST /api/rangement` : toi seul peux ranger tes dépôts par projet Claude (docs/espaces.md). */
async function rangement(request: Request, env: Env, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const me = await owner(request, env, deps, true);
  if (!me.ok) return me.response;
  if (!env.VIGIE_DB) return json({ error: 'db_unavailable' }, 503);
  const comptes = Object.keys(JSON.parse(env.GITHUB_INSTALLATIONS) as Record<string, number>);
  return json(await ranger(env.VIGIE_DB, deps.projets, comptes, await readJson(request)));
}

/** `/api/alertes` : la clé publique et le dernier passage (GET), activer ou désactiver un appareil (POST). */
async function alertes(request: Request, env: Env, deps: Deps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const me = await owner(request, env, deps, request.method === 'POST');
  if (!me.ok) return me.response;
  if (!env.VIGIE_DB) return json({ error: 'db_unavailable' }, 503);
  if (request.method === 'GET') return json(await etatAlertes(env.VIGIE_DB));
  return json(await reglerAlertes(env.VIGIE_DB, deps.fetch, await readJson(request), deps.now(), deps.log));
}

/** Passage planifié (`[triggers]` dans wrangler.toml) : alerte les appareils abonnés. */
export async function passage(env: Env, deps: Deps = defaults()): Promise<void> {
  const db = env.VIGIE_DB;
  if (!db) return;
  const log = deps.log ?? (() => {});
  await verifierAlertes({
    db,
    gh: new GithubClient(env, deps.fetch, () => deps.now().getTime()),
    fetch: deps.fetch,
    projets: (await readSuivi(db, deps.projets, log)).projets,
    now: deps.now(),
    log,
  });
}

/**
 * Routes, toutes avec l'identité Access vérifiée : GET /api/projets, /api/sessions et /api/decisions
 * (lecture, toi seul) ; /api/ordres (file des ordres) et GET /api/consignes (consignes d'une session), POST /api/rangement (projets Claude) et
 * /api/alertes (notifications). Tout le reste est refusé.
 */
export async function handle(request: Request, env: Env, deps: Deps = defaults()): Promise<Response> {
  const { pathname } = new URL(request.url);
  /** Dépôts suivis : la liste publique, complétée par la base privée. Lue seulement par les routes qui en ont besoin. */
  const suivi = () => readSuivi(env.VIGIE_DB, deps.projets, deps.log);
  if (pathname === '/api/ordres' || pathname.startsWith('/api/ordres/') || pathname === '/api/consignes') {
    try {
      return await ordres(request, env, deps, pathname);
    } catch (error) {
      if (error instanceof OrdreError) return json(error.body, error.status);
      (deps.log ?? (() => {}))('ordres: erreur interne');
      return json({ error: 'internal' }, 500);
    }
  }
  if (pathname === '/api/rangement' || pathname === '/api/alertes') {
    try {
      return await (pathname === '/api/alertes' ? alertes : rangement)(request, env, deps);
    } catch (error) {
      if (error instanceof OrdreError) return json(error.body, error.status);
      (deps.log ?? (() => {}))(`${pathname}: erreur interne`);
      return json({ error: 'internal' }, 500);
    }
  }
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  if (!READS.has(pathname)) return json({ error: 'not_found' }, 404);
  // Access protège déjà tout le domaine ; le Worker revérifie, car ces réponses parlent aussi de dépôts privés.
  const me = await owner(request, env, deps, false);
  if (!me.ok) return me.response;

  if (pathname === '/api/projets') {
    try {
      const { projets, espaces } = await suivi();
      const gh = new GithubClient(env, deps.fetch, () => deps.now().getTime());
      const body: ProjetsResponse = { ...(await readProjects(gh, projets, deps.now(), deps.log)), spaces: espaces };
      return json(body);
    } catch {
      return json({ error: 'github_unavailable' }, 502);
    }
  }

  if (pathname === '/api/sessions') {
    const read = await readSnapshot(env, deps.log);
    if (read === 'invalid') return json({ error: 'snapshot_invalid' }, 502);
    // Seconde ligne après le pilote : pas d'adresse e-mail ni de numéro de téléphone (docs/instantane-sessions.md).
    const { value: snapshot, count } = redactPersonalDataDeep(read);
    if (count > 0) (deps.log ?? (() => {}))(`sessions: données personnelles retirées de ${count} champs de l'instantané`);
    const body: SessionsResponse = { snapshotAt: snapshot?.generatedAt ?? null, snapshot };
    return json(body);
  }

  if (pathname === '/api/decisions') {
    const log = deps.log ?? (() => {});
    let body: DecisionsResponse;
    try {
      body = await loadDecisions(env, deps, (await suivi()).projets);
    } catch {
      return json({ error: 'decisions_unavailable' }, 502);
    }
    // Sans la base (pas encore créée, ou en panne), les décisions s'affichent quand même, sans leur ordre.
    if (env.VIGIE_DB) {
      try {
        body = { ...body, decisions: await attachAnswers(env.VIGIE_DB, body.decisions, deps.now()) };
      } catch {
        log('decisions: lecture des ordres impossible, décisions sans réponse');
      }
    }
    return json(body);
  }

  return json({ error: 'not_found' }, 404);
}

/** L'app ne charge que ses propres fichiers, n'est encadrée que par home (src/data/embedded.ts), et n'encadre que l'Assistant de la maison (src/data/assistant.ts) :
    home, et Authelia, par où il passe sans rien montrer. */
const CSP =
  "default-src 'self'; img-src 'self' data:; frame-src https://home.gabin-simond.fr https://auth.home.gabin-simond.fr; " +
  "frame-ancestors https://home.gabin-simond.fr; base-uri 'none'; object-src 'none'; form-action 'self'";

const isApi = (pathname: string) => pathname === '/api' || pathname.startsWith('/api/');

/** Point d'entrée : `/api/*` passe par l'API, tout le reste est servi depuis les fichiers de l'app. */
export async function route(request: Request, env: Env, deps?: Deps): Promise<Response> {
  if (isApi(new URL(request.url).pathname)) return handle(request, env, deps);
  if (!env.ASSETS) return json({ error: 'not_found' }, 404);
  const page = await env.ASSETS.fetch(request);
  const headers = new Headers(page.headers);
  headers.set('Content-Security-Policy', CSP);
  return new Response(page.body, { status: page.status, statusText: page.statusText, headers });
}

export default {
  fetch: (request: Request, env: Env) => route(request, env),
  scheduled: (_controller: ScheduledController, env: Env) => passage(env),
};
