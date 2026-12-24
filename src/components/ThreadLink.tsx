import type { PullRequest } from '../data/types';

/** Bouton vers le fil claude.ai qui a fait la PR, ou à défaut vers le projet Claude du dépôt. */
export function ThreadLink({ thread }: { thread: PullRequest['thread'] }) {
  if (!thread) return null;
  return (
    <a className="btn" href={thread.url} target="_blank" rel="noreferrer noopener">
      {thread.kind === 'fil' ? 'Ouvrir le fil' : 'Ouvrir le projet'} <span className="sr-only">(nouvel onglet)</span>
    </a>
  );
}
