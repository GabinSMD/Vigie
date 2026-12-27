/** Page de Cloudflare Access qui ferme la session sur toutes les applications du compte. */
export const ACCESS_LOGOUT = '/cdn-cgi/access/logout';
const AUTHELIA_LOGOUT = 'https://auth.home.gabin-simond.fr/api/logout';

/**
 * Ferme Authelia, puis Access : une session Authelia encore ouverte reconnecterait aussitôt.
 * Authelia et Access refusent de renvoyer l'un vers l'autre, d'où un appel direct (sans CORS, sa
 * réponse n'est pas lisible). Hors de la maison Authelia ne répond pas : Access se ferme seul.
 */
export async function signOut(leave = (path: string) => window.location.assign(path)) {
  await fetch(AUTHELIA_LOGOUT, { method: 'POST', mode: 'no-cors', credentials: 'include', body: '{}', signal: AbortSignal.timeout(3000) }).catch(() => {});
  leave(ACCESS_LOGOUT);
}
