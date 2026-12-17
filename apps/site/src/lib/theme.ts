/**
 * Dark is the identity, light is the same dashboard in day mode. The page
 * follows the system until the buyer picks one; the pick is remembered.
 * THEME_INIT runs inline in <head> so the first paint is already right.
 */
export type Theme = 'light' | 'dark';
export const THEME_STORAGE_KEY = 'sf-theme';

export function storedTheme(): Theme | null {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function resolveTheme(): Theme {
  return storedTheme() ?? systemTheme();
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
export const THEME_INIT = `(function(){try{var k='${THEME_STORAGE_KEY}',s=localStorage.getItem(k),t=(s==='light'||s==='dark')?s:(window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');var e=document.documentElement;e.dataset.theme=t;e.style.colorScheme=t;}catch(_){document.documentElement.dataset.theme='dark';}})();`;
