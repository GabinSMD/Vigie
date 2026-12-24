import type { Issue } from './types';

/*
 * Les colonnes d'un tableau GitHub Projects portent un nom libre. Vigie en reconnaît trois sortes à leur nom,
 * en français ou en anglais ; les autres gardent leur place dans le tableau.
 */
const PROGRESS = /en cours|in progress|doing/i;
const DONE = /termin|fait|done|closed|fini/i;
const LATER = /plus tard|backlog|later|un jour/i;

export const inProgress = (state: string) => PROGRESS.test(state);

export interface IssueGroup {
  state?: string;
  title: string;
  issues: Issue[];
  /** Replié : à faire plus tard, ou déjà terminé. */
  folded: boolean;
}

/** Issues groupées par état : en cours d'abord, puis l'ordre du tableau, sans état, et les terminées à la fin. */
export function groupIssues(issues: Issue[]): IssueGroup[] {
  const states = [...new Set(issues.map((i) => i.state))];
  if (states.every((s) => s === undefined)) return issues.length ? [{ title: 'Ouvertes', issues, folded: false }] : [];
  const rank = (s: string | undefined) => (s === undefined ? 1 : inProgress(s) ? 0 : DONE.test(s) ? 3 : LATER.test(s) ? 2 : 1);
  return states
    .map((state) => ({
      state,
      title: state === undefined ? 'Sans état' : DONE.test(state) ? `${state}, à fermer` : state,
      issues: issues.filter((i) => i.state === state),
      folded: rank(state) > 1,
    }))
    .sort((a, b) => rank(a.state) - rank(b.state));
}
