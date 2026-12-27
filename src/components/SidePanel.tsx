import { useState } from 'react';
import { useData } from '../data/source';
import { signOut } from '../data/signOut';
import { savedTheme, saveTheme, type Theme } from '../data/theme';
import type { Repo } from '../data/types';
import { clockFr } from '../lib/format';
import { External } from './External';
import { Icon } from './Icon';
import { Notifications } from './Notifications';

const THEMES: { id: Theme; label: string }[] = [
  { id: 'dark', label: 'Sombre' },
  { id: 'light', label: 'Clair' },
];

/** Panneau de droite : ce que Vigie a pu lire, notifications et affichage. */
export function SidePanel() {
  const { base, loading } = useData();
  const [leaving, setLeaving] = useState(false);
  const [theme, setTheme] = useState(savedTheme);
  return (
    <aside className="side" aria-label="Lecture et réglages">
      {!loading && <Reading />}
      <Notifications />
      <section aria-labelledby="reg-affichage" className="sec">
        <h2 id="reg-affichage" className="h2">
          Affichage
        </h2>
        <div className="seg" role="group" aria-labelledby="reg-affichage">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={theme === t.id}
              onClick={() => {
                saveTheme(t.id);
                setTheme(t.id);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>
      {base !== undefined && (
        <button
          type="button"
          className="btn wide"
          disabled={leaving}
          onClick={() => {
            setLeaving(true);
            void signOut();
          }}
        >
          {leaving ? 'Déconnexion…' : 'Se déconnecter'}
          <Icon name="leave" />
        </button>
      )}
    </aside>
  );
}

/** Mot court et explication sur l'état des issues. */
function issueStates(repos: Repo[]): { word: string; tone?: 'bad'; text: string } {
  const refused = [...new Set(repos.filter((r) => r.statesRefused).map((r) => r.fullName.split('/')[0]!))];
  if (refused.length) return { word: 'Refusé', tone: 'bad', text: `Droit « Projects » à accepter sur GitHub : ${refused.join(', ')}` };
  /* Issues d'un compte personnel sans étiquette « état: … » : aucun droit ne peut les faire lire. */
  if (repos.some((r) => r.personal && r.issues.some((i) => !i.state))) {
    return { word: 'Partiel', text: "GitHub ne laisse pas Vigie lire les tableaux d'un compte personnel. Une étiquette « état: en cours » sur l'issue suffit." };
  }
  if (repos.some((r) => r.issues.some((i) => i.state))) return { word: 'Lu', text: 'Lu dans les tableaux et les étiquettes GitHub' };
  return { word: 'Aucun', text: "Aucune issue ouverte n'a d'état sur GitHub" };
}

function Reading() {
  const { repos, readAt, failed, reload } = useData();
  const [busy, setBusy] = useState(false);
  const unreadable = repos.filter((r) => r.unreadable);
  const refused = unreadable.filter((r) => !r.outage);
  const states = issueStates(repos);
  const read = !failed || repos.length > 0;
  const reread = async () => {
    setBusy(true);
    await reload();
    setBusy(false);
  };
  return (
    <section aria-labelledby="reg-lecture" className="sec">
      <h2 id="reg-lecture" className="h2">
        Lecture de GitHub
      </h2>
      <dl className="facts">
        <div>
          <dt>Dernière lecture</dt>
          <dd>{readAt ? clockFr(readAt) : 'Aucune'}</dd>
        </div>
        {read && (
          <>
            <div>
              <dt>Dépôts lus</dt>
              <dd className={unreadable.length ? 'bad' : undefined}>
                {repos.length - unreadable.length} sur {repos.length}
              </dd>
            </div>
            <div>
              <dt>État des issues</dt>
              <dd className={states.tone}>{states.word}</dd>
            </div>
          </>
        )}
      </dl>
      {refused.length > 0 && <p className="det">À autoriser : {refused.map((r) => r.fullName).join(', ')}</p>}
      {unreadable.length > refused.length && <p className="det">GitHub ne répond pas pour le moment.</p>}
      {read && <p className="det">{states.text}</p>}
      <button type="button" className="btn wide" disabled={busy} onClick={() => void reread()}>
        {busy ? 'Lecture…' : 'Relire maintenant'}
        <Icon name="retry" />
      </button>
      <External href="https://github.com/settings/installations" className="btn wide">
        Régler les accès sur GitHub
      </External>
    </section>
  );
}
