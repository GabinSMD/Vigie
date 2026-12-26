import { repoLine, summary } from '../data/live';
import { useData } from '../data/source';
import type { Repo } from '../data/types';
import { Row } from './Row';
import { StatusPill } from './StatusPill';

/** Dépôt dans une liste : ses compteurs, et la pastille de chaque chose à voir. */
export function RepoRow({ repo }: { repo: Repo }) {
  const { todo } = useData();
  const states = summary([repo], todo).filter((s) => s.status !== 'neutre');
  return (
    <Row
      title={repo.name}
      detail={repoLine(repo)}
      side={
        states.length > 0 && (
          <span className="tags">
            {states.map((s) => (
              <StatusPill key={s.label} {...s} />
            ))}
          </span>
        )
      }
      to={`/depots/${repo.id}`}
    />
  );
}
