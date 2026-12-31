import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { EGYPT_GOVERNORATES, type ProductContent, type ShopCategory, type ShopConfig, type ShopProduct } from '@sf/shared';
import { describe, expect, it } from 'vitest';
import { CATEGORIES, PRODUCTS } from '../../mock/data.ts';
import { SITE_ROOT, sourceFiles } from '@/test/buyer-text';
import { config, screws, y30 } from '@/test/fixtures';
import { searchWords } from '@/test/search-words';
import { categoryText, DESCRIPTION_MAX, homeText, infoText, productsText, productText, TITLE_MAX, trackText, type SearchText } from './search-text';

const LOCALES = ['en', 'ar'] as const;
type L = (typeof LOCALES)[number];
const inCategory = (c: ShopCategory) => PRODUCTS.filter((p) => p.category?.id === c.id);
const everywhere: ShopConfig['deliveryFees'] = EGYPT_GOVERNORATES.map((g) => ({ governorate: g.code, nameEn: g.en, nameAr: g.ar, feeEgp: '80.00' }));
const content = (over: Partial<ProductContent>): ProductContent => ({ full: '', fullAr: '', features: [], featuresAr: [], fit: '', fitAr: '', box: '', boxAr: '', specs: [], ...over });
const spec = (label: string, labelAr: string, value: string, valueAr = '') => ({ label, labelAr, value, valueAr });
const product = (locale: L, over: Partial<ShopProduct> = {}, c: ShopConfig = config) => productText(searchWords(locale), locale, c, { ...y30, ...over });

/** Every page of the stand-in shop. */
function everyPage(locale: L): Record<string, SearchText> {
  const t = searchWords(locale);
  return {
    home: homeText(t, locale, config, CATEGORIES),
    products: productsText(t, locale, config, CATEGORIES),
    'products page 2': productsText(t, locale, config, CATEGORIES, PRODUCTS, 2),
    ...Object.fromEntries(CATEGORIES.map((c) => [c.slug, categoryText(t, locale, config, c, inCategory(c))])),
    ...Object.fromEntries(PRODUCTS.map((p) => [p.slug, productText(t, locale, config, p)])),
    ...Object.fromEntries((['about', 'delivery-returns', 'privacy', 'terms'] as const).map((p) => [p, infoText(t, p)])),
    track: trackText(t),
  };
}

describe.each(LOCALES)('what a search engine shows for each page (%s)', (locale) => {
  const pages = Object.entries(everyPage(locale));

  it.each(pages)('%s: a title and a description that are not cut', (_page, { title, description }) => {
    expect(title.length).toBeGreaterThan(15);
    expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(title).toContain('S&F Moto');
    expect(description.length).toBeGreaterThanOrEqual(70);
    expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(description).toMatch(/[.!?؟]$/);
    expect(`${title} ${description}`).not.toMatch(/undefined|null|\{|\}|\s{2}|\n|\.\.|: \./);
  });

  it('no two pages say the same', () => {
    expect(new Set(pages.map(([, p]) => p.title)).size).toBe(pages.length);
    expect(new Set(pages.map(([, p]) => p.description)).size).toBe(pages.length);
  });

  it('says no price, no number of pieces, and no free delivery', () => {
    for (const [, p] of pages) expect(`${p.title} ${p.description}`).not.toMatch(/\d,\d{3}\.\d|EGP|ج\.م|in stock|left|متبق|متوفر|free|مجان/i);
  });
});

