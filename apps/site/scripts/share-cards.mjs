/**
 * Draws the picture a chat or a social page shows when a link to the shop is shared (§24, "Being found on Google"), one a
 * page and language, into public/images/share. A category has the picture of its kind (lib/category-art.ts), so a new one
 * needs nothing drawn; so does a product with no photo. A guide has its title over the picture of what it is about. Pictures say what the page is, in the words of the page: nothing
 * that can change, such as a price. Run it again after changing the words: node scripts/share-cards.mjs
 */
import { mkdirSync } from 'node:fs';
import { GUIDES } from '../src/content/guides.ts';
import { categoryArt } from '../src/lib/category-art.ts';
import { card, draw, font, LANGUAGES, LOGO, messages, picture } from './card.mjs';

/** The kinds of lib/category-art.ts, by the name of their file. */
const KINDS = {
  headset: ['Motorcycle headsets', 'سماعات الدراجات النارية'],
  bag: ['Motorcycle bags', 'حقائب الدراجات النارية'],
  screws: ['Screws & tools', 'مسامير وأدوات'],
  'phone-holder': ['Phone holders', 'حوامل الهواتف'],
  'brake-pads': ['Brake pads', 'تيل الفرامل'],
  brakes: ['Brakes', 'الفرامل'],
  'oil-filters': ['Oil & filters', 'الزيوت والفلاتر'],
  exhaust: ['Exhaust & engine', 'العادم والمحرك'],
  'helmet-road': ['Helmets', 'الخوذ'],
  'helmet-cross': ['Helmets', 'الخوذ'],
  electronics: ['Electronics', 'الإلكترونيات'],
  parts: ['Motorcycle accessories', 'إكسسوارات الدراجات النارية'],
};

const css = (locale) => `h1{font-size:${locale === 'ar' ? 74 : 92}px;padding-inline:20px}
h1.big{font-size:${locale === 'ar' ? 96 : 122}px}
p{font-size:${locale === 'ar' ? 40 : 46}px;line-height:1.3;color:#c9cdd6;font-weight:600}
.with{gap:18px}.with .logo{font-size:64px;gap:8px}.with .logo svg{height:23px;margin-left:21px}
.art{height:330px;display:flex;align-items:center;justify-content:center;gap:30px}
.art img{max-height:330px;max-width:520px;filter:drop-shadow(0 26px 34px #000a)}
/* Leaves room for a title on two lines. */
.art.low{height:250px}.art.low img{max-height:250px}
.art.many img{max-height:240px;max-width:270px}
.glow{bottom:120px;height:420px}
/* A guide's title is a sentence, and an Arabic one has names in Latin letters. */
h1.long{font-size:${locale === 'ar' ? 58 : 72}px;max-width:860px;text-wrap:balance}
@font-face{font-family:Cairo;font-weight:200 1000;src:${font('cairo-latin-wght-normal')};unicode-range:U+0000-00FF}`;

const drawn = (locale, title, files, low = title.length > 24 ? ' low' : '') =>
  card(LANGUAGES[locale], `${css(locale)}main{gap:18px}`, `<div class="with">${LOGO}</div><div class="art${files.length > 1 ? ' many' : low}">${files.map((f) => `<img src="${picture(f)}">`).join('')}</div><h1${title.length > 36 ? ' class="long"' : ''}>${title}</h1>`);
const written = (locale, title, line = '') => card(LANGUAGES[locale], css(locale), `${LOGO}<h1 class="big">${title}</h1>${line && `<p>${line}</p>`}`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

mkdirSync(new URL('../public/images/share', import.meta.url), { recursive: true });
await draw(
  Object.keys(LANGUAGES).flatMap((locale) => {
    const m = messages(locale);
    const at = (i) => (locale === 'ar' ? i[1] : i[0]);
    const cards = {
      home: drawn(locale, at(['Motorcycle accessories in Egypt', 'إكسسوارات الدراجات النارية في مصر']), ['headset-cutout.webp']),
      products: drawn(locale, esc(m.products.title), ['categories/bag.webp', 'headset-cutout.webp', 'categories/phone-holder.webp']),
      ...Object.fromEntries(['about', 'delivery-returns', 'privacy', 'terms'].map((p) => [p, written(locale, esc(m.pages[p]))])),
      guides: drawn(locale, esc(m.guides.title), ['headset-cutout.webp', 'categories/bag.webp']),
      ...Object.fromEntries(GUIDES.map((g) => [`guide-${g.slug}`, drawn(locale, esc(g.title[locale]), [`categories/${categoryArt({ slug: g.category ?? '', name: '', nameAr: '' }).kind}.webp`])])),
      track: written(locale, esc(m.track.title)),
      ...Object.fromEntries(Object.entries(KINDS).map(([kind, title]) => [`kind-${kind}`, drawn(locale, esc(at(title)), [`categories/${kind}.webp`])])),
    };
    return Object.entries(cards).map(([name, html]) => [`share/${name}-${locale}.jpg`, html]);
  }),
  82,
);
