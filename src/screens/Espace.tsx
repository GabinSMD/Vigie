import { Navigate, useParams } from 'react-router-dom';
import { External } from '../components/External';
import { Head } from '../components/Head';
import { Loading, ReadState } from '../components/ReadState';
import { RepoRow } from '../components/RepoRow';
import { TodoCard } from '../components/TodoCard';
import { pending } from '../data/live';
import { useData } from '../data/source';
import { plural } from '../lib/format';
import { NotFound } from './NotFound';

/** Un projet Claude : ce qui t'attend, puis ses dépôts. */
export function Espace() {
  const { spaceId } = useParams();
  const { repos, spaces, todo, loading } = useData();
  if (loading) return <Loading />;
  const space = spaces.find((s) => s.id === spaceId);
  /* Anciens liens : `/projets/<dépôt>`. */
  if (!space) return repos.some((r) => r.id === spaceId) ? <Navigate replace to={`/depots/${spaceId}`} /> : <NotFound />;
  const own = repos.filter((r) => r.spaceId === space.id);
  const items = pending(todo).filter((i) => i.spaceId === space.id);
  const name = (id: string) => own.find((r) => r.id === id)?.name ?? id;
  return (
    <>
      <Head title={space.name} detail={plural(own.length, 'dépôt')} back={{ to: '/projets', label: 'Projets' }}>
        {space.url && <External href={space.url}>Ouvrir dans Claude</External>}
      </Head>
      <ReadState />
      <div className="body cols">
        {items.length > 0 && (
          <section aria-labelledby="attend" className="sec">
            <h2 id="attend" className="h2">
              T'attend ({items.length})
            </h2>
            {items.map((i) => (
              <TodoCard key={i.id} item={i} where={name(i.repoId)} />
            ))}
          </section>
        )}
        <section aria-labelledby="depots" className="sec mt">
          <h2 id="depots" className="h2">
            Dépôts ({own.length})
          </h2>
          {own.length === 0 ? (
            <p className="det">Ajoute ses dépôts depuis Réglages.</p>
          ) : (
            <ul className="list">
              {own.map((r) => (
                <RepoRow key={r.id} repo={r} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
