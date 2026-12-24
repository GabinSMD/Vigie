import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Head } from '../components/Head';
import { Loading } from '../components/ReadState';
import { RepoManager } from '../components/RepoManager';
import { useData } from '../data/source';
import type { Space } from '../data/types';
import { NotFound } from './NotFound';

const NEW = 'nouveau';

/** Créer ou modifier un projet Claude suivi par Vigie. */
export function ReglageProjet() {
  const { spaceId } = useParams();
  const { spaces, repos, loading } = useData();
  if (loading) return <Loading />;
  const space = spaces.find((s) => s.id === spaceId);
  if (!space && spaceId !== NEW) return <NotFound />;
  return (
    <>
      <Head title={space?.name ?? 'Nouveau projet'} detail="Projet Claude" back={{ to: '/reglages', label: 'Réglages' }} />
      <div className="body">
        <ProjectForm key={space?.id ?? NEW} space={space} empty={!repos.some((r) => r.spaceId === space?.id)} />
        {space && <RepoManager spaceId={space.id} title="Dépôts" />}
      </div>
    </>
  );
}

function ProjectForm({ space, empty }: { space?: Space; empty: boolean }) {
  const { save } = useData();
  const navigate = useNavigate();
  const [name, setName] = useState(space?.name ?? '');
  const [url, setUrl] = useState(space?.url ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const nameId = useId();
  const urlId = useId();
  const helpId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const result = await save({ action: 'enregistrer-projet', ...(space ? { id: space.id } : {}), name, url });
    setBusy(false);
    if (!result.ok) setMessage({ error: true, text: result.message });
    else if (space) setMessage({ error: false, text: 'Enregistré.' });
    else navigate(`/reglages/projets/${result.id}`, { replace: true });
  };

  const remove = async () => {
    if (!space) return;
    setBusy(true);
    const result = await save({ action: 'supprimer-projet', id: space.id });
    setBusy(false);
    if (result.ok) navigate('/reglages', { replace: true });
    else setMessage({ error: true, text: result.message });
  };

  return (
    <form className="sec" onSubmit={(e) => void submit(e)}>
      <label className="label" htmlFor={nameId}>
        Nom
      </label>
      <input id={nameId} className="field line" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
      <label className="label" htmlFor={urlId}>
        Adresse du projet dans Claude
      </label>
      <input id={urlId} className="field line" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://claude.ai/code/project/…" aria-describedby={helpId} />
      <p id={helpId} className="det">
        Ouvre le projet dans Claude sur ton ordinateur et copie l'adresse de la page. Elle fait marcher le bouton « Ouvrir dans Claude ».
      </p>
      <div role="status">{message && !message.error && <p className="det strong-ink">{message.text}</p>}</div>
      {message?.error && <p className="form-error" role="alert">{message.text}</p>}
      <button type="submit" className="btn pri big full" disabled={busy}>
        {busy ? 'Enregistrement…' : 'Enregistrer'}
      </button>
      {space && empty && (
        <button type="button" className="btn ghost full" disabled={busy} onClick={() => void remove()}>
          Supprimer ce projet de Vigie
        </button>
      )}
    </form>
  );
}
