import { useState } from 'react';
import { External } from '../components/External';
import { Head } from '../components/Head';
import { Loading, ReadState } from '../components/ReadState';
import { RepoManager } from '../components/RepoManager';
import { Row } from '../components/Row';
import { StatusPill } from '../components/StatusPill';
import { useData } from '../data/source';
import { savedTheme, saveTheme, type Theme } from '../data/theme';
import { plural } from '../lib/format';

const THEMES: { id: Theme; label: string }[] = [
  { id: 'auto', label: 'Automatique' },
  { id: 'light', label: 'Clair' },
  { id: 'dark', label: 'Sombre' },
];

export function Reglages() {
  const { repos, spaces, loading } = useData();
  const [theme, setTheme] = useState(savedTheme);
  const unreadable = repos.filter((r) => r.unreadable);
  const statesRead = repos.some((r) => r.issues.some((i) => i.state));
  return (
    <>
      <Head title="Réglages" detail="Projets, accès et affichage" />
      {loading ? (
        <Loading />
      ) : (
        <>
          <ReadState />
          <div className="body">
            <section aria-labelledby="reg-projets" className="sec">
              <h2 id="reg-projets" className="h2">
                Projets Claude
              </h2>
              <ul className="list">
                {spaces.map((s) => (
                  <Row
                    key={s.id}
                    title={s.name}
                    detail={plural(repos.filter((r) => r.spaceId === s.id).length, 'dépôt') + (s.url ? '' : ' · adresse à renseigner')}
                    to={`/reglages/projets/${s.id}`}
                  />
                ))}
                <Row title={<span className="add">Ajouter un projet</span>} to="/reglages/projets/nouveau" />
              </ul>
            </section>
            {repos.some((r) => !r.spaceId) && <RepoManager spaceId={null} title="Hors projet Claude" />}
            <section aria-labelledby="reg-acces" className="sec mt">
              <h2 id="reg-acces" className="h2">
                Accès GitHub
              </h2>
              <ul className="list">
                <Row
                  title="Dépôts"
                  detail={
                    unreadable.length ? `À autoriser : ${unreadable.map((r) => r.fullName).join(', ')}` : `${plural(repos.length, 'dépôt lisible', 'dépôts lisibles')}`
                  }
                  side={unreadable.length ? <StatusPill status="attention" label={plural(unreadable.length, 'illisible')} /> : <StatusPill status="ok" label="Lus" />}
                />
                <Row
                  title="État des issues"
                  detail={statesRead ? 'Lu dans les tableaux GitHub Projects' : 'Demande le droit « Projects » en lecture'}
                  side={statesRead ? <StatusPill status="ok" label="Lu" /> : <StatusPill status="attention" label="Non lu" />}
                />
              </ul>
              <External href="https://github.com/settings/installations" className="btn full">
                Régler les accès sur GitHub
              </External>
            </section>
          </div>
        </>
      )}
      <div className="body">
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
      </div>
    </>
  );
}