describe('a product', () => {
  it('is named with what it is for, and an Arabic one as riders type it', () => {
    expect(product('en').title).toBe('Y30 Headset for motorcycles | S&F Moto');
    expect(product('ar').title).toBe('سماعة Y30 للموتوسيكل | S&F Moto');
  });

  it('whose name says it already is not told twice', () => {
    expect(productText(searchWords('en'), 'en', config, screws).title).toBe('Universal motorcycle screws 177 pcs | S&F Moto');
    const ar = productText(searchWords('ar'), 'ar', config, screws);
    expect(ar.title).toBe('طقم مسامير للدراجات النارية 177 قطعة | S&F Moto');
    expect(ar.description).toContain('الموتوسيكل');
  });

  it('whose name does not say what it is gets its category', () => {
    expect(product('en', { name: 'SU8' }).title).toBe('SU8, Headsets for motorcycles | S&F Moto');
    expect(product('en', { name: 'SU8', category: null }).title).toBe('SU8 for motorcycles | S&F Moto');
  });

  it('with a long name gives up the shop, then the rest, but never a letter of the name', () => {
    const forty = 'Waterproof handlebar holder for the X-9000';
    expect(product('en', { name: forty, category: null }).title).toBe(`${forty} | S&F Moto`);
    const long = 'A'.repeat(90);
    expect(product('en', { name: long, category: null }).title).toBe(long);
  });

  it('tells what the owner wrote, on one line, whole sentences only', () => {
    expect(product('en').description).toBe('Helmet intercom, Bluetooth 5.3, 1,000 m range. Fits any helmet with the clip or the adhesive mount; big buttons you can press with gloves on.');
    const cut = product('en', { description: `Short start.\n${'word '.repeat(60)}\nLast.` }).description;
    expect(cut).toMatch(/^Short start\. Pay in cash/);
    expect(cut).not.toContain('word');
  });

  it('with one endless sentence is cut at a word, and says so', () => {
    const d = product('en', { description: 'intercom '.repeat(60) }).description;
    expect(d.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(d).toMatch(/intercom…$/);
  });

  it('with little written is completed from its facts', () => {
    const p = { description: 'Stereo sound', descriptionAr: 'صوت ستيريو', content: content({ specs: [spec('Bluetooth', 'بلوتوث', '5.3'), spec('Battery life', 'مدة التشغيل', '18 hours', '18 ساعة')] }) };
    expect(product('en', p).description).toMatch(/^Stereo sound\. Bluetooth: 5\.3, Battery life: 18 hours\. /);
    expect(product('ar', p).description).toMatch(/^صوت ستيريو\. بلوتوث: 5\.3، مدة التشغيل: 18 ساعة\. /);
  });

  it('with nothing written still says what it is', () => {
    const bare = { description: null, descriptionAr: null, content: null };
    expect(product('en', bare).description).toBe('Y30 Headset for motorcycles at S&F Moto. Pay in cash on delivery or by InstaPay. Try it at the door, with a one-month warranty.');
    expect(product('ar', bare).description).toMatch(/^سماعة Y30 للموتوسيكل لدى S&F Moto\. /);
    expect(product('en', { ...bare, description: '  \n ' }).description).toBe(product('en', bare).description);
  });

  it('with no Arabic name or text keeps English sentences out of the Arabic page', () => {
    const d = product('ar', { nameAr: null, descriptionAr: '', content: content({ specs: [spec('Range', '', '10 m'), spec('Bluetooth', 'بلوتوث', '5.3')], features: ['Works with gloves on'] }) });
    expect(d.title).toBe('Y30 Headset للموتوسيكل | S&F Moto');
    expect(d.description).toMatch(/^Y30 Headset للموتوسيكل لدى S&F Moto\. بلوتوث: 5\.3\. /);
    expect(d.description).not.toMatch(/Helmet|Range|gloves/);
  });

  it('with quotes and a script tag in its name says them as they are: the page escapes them', () => {
    expect(product('en', { name: `12" "Pro" </script> bag`, category: null }).title).toBe(`12" "Pro" </script> bag for motorcycles | S&F Moto`);
  });

  it('promises only the ways to pay that it can be paid in', () => {
    const p = { description: 'Stereo sound.' };
    expect(product('en', p, { ...config, instapay: null }).description).toContain('Pay in cash on delivery.');
    expect(product('en', p, { ...config, codEnabled: false }).description).toContain('Pay by InstaPay.');
    // Over the limit for cash.
    expect(product('en', { ...p, priceEgp: '9000.00' }).description).toContain('Pay by InstaPay.');
    expect(product('en', p, { ...config, instapay: null, codEnabled: false }).description).not.toMatch(/Pay|pay/);
  });
});

describe('a category and the lists', () => {
  const gloves: ShopCategory = { ...CATEGORIES[0]!, slug: 'gloves', name: 'Gloves', nameAr: 'القفازات' };
  it('one made tomorrow needs no words of its own', () => {
    expect(categoryText(searchWords('en'), 'en', config, gloves, [y30])).toEqual({
      title: 'Gloves for motorcycles in Egypt | S&F Moto',
      description: 'Gloves for motorcycles, with prices in Egyptian pounds: Y30 Headset. Pay in cash on delivery or by InstaPay. Delivered to your door.',
    });
    expect(categoryText(searchWords('ar'), 'ar', config, gloves, []).description).toMatch(/^القفازات للموتسيكل لدى S&F Moto\. /);
  });
  it('with a very long name keeps the name', () => {
    const name = 'Handlebar mounted waterproof phone holders and chargers for touring';
    expect(categoryText(searchWords('en'), 'en', config, { ...gloves, name }, []).title).toBe(name);
  });
  it('a later page says which', () => {
    expect(categoryText(searchWords('en'), 'en', config, gloves, [y30], 3).title).toBe('Gloves for motorcycles in Egypt, page 3 | S&F Moto');
    expect(productsText(searchWords('ar'), 'ar', config, CATEGORIES, PRODUCTS, 2).title).toBe('أسعار إكسسوارات الموتوسيكل في مصر، صفحة 2 | S&F Moto');
  });
  it('an empty category is not offered, and no categories leave a whole sentence', () => {
    const one = productsText(searchWords('en'), 'en', config, [{ ...CATEGORIES[0]!, productCount: 0 }, CATEGORIES[1]!]);
    expect(one.description).toContain('pounds: Bags. ');
    expect(homeText(searchWords('en'), 'en', config, []).description).toMatch(/^Motorcycle accessories and parts in Egypt\. /);
  });
  it('every governorate is said only when every one can be chosen', () => {
    const home = (fees: ShopConfig['deliveryFees']) => homeText(searchWords('en'), 'en', { ...config, deliveryFees: fees }, CATEGORIES).description;
    expect(home(everywhere)).toContain('Delivery to every governorate.');
    expect(home(everywhere.slice(1))).toContain('Delivered to your door.');
    expect(home([])).not.toMatch(/deliver(ed|y to)/i);
  });
});

/** موتوسيكل is for search engines only (owner 2026-12-27): the words it lives in are read by what describes a page, never by what draws one. */
it('no component draws the words written for search engines', () => {
  // The product file for Google's shopping pages is read by Google and never shown to a buyer (the owner's rule names it);
  // /llms.txt is read by assistants in the same way, and no page leads to it.
  const forMachines = ['feeds', 'llms.txt'].map((dir) => join(SITE_ROOT, 'src', 'app', dir, '/'));
  const drawn = sourceFiles(join(SITE_ROOT, 'src')).filter((file) => !forMachines.some((dir) => file.startsWith(dir))).flatMap((file) => {
    const code = readFileSync(file, 'utf8').replace(/export async function generateMetadata[\s\S]*?\n}\n/g, '');
    return /(namespace: |Translations\()'search'|\bt[a-z]*(\.\w+)?\('search\./.test(code) ? [file.slice(SITE_ROOT.length)] : [];
  });
  expect(drawn).toEqual([]);
});
