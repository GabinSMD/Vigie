export type Theme = 'dark' | 'light';

const KEY = 'vigie-theme';

/** Choix gardé sur cet appareil. Sombre par défaut : le thème commun de la maison. */
export function savedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: Theme) {
  if (theme === 'light') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
}

export function saveTheme(theme: Theme) {
  applyTheme(theme);
  try {
    if (theme === 'light') localStorage.setItem(KEY, theme);
    else localStorage.removeItem(KEY);
  } catch {
    /* Stockage refusé (navigation privée) : le choix vaut pour cette visite. */
  }
}
