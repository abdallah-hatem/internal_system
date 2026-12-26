/**
 * Draws the picture WhatsApp shows for the link that confirms a cash order (§24, owner 2026-12-25): the whole card opens
 * the link, so it is drawn as the button to press. Nothing about any order is in it. Run it again after changing the
 * words: node scripts/confirm-card.mjs
 */
import { card, draw, LANGUAGES, LOGO } from './card.mjs';

const WORDS = {
  en: { title: 'Waiting for you to confirm', press: 'Confirm order', size: 84 },
  ar: { title: 'طلبك في انتظار تأكيدك', press: 'تأكيد الطلب', size: 72 },
};
const css = (w, rtl) => `h1{font-size:${w.size}px}
.press{display:flex;align-items:center;gap:26px;padding:${rtl ? '20px 62px 26px' : '26px 62px'};border-radius:26px;background:#e2212e;font-size:70px;line-height:1.1;font-weight:800;box-shadow:0 18px 60px #f62e3973,inset 0 2px #ffffff40}
.press svg{width:58px;flex:none}`;
const body = (w) => `${LOGO}
<h1>${w.title}</h1>
<div class="press"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.2 5.2L20 6.8"/></svg>${w.press}</div>`;

await draw(Object.entries(WORDS).map(([locale, w]) => [`confirm-${locale}.jpg`, card(LANGUAGES[locale], css(w, locale === 'ar'), body(w))]));
