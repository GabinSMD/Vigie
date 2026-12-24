import { useData } from '../data/source';
import { Icon } from './Icon';

/** Ce que la dernière lecture n'a pas pu donner. Rien si tout va bien. */
export function ReadState() {
  const { failed, readAt, reload, decisionsMissing } = useData();
  if (failed) {
    return (
      <div className="banner blk" role="alert">
        <div className="row">
          <Icon name="offline" />
          <span>{readAt ? "Mise à jour impossible : ces données datent d'avant." : 'Lecture impossible.'}</span>
        </div>
        <p className="det strong-ink">Vérifie ta connexion. Si tu étais parti longtemps, recharge la page pour te reconnecter.</p>
        <button type="button" className="btn" onClick={() => void reload()}>
          <Icon name="retry" />
          Réessayer
        </button>
      </div>
    );
  }
  if (!decisionsMissing) return null;
  return (
    <div className="banner att" role="status">
      <Icon name="warning" />
      <span>Des questions en attente n'ont pas pu être lues.</span>
    </div>
  );
}

export function Loading() {
  return (
    <div className="body" role="status">
      <p className="det">Chargement en cours…</p>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card" aria-hidden="true">
          <div className="skel l" />
          <div className="skel" />
        </div>
      ))}
    </div>
  );
}
