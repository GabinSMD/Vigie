import { Link } from 'react-router-dom';
import { useData } from '../data/source';
import { useStore } from '../data/store';
import type { Project } from '../data/types';
import { CostGauge } from './CostGauge';
import { StatusPill } from './StatusPill';

/** Une carte par projet : nom, pastille, compteurs, jauge de coût. Toute la carte est le lien. */
export function ProjectCard({ project, heading: Heading = 'h2' }: { project: Project; heading?: 'h2' | 'h3' }) {
  const { settings } = useStore().state;
  const { live } = useData();
  const cap = settings.projectCaps[project.id] ?? project.costCap;
  return (
    <Link className="card" to={`/projets/${project.id}`}>
      <div className="row sp">
        <Heading className="h2">{project.name}</Heading>
        <StatusPill status={project.status} label={project.statusLabel} />
      </div>
      <p className="det">{project.line}</p>
      {!live && <CostGauge label="Coût du jour" cost={project.costToday} cap={cap} threshold={settings.threshold} />}
    </Link>
  );
}
