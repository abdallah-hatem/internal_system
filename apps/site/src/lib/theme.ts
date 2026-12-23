/**
 * The shop opens dark, whatever the phone or computer is set to (owner
 * 2026-12-23; white before that), until the buyer picks white; the pick is remembered.
 * THEME_INIT runs inline in <head> so the first paint is already right.
 */
export type Theme = 'light' | 'dark';
export const THEME_STORAGE_KEY = 'sf-theme';
export const DEFAULT_THEME: Theme = 'dark';

export function storedTheme(): Theme | null {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function resolveTheme(): Theme {
  return storedTheme() ?? DEFAULT_THEME;
}

export function applyTheme(theme: Theme): void {
  const el = document.documentElement;
  el.dataset.theme = theme;
  el.style.colorScheme = theme;
}

export function chooseTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  applyTheme(theme);
}

/** The same logic as resolveTheme + applyTheme, as a string for the inline <head> script. */
export const THEME_INIT = `(function(){var t='${DEFAULT_THEME}';try{var s=localStorage.getItem('${THEME_STORAGE_KEY}');if(s==='light'||s==='dark')t=s;}catch(_){}var e=document.documentElement;e.dataset.theme=t;e.style.colorScheme=t;})();`;
