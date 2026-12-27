import { signOut } from '../data/signOut';
import { useData } from '../data/source';
import { Icon } from './Icon';

/** Ce que la dernière lecture n'a pas pu donner. Rien si tout va bien. */
export function ReadState() {
  const { failed, expired, refused, readAt, reload, decisionsMissing } = useData();
  if (failed) {
    return (
      <div className="banner blk" role="alert">
        <div className="row">
          <Icon name="offline" />
          <span>{readAt ? "Mise à jour impossible : ces données datent d'avant." : 'Lecture impossible.'}</span>
        </div>
        <p className="det strong-ink">{refused ? "Cette adresse n'est pas autorisée à lire Vigie. Connecte-toi avec la tienne." : expired ? 'Ta connexion à Vigie a expiré.' : 'Vérifie ta connexion à Internet, puis réessaie.'}</p>
        <button type="button" className="btn" onClick={() => (refused ? void signOut() : expired ? window.location.reload() : void reload())}>
          <Icon name={refused ? 'leave' : 'retry'} />
          {refused ? 'Changer de compte' : expired ? 'Se reconnecter' : 'Réessayer'}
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
