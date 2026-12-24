import { Link } from 'react-router-dom';
import { Head } from '../components/Head';
import { Icon } from '../components/Icon';
import { Loading, ReadState } from '../components/ReadState';
import { RepoRow } from '../components/RepoRow';
import { StatusPill } from '../components/StatusPill';
import { summary } from '../data/live';
import { useData } from '../data/source';
import { plural } from '../lib/format';

/** Une carte par projet Claude, puis les dépôts rangés nulle part. */
export function Projets() {
  const { repos, spaces, todo, loading } = useData();
  if (loading) {
    return (
      <>
        <Head title="Projets" />
        <Loading />
      </>
    );
  }
  const others = repos.filter((r) => !r.spaceId);
  return (
    <>
      <Head title="Projets" detail={`${plural(spaces.length, 'projet Claude', 'projets Claude')}, ${plural(repos.length, 'dépôt')}`} />
      <ReadState />
      <div className="body cols">
        {spaces.map((space) => {
          const own = repos.filter((r) => r.spaceId === space.id);
          const prs = own.reduce((n, r) => n + r.pullRequests.length, 0);
          const issues = own.reduce((n, r) => n + r.issueCount, 0);
          const line = [
            plural(own.length, 'dépôt'),
            prs ? plural(prs, 'PR ouverte', 'PR ouvertes') : 'aucune PR ouverte',
            ...(issues ? [plural(issues, 'issue')] : []),
          ];
          return (
            <Link key={space.id} className="card" to={`/projets/${space.id}`}>
              <div className="row sp">
                <h2 className="h2">{space.name}</h2>
                <Icon name="next" />
              </div>
              <p className="det">{own.length ? line.join(' · ') : 'Aucun dépôt'}</p>
              <div className="row wrap">
                {summary(own, todo).map((s) => (
                  <StatusPill key={s.label} {...s} />
                ))}
              </div>
            </Link>
          );
        })}
        {others.length > 0 && (
          <section aria-labelledby="hors-projet" className="sec mt">
            <h2 id="hors-projet" className="h2">
              Hors projet Claude ({others.length})
            </h2>
            <ul className="list">
              {others.map((r) => (
                <RepoRow key={r.id} repo={r} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
