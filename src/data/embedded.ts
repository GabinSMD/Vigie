/* Vigie s'ouvre aussi dans un cadre de home, sous son menu : sur l'iPad, changer d'adresse ferait revenir la
   barre de Safari. Même accord que `encadrer` et `outilPret` dans commun.js, pour Gestion et Maintenance :
   la page se présente (« la »), puis dit qu'il y a quelque chose à voir (« pret »). Si elle se tait, la connexion
   est finie et home ouvre Vigie en pleine page. */
export const HOME = 'https://home.gabin-simond.fr';

export const embedded = () => window.parent !== window;

const tell = (word: string) => {
  if (embedded()) window.parent.postMessage(`outil:${word}`, HOME);
};

/** À appeler avant d'afficher : le menu et le fond de home suffisent. */
export function announce() {
  if (!embedded()) return;
  document.documentElement.dataset.embedded = '';
  tell('la');
  for (const name of ['pointerdown', 'keydown']) window.addEventListener(name, () => tell('actif'), true);
}

/** La page est affichée. En pleine page alors que home voulait l'encadrer : on y retourne, une fois. */
export function shown(leave = (url: string) => window.location.replace(url)) {
  if (embedded()) return tell('pret');
  if (!/(?:^|; )maison_cadre=vigie(?:;|$)/.test(document.cookie)) return;
  document.cookie = 'maison_cadre=; domain=gabin-simond.fr; path=/; secure; samesite=lax; max-age=0';
  leave(`${HOME}/#vigie`);
}
