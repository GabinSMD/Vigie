import { repoLine, summary } from '../data/live';
import { useData } from '../data/source';
import type { Repo } from '../data/types';
import { Row } from './Row';
import { StatusPill } from './StatusPill';

/** Dépôt dans une liste : ses compteurs, et la pastille la plus urgente s'il y a quelque chose à voir. */
export function RepoRow({ repo }: { repo: Repo }) {
  const { todo } = useData();
  const [top] = summary([repo], todo);
  return (
    <Row
      title={repo.name}
      detail={repoLine(repo)}
      side={top && top.status !== 'neutre' && <StatusPill status={top.status} label={top.label} />}
      to={`/depots/${repo.id}`}
    />
  );
}
