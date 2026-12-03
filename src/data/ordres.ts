import { useCallback } from 'react';
import type { ApiError, DecisionAnswer, Ordre, OrdreRequest, OrdreResponse } from './api';
import type { DecisionItem } from './decisionState';
import { useData } from './source';
import { useStore } from './store';

/**
 * Envoi des réponses aux décisions en données réelles : `POST /api/ordres` (docs/api-ordres.md).
 * En données fictives, rien ne part : la carte garde la réponse dans le store, comme avant.
 */

/** Délai pendant lequel le oui/non en un tap peut être annulé avant le dépôt de l'ordre (D13). */
export const UNDO_DELAY = 5000;

export const NETWORK_ERROR = "Réseau indisponible : ta réponse n'est pas partie. Réessaie.";
export const SESSION_EXPIRED = 'Ta connexion a expiré : recharge la page pour te reconnecter.';

export type SendResult =
  /** L'ordre est déposé : « Envoyée ». */
  | { kind: 'ok'; answer: DecisionAnswer }
  /**
   * 409 avec la réponse qui bloque : une réponse est déjà prise (`pris`) ou transmise (`fait`). La carte l'affiche
   * (« Envoyée », non modifiable, ou « Répondu ») au lieu de « Refusée », car elle n'est pas perdue.
   */
  | { kind: 'conflict'; answer: DecisionAnswer; message: string }
  /** Le Worker refuse la réponse (404, 422, 409 sans réponse jointe) : « Refusée », avec sa raison et son code (`deja_transmise`…). */
  | { kind: 'refused'; answer: DecisionAnswer; message: string; code?: string }
  /** Rien n'est parti (réseau, connexion expirée, panne) : la réponse reste à envoyer. */
  | { kind: 'error'; message: string };

export const ordreToAnswer = (o: Ordre): DecisionAnswer => ({
  id: o.id,
  status: o.status,
  optionId: o.optionId,
  ...(o.text ? { text: o.text } : {}),
  createdAt: o.createdAt,
  expiresAt: o.expiresAt,
  ...(o.doneAt ? { doneAt: o.doneAt } : {}),
  ...(o.result ? { result: o.result } : {}),
  ...(o.reason ? { reason: o.reason } : {}),
});

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** Dépose l'ordre. Ne lève jamais : le résultat dit quoi afficher. */
export async function postOrdre(apiUrl: string, req: OrdreRequest, fetchFn: FetchFn = (i, init) => fetch(i, init)): Promise<SendResult> {
  let response: Response;
  try {
    response = await fetchFn(`${apiUrl.replace(/\/$/, '')}/api/ordres`, {
      method: 'POST',
      credentials: 'include',
      // Connexion Access expirée : Access redirige vers sa page de connexion, on le dit au lieu de suivre.
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
  } catch {
    return { kind: 'error', message: NETWORK_ERROR };
  }
  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    return { kind: 'error', message: response.status === 403 && body?.message ? body.message : SESSION_EXPIRED };
  }
  if (response.status === 201) {
    const body = (await response.json().catch(() => null)) as OrdreResponse | null;
    return body?.ordre ? { kind: 'ok', answer: ordreToAnswer(body.ordre) } : { kind: 'error', message: NETWORK_ERROR };
  }
  if (response.status === 404 || response.status === 409 || response.status === 422) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    const message = body?.message ?? 'Réponse refusée.';
    if (response.status === 409 && (body?.answer?.status === 'pris' || body?.answer?.status === 'fait')) {
      return { kind: 'conflict', message, answer: body.answer };
    }
    const now = new Date().toISOString();
    // Le texte refusé n'est pas gardé : il ressemble peut-être à un secret.
    return {
      kind: 'refused',
      message,
      ...(body?.error ? { code: body.error } : {}),
      answer: { status: 'refuse', optionId: req.optionId, createdAt: now, expiresAt: now, reason: message },
    };
  }
  return { kind: 'error', message: NETWORK_ERROR };
}

/** Message de l'envoi refusé quand la réponse envoyée avant reste valable (« Modifier »). */
export const keptMessage = (message: string) => `${message} Ta réponse envoyée avant reste valable.`;

/** 409 reçus pendant « Modifier » : le pilote a déjà pris (ou transmis) la réponse précédente. */
const SETTLED_BY_PILOT: Partial<Record<string, DecisionAnswer['status']>> = { deja_transmise: 'pris', deja_repondue: 'fait' };

