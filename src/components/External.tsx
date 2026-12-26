import type { ReactNode } from 'react';
import type { Thread } from '../data/types';
import { Icon } from './Icon';

/** Lien vers GitHub ou claude.ai, toujours dans un nouvel onglet et annoncé comme tel. */
export function External({ href, className = 'btn', children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer noopener">
      {children} <span className="sr-only">(nouvel onglet)</span>
      <Icon name="out" />
    </a>
  );
}

/** Les deux suites possibles d'une ligne : en parler dans Claude, ou la voir sur GitHub. */
export function Links({ thread, url, primary }: { thread?: Thread; url?: string; primary?: boolean }) {
  if (!thread && !url) return null;
  return (
    <div className="go">
      {thread && (
        <External href={thread.url} className={primary ? 'btn pri' : 'btn'}>
          {thread.kind === 'fil' ? 'Ouvrir le fil' : 'Ouvrir le projet'}
        </External>
      )}
      {url && (
        <External href={url} className={primary && !thread ? 'btn pri' : 'btn'}>
          GitHub
        </External>
      )}
    </div>
  );
}
