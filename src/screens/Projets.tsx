import { CostGauge } from '../components/CostGauge';
import { ProjectCard } from '../components/ProjectCard';
import { useData } from '../data/source';
import { clockFr } from '../lib/format';
import { useStore } from '../data/store';

export function Projets() {
  const { state } = useStore();
  const { live, projects, spaces = [], totalCostToday, snapshotAt, loading, error } = useData();
  const { sessionCap, costCap, threshold } = state.settings;
  const groups = spaces
    .map((space) => ({ space, own: projects.filter((p) => p.spaceId === space.id) }))
    .filter((g) => g.own.length > 0);
  const others = projects.filter((p) => !groups.some((g) => g.space.id === p.spaceId));
  return (
    <>
      <header className="head">
        <div>
          <h1 className="h1">Projets</h1>
          <p className="det" style={{ marginTop: 4 }}>
            {live
              ? loading
                ? 'Chargement en cours…'
                : snapshotAt
                  ? `Données de ${clockFr(snapshotAt)}`
                  : 'Pas encore de données de sessions'
              : `${state.sessionsToday} sessions lancées aujourd'hui sur ${sessionCap} permises`}
          </p>
        </div>
      </header>
      <div className="body cols">
        {error && (
          <div className="banner blk" role="alert">
            <span>Lecture impossible : {error}</span>
          </div>
        )}
        {!live && (
          <section className="card span" aria-label="Coût du jour, tous projets">
            <CostGauge label="Coût du jour, tous projets" cost={totalCostToday()} cap={costCap} threshold={threshold} />
            <p className="det">Le premier plafond atteint met les sessions en pause.</p>
          </section>
        )}
        {groups.map(({ space, own }) => (
          <section key={space.id} aria-labelledby={`espace-${space.id}`} className="sec mt">
            <div className="row sp">
              <h2 id={`espace-${space.id}`} className="h2">
                {space.name} ({own.length})
              </h2>
              {space.url && (
                <a className="btn sm" href={space.url} target="_blank" rel="noreferrer noopener">
                  Ouvrir le projet <span className="sr-only">{space.name} (nouvel onglet)</span>
                </a>
              )}
            </div>
            {own.map((project) => (
              <ProjectCard key={project.id} project={project} heading="h3" />
            ))}
          </section>
        ))}
        {groups.length === 0
          ? others.map((project) => <ProjectCard key={project.id} project={project} />)
          : others.length > 0 && (
              <section aria-labelledby="espace-autres" className="sec mt">
                <h2 id="espace-autres" className="h2">
                  Autres dépôts ({others.length})
                </h2>
                {others.map((project) => (
                  <ProjectCard key={project.id} project={project} heading="h3" />
                ))}
              </section>
            )}
      </div>
    </>
  );
}