const request = (item: DecisionItem, optionId: string, text?: string): OrdreRequest => ({
  type: 'repondre',
  projectId: item.decision.projectId,
  decisionId: item.decision.id,
  optionId,
  ...(text ? { text } : {}),
});

/**
 * `now` : envoi immédiat (bouton « Envoyer », « Renvoyer », « Modifier »).
 * `later` : oui/non en un tap ; la réponse s'affiche tout de suite, l'ordre ne part qu'au bout de 5 s
 * si « Annuler » n'a pas été touché. Le minuteur ne dépend pas de la carte, qui quitte la liste aussitôt.
 * `later(…, keepPrevious)` : un oui/non modifié alors que la réponse envoyée avant attend encore le pilote.
 * Si le Worker refuse le nouveau (404, 422), l'ancienne reste active côté Worker : la carte retombe dessus,
 * avec la raison en toast, au lieu de passer à « Refusée ».
 */
export function useAnswerSender() {
  const { dispatch, getState } = useStore();
  const { apiUrl } = useData();

  const settle = useCallback(
    (item: DecisionItem, result: SendResult, okMessage?: string) => {
      if (result.kind === 'ok') dispatch({ type: 'ordre', itemId: item.id, answer: result.answer, message: okMessage });
      else if (result.kind === 'conflict') dispatch({ type: 'ordre', itemId: item.id, answer: result.answer, message: result.message });
      else if (result.kind === 'refused') dispatch({ type: 'ordre', itemId: item.id, answer: result.answer, message: `Réponse refusée : ${result.message}` });
      else dispatch({ type: 'answerFailed', itemId: item.id, message: result.message });
    },
    [dispatch],
  );

  /**
   * `previous` : la réponse déjà partie que tu modifies (« Modifier »). Un refus ne la remplace pas :
   * 409 « Déjà transmise » → elle est affichée comme prise par le pilote ; 409 « Déjà répondue » → elle est
   * affichée comme transmise (« Répondu ») ; autre refus (404, 422) → erreur de formulaire, l'ancienne réponse
   * reste active côté Worker.
   */
  const now = useCallback(
    async (item: DecisionItem, optionId: string, text?: string, okMessage = 'Réponse envoyée.', previous?: DecisionAnswer): Promise<SendResult> => {
      const result: SendResult = apiUrl ? await postOrdre(apiUrl, request(item, optionId, text)) : { kind: 'error', message: NETWORK_ERROR };
      if (result.kind === 'conflict') {
        /* Le Worker dit quelle réponse bloque : c'est elle qu'on affiche, telle qu'elle est (prise ou transmise). */
        dispatch({ type: 'ordre', itemId: item.id, answer: result.answer, message: previous ? `Pas modifiée : ${result.message}` : result.message });
        return result;
      }
      if (result.kind === 'refused' && previous) {
        const status = result.code && Object.hasOwn(SETTLED_BY_PILOT, result.code) ? SETTLED_BY_PILOT[result.code] : undefined;
        if (!status) return { kind: 'error', message: result.message };
        dispatch({ type: 'ordre', itemId: item.id, answer: { ...previous, status }, message: `Pas modifiée : ${result.message}` });
        return result;
      }
      if (result.kind !== 'error') settle(item, result, okMessage);
      return result;
    },
    [apiUrl, dispatch, settle],
  );

  const later = useCallback(
    (item: DecisionItem, optionId: string, message: string, keepPrevious = false) => {
      const at = new Date().toISOString();
      dispatch({ type: 'answer', itemId: item.id, optionId, at, message, undoable: true });
      window.setTimeout(() => {
        // Annulée (ou remplacée) pendant les 5 s : rien ne part.
        if (getState().answers[item.id]?.at !== at) return;
        if (!apiUrl) return settle(item, { kind: 'error', message: NETWORK_ERROR });
        void postOrdre(apiUrl, request(item, optionId)).then((result) =>
          // La réponse locale retirée, la carte retombe sur celle envoyée avant.
          result.kind === 'refused' && keepPrevious
            ? dispatch({ type: 'answerFailed', itemId: item.id, message: keptMessage(result.message) })
            : settle(item, result),
        );
      }, UNDO_DELAY);
    },
    [apiUrl, dispatch, getState, settle],
  );

  return { now, later };
}
