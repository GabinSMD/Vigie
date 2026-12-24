/** Adresses claude.ai d'un projet et de ses fils, seules acceptées comme liens dans Vigie. */
const PROJECT = 'https://claude\\.ai/code/project/chan_[A-Za-z0-9]{1,64}';
const PROJECT_URL = new RegExp(`^${PROJECT}$`);
const THREAD_URL = new RegExp(`${PROJECT}\\?thread=cmsg_[A-Za-z0-9]{1,128}(?![A-Za-z0-9_&=#?/%-])`);

/** Adresse d'un projet claude.ai, ou `undefined` si la valeur a une autre forme. */
export const projectUrl = (value: string | null | undefined): string | undefined =>
  value && PROJECT_URL.test(value) ? value : undefined;

/** Premier lien vers un fil dans la description d'une PR (ligne d'attribution posée par la session). */
export const threadUrl = (body: string | null | undefined): string | undefined => THREAD_URL.exec(body ?? '')?.[0];

/** Adresse d'un projet, débarrassée de ce que le navigateur y ajoute (fil ouvert, onglet, barre finale). */
export function cleanProjectUrl(value: string): string | undefined {
  try {
    const { origin, pathname } = new URL(value.trim());
    return projectUrl(origin + pathname.replace(/\/$/, ''));
  } catch {
    return undefined;
  }
}
