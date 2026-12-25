/**
 * Draws the picture WhatsApp shows for the link that confirms a cash order (§24, owner 2026-12-25): the whole card opens
 * the link, so it is drawn as the button to press. Nothing about any order is in it. Kept in the middle: a small preview
 * cuts the sides. Run it again after changing the words: node scripts/confirm-card.mjs
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const font = (file) => `url(data:font/woff2;base64,${readFileSync(new URL(`../src/fonts/${file}.woff2`, import.meta.url)).toString('base64')})`;
const WORDS = {
  en: { dir: 'ltr', title: 'Waiting for you to confirm', press: 'Confirm order', family: 'Barlow', size: 84 },
  ar: { dir: 'rtl', title: 'طلبك في انتظار تأكيدك', press: 'تأكيد الطلب', family: 'Cairo', size: 72 },
};
const page = (w) => `<!doctype html><html><style>
@font-face{font-family:Barlow;src:${font('barlow-condensed-latin-800-italic')}}
@font-face{font-family:Cairo;font-weight:200 1000;src:${font('cairo-arabic-wght-normal')}}
@font-face{font-family:Mark;src:${font('archivo-wordmark')};font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;position:relative;color:#fff;font-family:${w.family};background:linear-gradient(#10131a,#1e2127 62%)}
.road{position:absolute;left:-900px;right:-900px;bottom:0;height:620px;transform:perspective(300px) rotateX(64deg);transform-origin:50% 100%;
 background:repeating-linear-gradient(90deg,#ffffff24 0 2px,transparent 2px 100px),repeating-linear-gradient(0deg,#ffffff24 0 3px,transparent 3px 90px);
 -webkit-mask:linear-gradient(transparent 20%,#000)}
.glow{position:absolute;left:50%;bottom:-120px;width:900px;height:360px;transform:translateX(-50%);background:radial-gradient(closest-side,#f62e3966,transparent)}
main{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:32px;text-align:center}
.logo{display:grid;justify-items:center;gap:12px;direction:ltr;font:800 104px/.8 Mark;letter-spacing:-.05em}
.logo svg{height:38px;margin-left:34px}
h1{font-size:${w.size}px;line-height:1.12;font-weight:800;max-width:900px}
.press{display:flex;align-items:center;gap:26px;padding:${w.dir === 'rtl' ? '20px 62px 26px' : '26px 62px'};border-radius:26px;background:#e2212e;font-size:70px;line-height:1.1;font-weight:800;box-shadow:0 18px 60px #f62e3973,inset 0 2px #ffffff40}
.press svg{width:58px;flex:none}
</style><div class="glow"></div><div class="road"></div><main dir="${w.dir}">
<div class="logo"><svg viewBox="2 8 28 16"><path fill="#f62e39" d="M8 8h5L7 24H2zm8 0h5l-6 16h-5zm8 0h5l-6 16h-5z"/></svg>S&amp;F</div>
<h1>${w.title}</h1>
<div class="press"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.2 5.2L20 6.8"/></svg>${w.press}</div>
</main></html>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [locale, w] of Object.entries(WORDS)) {
  await tab.setContent(page(w));
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: new URL(`../public/images/confirm-${locale}.jpg`, import.meta.url).pathname, type: 'jpeg', quality: 86 });
}
await browser.close();
