import type { Decision } from './api';

/** Option d'une `action` qui ne la clôt pas (§ 5.4 de la règle d'émission) : après elle, la question se repose. */
export const REOPENING_OPTION = 'pas-encore';

/**
 * La décision attend encore quelque chose de toi : aucune réponse connue, réponse expirée ou refusée,
 * ou action à laquelle tu as répondu « Pas encore ». Les réponses envoyées et transmises n'attendent plus.
 */
export function needsYou(decision: Pick<Decision, 'kind' | 'answer'>, now: Date = new Date()): boolean {
  const a = decision.answer;
  if (!a) return true;
  switch (a.status) {
    case 'en_attente':
      return new Date(a.expiresAt).getTime() <= now.getTime();
    case 'pris':
      return false;
    case 'fait':
      return decision.kind === 'action' && a.optionId === REOPENING_OPTION;
    case 'expire':
    case 'refuse':
      return true;
  }
}
