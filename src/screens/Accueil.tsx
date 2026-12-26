import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Loading, ReadState } from '../components/ReadState';
import { RepoManager } from '../components/RepoManager';
import { RepoRow } from '../components/RepoRow';
import { StatusPill } from '../components/StatusPill';
import { QueueRow, TodoList, type Line } from '../components/TodoList';
import { summary } from '../data/live';
import { useData } from '../data/source';
import type { Repo, TodoItem } from '../data/types';
import { plural } from '../lib/format';

/** Filtre des dépôts qui ne sont dans aucun projet Claude. */
const NO_SPACE = '';

/** PR ouvertes qui n'attendent rien : brouillons et contrôles en cours. */
const watched = (repos: Repo[]): Line[] =>
  repos.flatMap((r) =>
    r.pullRequests
      .filter((pr) => !pr.ready && pr.status !== 'bloque')
      .map((pr) => ({
        id: `pr-${r.id}-${pr.number}`,
        repoId: r.id,
        spaceId: r.spaceId,
        ref: `PR #${pr.number}`,
        title: pr.title,
        status: pr.status,
        statusLabel: pr.statusLabel,
        detail: pr.detail,
        url: pr.url,
        thread: pr.thread,
      })),
  );

export function Accueil() {
  const { repos, spaces, todo: items, loading, failed, decisionsMissing, reload } = useData();
  const [filter, setFilter] = useState<string | null>(null);
  if (loading) {
    return (
      <>
        <header className="head">
          <h1 className="h1">Vigie</h1>
        </header>
        <Loading />
      </>
    );
  }

  const groups = [...spaces, { id: NO_SPACE, name: 'À ranger' }]
    .map((s) => ({ ...s, count: items.filter((i) => (i.spaceId ?? NO_SPACE) === s.id).length }))
    .filter((g) => g.count > 0);
  /* Le projet filtré peut ne plus rien avoir après une relecture. */
  const current = groups.length > 1 && groups.some((g) => g.id === filter) ? filter : null;
  const shown = (i: { spaceId?: string }) => current === null || (i.spaceId ?? NO_SPACE) === current;
  const visible: TodoItem[] = items.filter(shown);
  const unreadable = repos.filter((r) => r.unreadable && !r.outage);
  const outage = repos.filter((r) => r.outage);
  const problems = unreadable.length + outage.length;
  /* « Rien ne t'attend » seulement si tout a été lu. */
  const complete = !failed && !decisionsMissing && problems === 0;
  const calm = items.length === 0 && complete;
  /* Première lecture en échec : rien à montrer, pas même des listes vides. */
  const nothingRead = failed && repos.length === 0;
  const followed = watched(repos).filter(shown);

  return (
    <>
      <header className="head">
        <h1 className="h1">Vigie</h1>
        <div className="row wrap">{failed ? <StatusPill status="bloque" label="Lecture impossible" /> : summary(repos, items).map((s) => <StatusPill key={s.label} {...s} />)}</div>
      </header>
      <ReadState />
      {!nothingRead && (
        <>
          <section aria-labelledby="attend" className="sec">
            <h2 id="attend" className="h2">
              {calm ? "Rien ne t'attend" : "Ce qui t'attend"} {items.length > 0 && <em>{items.length}</em>}
            </h2>
            {calm && (
              <p className="calm">
                <Icon name="check" />
                Les PR prêtes, les échecs et les questions s'afficheront ici.
              </p>
            )}
            {items.length === 0 && !complete && !failed && <p className="det">Rien à signaler dans ce que Vigie a pu lire.</p>}
            {groups.length > 1 && (
              <div className="chips" role="group" aria-label="Filtrer par projet">
                <button type="button" className="chip" aria-pressed={current === null} onClick={() => setFilter(null)}>
                  Tout <small>{items.length}</small>
                </button>
                {groups.map((g) => (
                  <button key={g.id} type="button" className="chip" aria-pressed={current === g.id} onClick={() => setFilter(g.id)}>
                    {g.name} <small>{g.count}</small>
                  </button>
                ))}
              </div>
            )}
            {(visible.length > 0 || problems > 0) && (
              <TodoList items={visible}>
                {current === null && outage.length > 0 && (
                  <QueueRow className="unread" icon="offline" title={`GitHub n'a pas répondu pour ${plural(outage.length, 'dépôt')}.`} detail={outage.map((r) => r.name).join(', ')}>
                    <button type="button" className="btn" onClick={() => void reload()}>
                      Réessayer
                    </button>
                  </QueueRow>
                )}
                {current === null &&
                  unreadable.map((r) => (
                    <QueueRow key={r.id} className="unread" icon="folder" title={`${r.name} : dépôt illisible`} detail="À autoriser pour l'application GitHub « Vigie ».">
                      <Link className="btn" to={`/depots/${r.id}`}>
                        Régler <span className="sr-only">l'accès à {r.name}</span>
                      </Link>
                    </QueueRow>
                  ))}
              </TodoList>
            )}
          </section>
          {followed.length > 0 && (
            <section aria-labelledby="suivies" className="sec">
              <h2 id="suivies" className="h2">
                Déjà suivies
              </h2>
              <TodoList items={followed} />
            </section>
          )}
          <section aria-labelledby="projets" className="sec">
            <h2 id="projets" className="h2">
              Les projets
            </h2>
            <ul className="projects">
              {spaces.map((s) => (
                <Project key={s.id} id={s.id} name={s.name} linked={Boolean(s.url)} repos={repos.filter((r) => r.spaceId === s.id)} />
              ))}
            </ul>
            <Link className="btn wide" to="/reglages/projets/nouveau">
              Ajouter un projet
              <Icon name="plus" />
            </Link>
          </section>
          {repos.some((r) => !r.spaceId) && <RepoManager spaceId={null} title="Pas encore rangés" />}
        </>
      )}
    </>
  );
}

function Project({ id, name, linked, repos }: { id: string; name: string; linked: boolean; repos: Repo[] }) {
  return (
    <li>
      <div className="row sp">
        <h3>
          <Link to={`/projets/${id}`}>{name}</Link>
        </h3>
        <Link className="btn ghost" to={`/reglages/projets/${id}`}>
          Régler <span className="sr-only">{name}</span>
        </Link>
      </div>
      {!linked && <p className="det">Adresse à renseigner</p>}
      {repos.length === 0 ? (
        <p className="det">Aucun dépôt</p>
      ) : (
        <ul className="list">
          {repos.map((r) => (
            <RepoRow key={r.id} repo={r} />
          ))}
        </ul>
      )}
    </li>
  );
}
