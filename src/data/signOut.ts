import { embedded } from './embedded';

/** Page de Cloudflare Access qui ferme la session sur toutes les applications du compte. */
export const ACCESS_LOGOUT = '/cdn-cgi/access/logout';
const AUTHELIA_LOGOUT = 'https://auth.home.gabin-simond.fr/api/logout';
/** Seule adresse où l'on entre par Authelia : l'adresse de secours demande un code par e-mail. */
const SSO_HOST = 'vigie.gabin-simond.fr';
/** Hors de la maison, Authelia ne répond pas : on ne l'attend pas plus longtemps. */
export const WAIT_MS = 3000;

/** Dans un cadre de home, toute la page part : Access refuse de s'y afficher. */
const go = (path: string) => {
  if (embedded()) window.top!.location.href = new URL(path, window.location.origin).href;
  else window.location.assign(path);
};

/**
 * Ferme Authelia, puis Access : une session Authelia encore ouverte reconnecterait aussitôt.
 * Authelia et Access refusent de renvoyer l'un vers l'autre, d'où un appel direct (sans CORS, sa
 * réponse n'est pas lisible). Si Authelia ne répond pas, Access se ferme seul.
 */
export async function signOut(leave = go, host = window.location.hostname) {
  if (host === SSO_HOST) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), WAIT_MS);
    await fetch(AUTHELIA_LOGOUT, { method: 'POST', mode: 'no-cors', credentials: 'include', body: '{}', signal: abort.signal }).catch(() => {});
    clearTimeout(timer);
  }
  leave(ACCESS_LOGOUT);
}
