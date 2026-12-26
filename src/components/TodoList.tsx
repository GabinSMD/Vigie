import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../data/source';
import type { TodoItem, TodoKind } from '../data/types';
import { ActionSheet } from './ActionSheet';
import { Links } from './External';
import { Icon, type IconName } from './Icon';
import { StatusPill } from './StatusPill';

/** `kind` absent : PR suivie, qui n'attend rien de toi. */
export type Line = Omit<TodoItem, 'kind'> & { kind?: TodoKind };

const KIND: Record<TodoKind, { icon: IconName; word?: string }> = {
  echec: { icon: 'warning', word: 'En échec' },
  prete: { icon: 'ready', word: 'Prête' },
  decision: { icon: 'question' },
};

/** File de lignes ; « Voir » ouvre le détail et ses liens. `children` : lignes ajoutées à la fin. */
export function TodoList({ items, children }: { items: Line[]; children?: ReactNode }) {
  const { repos, spaces } = useData();
  const [open, setOpen] = useState<Line | null>(null);
  const repoName = (i: Line) => repos.find((r) => r.id === i.repoId)?.name ?? i.repoId;
  return (
    <>
      <ul className="queue">
        {items.map((i) => {
          const kind = i.kind && KIND[i.kind];
          return (
            <QueueRow
              key={i.id}
              className={i.kind ?? 'watched'}
              icon={kind?.icon ?? 'eye'}
              title={i.title}
              detail={`${[kind?.word ?? i.statusLabel, repoName(i), i.ref].join(', ')}.${i.detail ? ` ${i.detail}` : ''}`}
            >
              <button type="button" className="btn" onClick={() => setOpen(i)}>
                Voir <span className="sr-only">{i.title}</span>
              </button>
            </QueueRow>
          );
        })}
        {children}
      </ul>
      <ActionSheet open={open !== null} title={open?.title ?? ''} onClose={() => setOpen(null)}>
        {open && (
          <>
            <div className="row">
              <StatusPill status={open.status} label={open.statusLabel} />
            </div>
            {open.detail && <p className="lead">{open.detail}</p>}
            <dl className="facts">
              <div>
                <dt>Projet</dt>
                <dd>{spaces.find((s) => s.id === open.spaceId)?.name ?? 'Pas encore rangé'}</dd>
              </div>
              <div>
                <dt>Dépôt</dt>
                <dd>
                  <Link to={`/depots/${open.repoId}`}>{repoName(open)}</Link>
                </dd>
              </div>
              <div>
                <dt>Demande</dt>
                <dd>{open.ref}</dd>
              </div>
            </dl>
            <Links thread={open.thread} url={open.url} primary />
          </>
        )}
      </ActionSheet>
    </>
  );
}

/** Ligne de la file. Le bouton (ou lien) reçu en `children` répond sur toute la ligne. */
export function QueueRow({ className, icon, title, detail, children }: { className: string; icon: IconName; title: string; detail?: string; children: ReactNode }) {
  return (
    <li className={className}>
      <span className="mark">
        <Icon name={icon} />
      </span>
      <div>
        <strong>{title}</strong>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </li>
  );
}
