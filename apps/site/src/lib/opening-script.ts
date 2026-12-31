import type { Locale } from '@/i18n/routing';

export const OPENING_UNITS = ['days', 'hours', 'minutes', 'seconds'] as const;
export type OpeningUnit = (typeof OPENING_UNITS)[number];

/** What is left, by unit, and what the band shows of it: the last day has no days, and at zero there is no clock. */
export function openingLeft(leftSeconds: number) {
  const left = Math.max(0, leftSeconds);
  const parts = [Math.floor(left / 86_400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return { parts, phase: left === 0 ? 'over' : parts[0] === 0 ? 'last-day' : 'days' } as const;
}

/**
 * The figures of the countdown, in place before the page is first painted. The page is made once and kept for everyone, so it
 * holds no figures of its own; drawn as "--" they changed, and a box went, each time the shop was opened (owner 2026-12-31:
 * "there is a split second flash layout shift thats not acceptable").
 *
 * It stands inside the band and counts until React has taken the band over (`data-live`). The sums are openingLeft's:
 * opening-band.test.tsx holds the two together.
 */
export function openingScript({ opensAt, locale, words, soon }: { opensAt: string; locale: Locale; words: Record<OpeningUnit, (count: number) => string>; soon: string }) {
  // Every word a figure up to 99 can take, by the language's own kinds of number.
  const rules = new Intl.PluralRules(locale);
  const forms = OPENING_UNITS.map((unit) => Object.fromEntries(Array.from({ length: 100 }, (_, n) => [rules.select(n), words[unit](n)])));
  const given = JSON.stringify({ at: Math.ceil(Date.parse(opensAt) / 1000), locale, forms, soon }).replaceAll('<', '\\u003c');
  return `(function(g){try{var s=document.currentScript,b=s&&s.parentElement;if(!b)return;var r=new Intl.PluralRules(g.locale),timer;function draw(){if(b.hasAttribute('data-live')||!b.isConnected&&timer){clearInterval(timer);return;}var l=Math.max(0,g.at-Math.floor(Date.now()/1000)),p=[Math.floor(l/86400),Math.floor(l/3600)%24,Math.floor(l/60)%60,l%60];b.setAttribute('data-phase',l===0?'over':p[0]===0?'last-day':'days');if(l===0){b.querySelector('.opening-title').textContent=g.soon;return;}b.querySelectorAll('.opening-clock > span').forEach(function(e,i){e.querySelector('b').textContent=(p[i]<10?'0':'')+p[i];e.querySelector('i').textContent=g.forms[i][r.select(p[i])];});}draw();timer=setInterval(draw,1000);}catch(_){}})(${given});`;
}
