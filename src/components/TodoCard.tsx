import type { TodoItem } from '../data/types';
import { Links } from './External';
import { StatusPill } from './StatusPill';

/** Ligne de la file « À faire par toi » : d'où elle vient, ce qu'elle attend, où continuer. */
export function TodoCard({ item, where, primary }: { item: TodoItem; where: string; primary?: boolean }) {
  return (
    <article className="ar">
      <div className="row sp">
        <span className="k">
          {where} · {item.ref}
        </span>
        <StatusPill status={item.status} label={item.statusLabel} />
      </div>
      <h3 className="t">{item.title}</h3>
      {item.detail && <p className="det">{item.detail}</p>}
      <Links thread={item.thread} url={item.url} primary={primary} />
    </article>
  );
}
