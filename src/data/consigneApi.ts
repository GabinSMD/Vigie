import { useCallback, useEffect, useState } from 'react';
import type { ApiError, ConsigneRequest, ConsigneState, ConsignesResponse, OrdreResponse } from './api';
import { dateTimeFr } from '../lib/format';
import { SESSION_EXPIRED } from './ordres';

export const CONSIGNE_NETWORK_ERROR = "Réseau indisponible : ta consigne n'est pas partie. Réessaie.";

/**
 * Consignes en données réelles (#94) : `POST /api/ordres` (type `consigne`) et `GET /api/consignes`.
 * En données fictives, rien ne part : la feuille garde le comportement de démonstration du store.
 */

export type ConsigneResult =
  /** L'ordre est déposé : « Envoyée ». */
  | { kind: 'ok'; consigne: ConsigneState }
  /** Le Worker refuse la consigne (404, 409, 422) : rien n'est créé, la raison est affichée dans la feuille. */
  | { kind: 'refused'; message: string; code?: string }
  /** Rien n'est parti (réseau, connexion expirée, panne). */
  | { kind: 'error'; message: string };

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
const base = (apiUrl: string) => apiUrl.replace(/\/$/, '');

/** Dépose la consigne. Ne lève jamais : le résultat dit quoi afficher. */
export async function postConsigne(apiUrl: string, req: Omit<ConsigneRequest, 'type'>, fetchFn: FetchFn = (i, init) => fetch(i, init)): Promise<ConsigneResult> {
  let response: Response;
  try {
    response = await fetchFn(`${base(apiUrl)}/api/ordres`, {
      method: 'POST',
      credentials: 'include',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'consigne', ...req } satisfies ConsigneRequest),
    });
  } catch {
    return { kind: 'error', message: CONSIGNE_NETWORK_ERROR };
  }
  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    return { kind: 'error', message: response.status === 403 && body?.message ? body.message : SESSION_EXPIRED };
  }
  if (response.status === 201) {
    const body = (await response.json().catch(() => null)) as OrdreResponse | null;
    const o = body?.ordre;
    if (o?.type !== 'consigne') return { kind: 'error', message: CONSIGNE_NETWORK_ERROR };
    return {
      kind: 'ok',
      consigne: { id: o.id, projectId: o.projectId, sessionId: o.sessionId, text: o.text, status: o.status, createdAt: o.createdAt, expiresAt: o.expiresAt },
    };
  }
  if (response.status === 400 || response.status === 404 || response.status === 409 || response.status === 413 || response.status === 422) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    return { kind: 'refused', message: body?.message ?? 'Consigne refusée.', ...(body?.error ? { code: body.error } : {}) };
  }
  return { kind: 'error', message: CONSIGNE_NETWORK_ERROR };
}

/** Consignes d'une session, de la plus récente à la plus ancienne. `null` si la lecture échoue. */
export async function getConsignes(apiUrl: string, sessionId: string, fetchFn: FetchFn = (i, init) => fetch(i, init)): Promise<ConsigneState[] | null> {
  try {
    const response = await fetchFn(`${base(apiUrl)}/api/consignes?sessionId=${encodeURIComponent(sessionId)}`, { credentials: 'include', redirect: 'manual' });
    if (!response.ok) return null;
    const body = (await response.json()) as ConsignesResponse;
    return Array.isArray(body?.consignes) ? body.consignes : null;
  } catch {
    return null;
  }
}

/**
 * Consignes de la session, relues à l'ouverture de la fiche. `add` place tout de suite la consigne
 * qui vient de partir en tête, sans attendre la relecture.
 */
export function useConsignes(apiUrl: string | undefined, sessionId: string | undefined) {
  const [consignes, setConsignes] = useState<ConsigneState[] | null>(null);

  const reload = useCallback(async () => {
    if (!apiUrl || !sessionId) return;
    const list = await getConsignes(apiUrl, sessionId);
    if (list) setConsignes(list);
  }, [apiUrl, sessionId]);

  useEffect(() => {
    setConsignes(null);
    void reload();
  }, [reload]);

  const add = useCallback((c: ConsigneState) => setConsignes((list) => [c, ...(list ?? []).filter((x) => x.id !== c.id)]), []);

  return { consignes, reload, add };
}

/** Mot d'état et détail d'une consigne, tels qu'affichés sur la fiche de la session. */
export function consigneStatusText(c: ConsigneState): { word: string; detail: string } {
  switch (c.status) {
    case 'en_attente':
      return { word: 'Envoyée', detail: `Attend le relais ou le pilote, jusqu'au ${dateTimeFr(c.expiresAt)}.` };
    case 'pris':
      return { word: 'En cours de transmission', detail: 'Le pilote est en train de la transmettre.' };
    case 'fait':
      return { word: 'Transmise', detail: `${c.result ?? 'Transmise à la session'}${c.doneAt ? `, le ${dateTimeFr(c.doneAt)}` : ''}.` };
    case 'refuse':
      return { word: 'Refusée', detail: c.reason ?? 'Refusée par le pilote.' };
    case 'expire':
      return { word: 'Expirée', detail: c.reason ?? "Le pilote ne l'a pas prise à temps." };
  }
}
