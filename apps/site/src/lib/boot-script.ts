import { THEME_INIT, THEME_KEEP } from './theme';

/**
 * Runs in <head> before the first paint: the theme and its button, and whether motion is allowed (.anim). Once a visit:
 * `window.__sfBoot` says it has, so BootScript can run it where the server's HTML did not.
 */
export const BOOT_SCRIPT = `(function(){if(window.__sfBoot)return;window.__sfBoot=1;${THEME_INIT}${THEME_KEEP}(function(){try{if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('anim');}catch(_){}})();})();`;
