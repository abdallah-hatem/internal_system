/** What every drawn picture of the shop shares (confirm-card.mjs, share-cards.mjs): the night road, the logo, the fonts, the size. */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const site = (path) => new URL(`../${path}`, import.meta.url);
export const font = (file) => `url(data:font/woff2;base64,${readFileSync(site(`src/fonts/${file}.woff2`)).toString('base64')})`;

export const picture = (path) => `data:image/webp;base64,${readFileSync(site(`public/images/${path}`)).toString('base64')}`;
export const messages = (locale) => JSON.parse(readFileSync(site(`messages/${locale}.json`), 'utf8'));
export const LANGUAGES = { en: { dir: 'ltr', family: 'Barlow' }, ar: { dir: 'rtl', family: 'Cairo' } };
export const LOGO = '<div class="logo"><svg viewBox="2 8 28 16"><path fill="#f62e39" d="M8 8h5L7 24H2zm8 0h5l-6 16h-5zm8 0h5l-6 16h-5z"/></svg>S&amp;F</div>';

/** One card, 1200 by 630. `body` is what stands on the road; kept in the middle, because a small preview cuts the sides. */
export const card = ({ family, dir }, css, body) => `<!doctype html><html><style>
@font-face{font-family:Barlow;src:${font('barlow-condensed-latin-800-italic')}}
@font-face{font-family:Cairo;font-weight:200 1000;src:${font('cairo-arabic-wght-normal')}}
@font-face{font-family:Mark;src:${font('archivo-wordmark')};font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;position:relative;color:#fff;font-family:${family};background:linear-gradient(#10131a,#1e2127 62%)}
.road{position:absolute;left:-900px;right:-900px;bottom:0;height:620px;transform:perspective(300px) rotateX(64deg);transform-origin:50% 100%;
 background:repeating-linear-gradient(90deg,#ffffff24 0 2px,transparent 2px 100px),repeating-linear-gradient(0deg,#ffffff24 0 3px,transparent 3px 90px);
 -webkit-mask:linear-gradient(transparent 20%,#000)}
.glow{position:absolute;left:50%;bottom:-120px;width:900px;height:360px;transform:translateX(-50%);background:radial-gradient(closest-side,#f62e3966,transparent)}
main{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:32px;text-align:center}
.logo{display:grid;justify-items:center;gap:12px;direction:ltr;font:800 104px/.8 Mark;letter-spacing:-.05em}
.logo svg{height:38px;margin-left:34px}
h1{line-height:1.12;font-weight:800;max-width:900px}
${css}
</style><div class="glow"></div><div class="road"></div><main dir="${dir}">
${body}
</main></html>`;

/** Draws each [file under public/images, html] as a JPEG. */
export async function draw(cards, quality = 86) {
  const browser = await chromium.launch();
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [file, html] of cards) {
    await tab.setContent(html);
    await tab.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.decode()));
    });
    await tab.screenshot({ path: site(`public/images/${file}`).pathname, type: 'jpeg', quality });
  }
  await browser.close();
}
