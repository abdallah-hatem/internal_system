import { THEME_INIT, THEME_KEEP } from './theme';

/** Runs in <head> before the first paint: the theme and its button, and whether motion is allowed (.anim). */
export const BOOT_SCRIPT = `${THEME_INIT}${THEME_KEEP}(function(){try{if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('anim');}catch(_){}})();`;
