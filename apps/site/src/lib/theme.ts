/**
 * The shop opens dark, whatever the phone or computer is set to (owner
 * 2026-12-23; white before that), until the buyer picks white; the pick is remembered.
 *
 * Both scripts run inline in <head> (lib/boot-script.ts), outside React:
 * THEME_INIT makes the first paint right, THEME_KEEP keeps it right.
 */
export type Theme = 'light' | 'dark';
export const THEME_STORAGE_KEY = 'sf-theme';
export const DEFAULT_THEME: Theme = 'dark';
/** Fired on window after the page's theme has changed. */
export const THEME_EVENT = 'sf:theme';

/** The theme the page is drawn in now. */
export const shownTheme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

/** The buyer's choice; `window.__sfTheme` holds it when the browser refuses storage. */
const CHOICE = `function choice(){try{var s=localStorage.getItem('${THEME_STORAGE_KEY}');if(s==='light'||s==='dark')return s;}catch(_){}return window.__sfTheme||'${DEFAULT_THEME}';}function paint(){var e=document.documentElement,t=choice();if(e.dataset.theme===t)return;e.dataset.theme=t;e.style.colorScheme=t;window.dispatchEvent(new Event('${THEME_EVENT}'));}`;

export const THEME_INIT = `(function(){${CHOICE}paint();})();`;

/**
 * Why the button is not React's (owner 2026-12-24: "stuck on dark mode even when toggling multiple times"):
 * - it is on screen seconds before React has started (2 s on a fast line, 8 s on a weak one), and a press did nothing;
 * - changing the language builds <html> again with its first attributes, dark. Whatever sets them, the choice is put
 *   back before the next paint.
 */
export const THEME_KEEP = `(function(){${CHOICE}new MutationObserver(paint).observe(document,{subtree:true,attributes:true,attributeFilter:['data-theme']});window.addEventListener('storage',paint);window.addEventListener('pageshow',paint);document.addEventListener('click',function(e){if(!e.target.closest||!e.target.closest('[data-theme-switch]'))return;var t=choice()==='light'?'dark':'light';window.__sfTheme=t;try{localStorage.setItem('${THEME_STORAGE_KEY}',t);}catch(_){}paint();});})();`;
