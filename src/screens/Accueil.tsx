import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Head } from '../components/Head';
import { Icon } from '../components/Icon';
import { Loading, ReadState } from '../components/ReadState';
import { TodoCard } from '../components/TodoCard';
import { useData } from '../data/source';
import type { TodoItem, TodoKind } from '../data/types';
import { clockFr, plural } from '../lib/format';

const SECTIONS: { kind: TodoKind; title: string }[] = [
  { kind: 'echec', title: 'En échec' },
  { kind: 'prete', title: 'Prêtes à fusionner' },
  { kind: 'decision', title: 'À trancher' },
];

/** Filtre des dépôts qui ne sont dans aucun projet Claude. */
const NO_SPACE = '';

export function Accueil() {
  const { repos, spaces, todo: items, readAt, loading, failed, decisionsMissing, reload } = useData();
  const [filter, setFilter] = useState<string | null>(null);
  if (loading) {
    return (
      <>
        <Head title="À faire par toi" />
        <Loading />
      </>
    );
  }

  const groups = [...spaces, { id: NO_SPACE, name: 'À ranger' }]
    .map((s) => ({ ...s, count: items.filter((i) => (i.spaceId ?? NO_SPACE) === s.id).length }))
    .filter((g) => g.count > 0);
  /* Le projet filtré peut ne plus rien avoir après une relecture. */
  const current = groups.length > 1 && groups.some((g) => g.id === filter) ? filter : null;
  const shown = (i: TodoItem) => current === null || (i.spaceId ?? NO_SPACE) === current;
  const visible = items.filter(shown);
  const unreadable = repos.filter((r) => r.unreadable && !r.outage);
  const outage = repos.filter((r) => r.outage);
  /* « Rien ne t'attend » seulement si tout a été lu. */
  const complete = !failed && !decisionsMissing && unreadable.length + outage.length === 0;

  const where = (i: TodoItem) =>
    [spaces.find((s) => s.id === i.spaceId)?.name, repos.find((r) => r.id === i.repoId)?.name ?? i.repoId].filter(Boolean).join(' · ');
  const read = readAt && `Lu à ${clockFr(readAt)}`;

  return (
    <>
      <Head
        title="À faire par toi"
        detail={items.length > 0 ? `${plural(items.length, 'élément')} dans ${plural(groups.length, 'projet')} · ${read}` : read}
      />
      <ReadState />
      {unreadable.length > 0 && (
        <div className="banner att" role="status">
          <Icon name="warning" />
          <span>
            Vigie ne peut pas lire {plural(unreadable.length, 'dépôt')}. <Link to="/reglages">Régler les accès</Link>
          </span>
        </div>
      )}
      {outage.length > 0 && (
        <div className="banner att" role="status">
          <Icon name="warning" />
          <span className="grow">GitHub n'a pas répondu pour {plural(outage.length, 'dépôt')}.</span>
          <button type="button" className="btn" onClick={() => void reload()}>
            Réessayer
          </button>
        </div>
      )}
      {items.length === 0 && complete && (
        <div className="state">
          <div className="bigico">
            <Icon name="check" />
          </div>
          <h2 className="h2">Rien ne t'attend</h2>
          <p className="det">Les PR prêtes, les échecs et les questions s'afficheront ici.</p>
        </div>
      )}
      <div className="body cols">
        {items.length === 0 && !complete && !failed && <p className="det">Rien à signaler dans ce que Vigie a pu lire.</p>}
        {groups.length > 1 && (
          <div className="chips" role="group" aria-label="Filtrer par projet">
            <button type="button" className="chip" aria-pressed={current === null} onClick={() => setFilter(null)}>
              Tout {items.length}
            </button>
            {groups.map((g) => (
              <button key={g.id} type="button" className="chip" aria-pressed={current === g.id} onClick={() => setFilter(g.id)}>
                {g.name} {g.count}
              </button>
            ))}
          </div>
        )}
        {SECTIONS.map(({ kind, title }) => {
          const own = visible.filter((i) => i.kind === kind);
          if (own.length === 0) return null;
          return (
            <section key={kind} aria-labelledby={`sec-${kind}`} className="sec mt">
              <h2 id={`sec-${kind}`} className="h2">
                {title} ({own.length})
              </h2>
              {own.map((i) => (
                /* Un seul bouton plein par écran : celui de la ligne la plus urgente. */
                <TodoCard key={i.id} item={i} where={where(i)} primary={i === visible[0]} />
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
