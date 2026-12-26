import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { RangementRequest } from '../data/api';
import { repoLine } from '../data/live';
import { useData } from '../data/source';
import type { Repo } from '../data/types';
import { ActionSheet } from './ActionSheet';
import { Icon } from './Icon';
import { Row } from './Row';

/** Dépôts d'un projet Claude (ou d'aucun, `spaceId: null`) : déplacer, retirer, ajouter. */
export function RepoManager({ spaceId, title }: { spaceId: string | null; title: string }) {
  const { repos } = useData();
  const [sheet, setSheet] = useState<Repo | 'ajout' | null>(null);
  const own = repos.filter((r) => (r.spaceId ?? null) === spaceId);
  const titleId = useId();
  const close = () => setSheet(null);
  return (
    <section aria-labelledby={titleId} className="sec">
      <h2 id={titleId} className="h2">
        {title} ({own.length})
      </h2>
      <ul className="list">
        {own.map((r) => (
          <Row
            key={r.id}
            title={<Link to={`/depots/${r.id}`}>{r.name}</Link>}
            detail={`${r.fullName} · ${repoLine(r)}`}
            side={
              <button type="button" className="btn ghost" onClick={() => setSheet(r)}>
                Déplacer <span className="sr-only">{r.name}</span>
              </button>
            }
          />
        ))}
        <li>
          <button type="button" className="li add" onClick={() => setSheet('ajout')}>
            Ajouter un dépôt
            <Icon name="plus" />
          </button>
        </li>
      </ul>
      <ActionSheet open={sheet !== null} title={sheet === 'ajout' ? 'Ajouter un dépôt' : `Déplacer ${sheet?.name ?? ''}`} onClose={close}>
        {sheet === 'ajout' ? <AddRepo spaceId={spaceId} onDone={close} /> : sheet && <MoveRepo repo={sheet} onDone={close} />}
      </ActionSheet>
    </section>
  );
}

/** Envoi d'une modification depuis une feuille : bloque les doubles appuis et garde l'erreur affichée. */
function useSave(onDone: () => void) {
  const { save } = useData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (request: RangementRequest) => {
    setBusy(true);
    setError(null);
    const result = await save(request);
    setBusy(false);
    if (result.ok) onDone();
    else setError(result.message);
  };
  return { busy, error, send };
}

function MoveRepo({ repo, onDone }: { repo: Repo; onDone: () => void }) {
  const { spaces } = useData();
  const { busy, error, send } = useSave(onDone);
  const targets = [...spaces.map((s) => ({ id: s.id as string | null, name: s.name })), { id: null, name: 'Aucun projet' }];
  return (
    <>
      {error && <p className="form-error" role="alert">{error}</p>}
      {targets
        .filter((t) => t.id !== (repo.spaceId ?? null))
        .map((t) => (
          <button key={t.id} type="button" className="btn wide" disabled={busy} onClick={() => void send({ action: 'deplacer-depot', id: repo.id, spaceId: t.id })}>
            {t.name}
          </button>
        ))}
      {repo.removable && (
        <button type="button" className="btn ghost wide" disabled={busy} onClick={() => void send({ action: 'retirer-depot', id: repo.id })}>
          Ne plus suivre ce dépôt
        </button>
      )}
      <button type="button" className="btn ghost wide" onClick={onDone}>
        Annuler
      </button>
    </>
  );
}

function AddRepo({ spaceId, onDone }: { spaceId: string | null; onDone: () => void }) {
  const { busy, error, send } = useSave(onDone);
  const [repo, setRepo] = useState('');
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send({ action: 'ajouter-depot', repo, spaceId });
  };
  return (
    <form className="sec" onSubmit={submit}>
      <label className="label" htmlFor={id}>
        Dépôt GitHub
      </label>
      <input id={id} className="field line" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="compte/depot" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
      <p className="det">S'il est privé, autorise-le aussi pour l'application GitHub « Vigie ».</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="btn pri wide" disabled={busy}>
        {busy ? 'Ajout…' : 'Ajouter'}
      </button>
      <button type="button" className="btn ghost wide" onClick={onDone}>
        Annuler
      </button>
    </form>
  );
}
