import { Link, useParams } from 'react-router-dom';
import { External, Links } from '../components/External';
import { Head } from '../components/Head';
import { Loading, ReadState } from '../components/ReadState';
import { Row } from '../components/Row';
import { StatusPill } from '../components/StatusPill';
import { groupIssues, type IssueGroup } from '../data/issueStates';
import { repoLine } from '../data/live';
import { useData } from '../data/source';
import type { PullRequest, Repo } from '../data/types';
import { NotFound } from './NotFound';

/** Un dépôt : ses PR ouvertes et ses issues par état. */
export function Depot() {
  const { repoId, number, tab = number && 'pr' } = useParams();
  const { repos, spaces, loading, reload } = useData();
  if (loading) return <Loading />;
  const repo = repos.find((r) => r.id === repoId);
  if (!repo) return <NotFound />;
  const space = spaces.find((s) => s.id === repo.spaceId);
  const tabs = [
    { id: 'pr', label: `PR (${repo.pullRequests.length})` },
    { id: 'issues', label: `Issues (${repo.issueCount})` },
  ];
  /* Sans PR ouverte, l'onglet utile est celui des issues. */
  const fallback = repo.pullRequests.length === 0 && repo.issueCount > 0 ? 'issues' : 'pr';
  const current = tabs.some((t) => t.id === tab) ? tab : fallback;
  return (
    <>
      <Head
        title={repo.name}
        detail={repoLine(repo)}
        back={space ? { to: `/projets/${space.id}`, label: space.name } : { to: '/projets', label: 'Projets' }}
      >
        <External href={repo.url}>GitHub</External>
      </Head>
      <ReadState />
      {repo.unreadable ? (
        <div className="body">
          <section className="card">
            <h2 className="h2">Vigie ne peut pas lire ce dépôt</h2>
            {repo.outage ? (
              <>
                <p className="det">GitHub n'a pas répondu. Réessaie dans un instant.</p>
                <button type="button" className="btn" onClick={() => void reload()}>
                  Réessayer
                </button>
              </>
            ) : (
              <>
                <p className="det">Autorise-le pour l'application GitHub « Vigie », puis reviens ici.</p>
                <Link className="btn" to="/reglages">
                  Régler les accès
                </Link>
              </>
            )}
          </section>
        </div>
      ) : (
        <>
          <nav aria-label={`Sections de ${repo.name}`} className="tabs">
            <div className="seg">
              {tabs.map((t) => (
                <Link key={t.id} to={`/depots/${repo.id}/${t.id}`} aria-current={t.id === current ? 'page' : undefined}>
                  {t.label}
                </Link>
              ))}
            </div>
          </nav>
          <div className="body cols">{current === 'pr' ? <PrTab pullRequests={repo.pullRequests} wanted={number} /> : <IssuesTab repo={repo} />}</div>
        </>
      )}
    </>
  );
}

/** `wanted` : PR ouverte depuis une notification, montrée en premier, ou signalée si elle est déjà fermée. */
function PrTab({ pullRequests, wanted }: { pullRequests: PullRequest[]; wanted?: string }) {
  const first = pullRequests.find((pr) => String(pr.number) === wanted);
  const list = first ? [first, ...pullRequests.filter((pr) => pr !== first)] : pullRequests;
  return (
    <>
      {wanted && !first && <p className="det">La PR #{wanted} n'est plus ouverte.</p>}
      {list.length === 0 && !wanted && <p className="det">Aucune PR ouverte.</p>}
      {list.map((pr) => (
        <PrCard key={pr.number} pr={pr} />
      ))}
    </>
  );
}

function PrCard({ pr }: { pr: PullRequest }) {
  return (
    <article className="ar">
      <div className="row sp">
        <span className="k">PR #{pr.number}</span>
        <StatusPill status={pr.status} label={pr.statusLabel} />
      </div>
      <h2 className="t">{pr.title}</h2>
      <p className="det">{pr.detail}</p>
      <Links thread={pr.thread} url={pr.url} />
    </article>
  );
}

function IssuesTab({ repo }: { repo: Repo }) {
  if (repo.issues.length === 0) return <p className="det">Aucune issue ouverte.</p>;
  const list = ({ issues }: IssueGroup) => (
    <ul className="list">
      {issues.map((i) => (
        <Row key={i.number} lead={<span className="pill p-neu code">#{i.number}</span>} title={i.title} href={i.url} />
      ))}
    </ul>
  );
  return (
    <>
      {groupIssues(repo.issues).map((g) =>
        g.folded ? (
          <details key={g.title} className="fold">
            <summary>
              {g.title} ({g.issues.length})
            </summary>
            {list(g)}
          </details>
        ) : (
          <section key={g.title} aria-label={g.title} className="sec mt">
            <h2 className="h2">
              {g.title} ({g.issues.length})
            </h2>
            {list(g)}
          </section>
        ),
      )}
      {repo.issueCount > repo.issues.length && (
        <p className="det">
          Seules les {repo.issues.length} issues les plus récentes sont affichées, sur {repo.issueCount}.
        </p>
      )}
    </>
  );
}
