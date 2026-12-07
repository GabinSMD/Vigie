import { useEffect, useId, useState } from 'react';
import { ActionSheet } from '../components/ActionSheet';
import { Icon } from '../components/Icon';
import type { ConsigneState } from '../data/api';
import { CONSIGNE_MAX, CONSIGNE_MESSAGES, consigneProblem, normaliseConsigne } from '../data/consigne';
import { postConsigne } from '../data/consigneApi';
import { useData } from '../data/source';
import { useStore } from '../data/store';

interface Props {
  sessionId: string | null;
  onClose: () => void;
  /** Données réelles : la consigne vient d'être déposée (« Envoyée »). */
  onSent?: (consigne: ConsigneState) => void;
}

const SUGGESTION = 'Pousse la branche.';

/**
 * Envoyer une consigne à une session. En démonstration : gardée dans le store. En données réelles (#94) :
 * `POST /api/ordres` (type `consigne`), le pilote la transmet telle quelle à la session, précédée d'une phrase fixe.
 */
export function ConsigneSheet({ sessionId, onClose, onSent }: Props) {
  const { dispatch } = useStore();
  const { findSession, live, apiUrl } = useData();
  const session = findSession(sessionId ?? undefined);
  const [text, setText] = useState(SUGGESTION);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const fieldId = useId();
  const warnId = useId();
  const countId = useId();
  const errorId = useId();

  useEffect(() => {
    if (sessionId) {
      // En données réelles, jamais de texte prérempli : rien ne part que tu n'aies écrit.
      setText(live ? '' : SUGGESTION);
      setError(null);
      setSending(false);
    }
  }, [sessionId, live]);

  const trimmed = text.trim();
  const length = [...normaliseConsigne(text)].length;
  const problem = live && trimmed ? consigneProblem(normaliseConsigne(text)) : null;
  const shown = error ?? (problem ? CONSIGNE_MESSAGES[problem] : null);

  const submit = async () => {
    if (!session || !trimmed) return;
    if (!live) {
      dispatch({ type: 'consigne', sessionId: session.id, text: trimmed });
      onClose();
      return;
    }
    if (problem || sending) return;
    if (!apiUrl) {
      setError("Vigie n'est pas reliée à son API : la consigne ne peut pas partir.");
      return;
    }
    setSending(true);
    setError(null);
    const result = await postConsigne(apiUrl, { projectId: session.projectId, sessionId: session.id, text: normaliseConsigne(text) });
    setSending(false);
    if (result.kind === 'ok') {
      onSent?.(result.consigne);
      dispatch({ type: 'notify', message: 'Consigne envoyée.' });
      onClose();
      return;
    }
    setError(result.kind === 'refused' ? `Consigne refusée : ${result.message}` : result.message);
  };

  return (
    <ActionSheet open={Boolean(session)} title="Envoyer une consigne" onClose={onClose}>
      {session && (
        <form
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p className="det">
            {session.role} · {session.title}
          </p>
          <label className="label" htmlFor={fieldId}>
            Consigne pour la session
          </label>
          <textarea
            id={fieldId}
            className="field"
            value={text}
            maxLength={live ? CONSIGNE_MAX : undefined}
            aria-describedby={[live ? countId : '', warnId, shown ? errorId : ''].filter(Boolean).join(' ')}
            aria-invalid={Boolean(shown) || undefined}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            data-autofocus
          />
          {live && (
            <p className="det" id={countId} aria-live="polite">
              {length} / {CONSIGNE_MAX} caractères
            </p>
          )}
          {live ? (
            <p className="secret-warn" id={warnId}>
              <Icon name="warning" />
              <span>Jamais de secret ici : ni clé, ni jeton, ni mot de passe, ni e-mail, ni téléphone. Pose-le dans un fichier sur penny et écris seulement où.</span>
            </p>
          ) : (
            <p className="det" id={warnId}>
              N'écris jamais de clé ni de mot de passe ici.
            </p>
          )}
          {live && <p className="det">Le pilote la transmet telle quelle à la session, sans l'exécuter lui-même.</p>}
          {shown && (
            <p className="det reason" id={errorId} role="alert">
              {shown}
            </p>
          )}
          <button type="submit" className="btn pri big full" disabled={!trimmed || Boolean(problem) || sending}>
            {sending ? 'Envoi…' : 'Envoyer la consigne'}
          </button>
          <button type="button" className="btn full" onClick={onClose}>
            Annuler
          </button>
        </form>
      )}
    </ActionSheet>
  );
}
