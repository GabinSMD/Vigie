export type Theme = 'auto' | 'light' | 'dark';

const KEY = 'vigie-theme';

/** Choix gardé sur cet appareil ; `auto` suit le système. */
export function savedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export function applyTheme(theme: Theme) {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: Theme) {
  applyTheme(theme);
  try {
    if (theme === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    /* Stockage refusé (navigation privée) : le choix vaut pour cette visite. */
  }
}
