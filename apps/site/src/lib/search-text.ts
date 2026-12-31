import { EGYPT_GOVERNORATES, type ShopCategory, type ShopConfig, type ShopProduct } from '@sf/shared';
import type { Guide } from '@/content/guides';
import type { Locale } from '@/i18n/routing';
import { saysKind } from './category-art';
import { paymentMethods } from './checkout-rules';
import { pick, productName } from './localise';
import { toPiastres } from './money';

/**
 * The title and the description a search engine shows for each page (§24, "Being found on Google"). The words are in the
 * `search` part of the messages, the only place that may say موتوسيكل and موتسيكل, as riders type it (owner 2026-12-27).
 * They say what the page says: never a price, a number of pieces, or a promise the page does not make.
 */
export interface SearchText { title: string; description: string }

/** What fits on a results page: Google cuts a title by its width, near 60 letters, and a description near 155. */
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;
export const SHOP_NAME = 'S&F Moto';

/** The `search` part of the messages, in one language. */
export type SearchWords = (key: string, values?: Record<string, string>) => string;

type Said = Pick<ShopConfig, 'instapay' | 'codEnabled' | 'codMaxTotalEgp' | 'deliveryFees'>;

const withShop = (s: string) => `${s} | ${SHOP_NAME}`;
const COMMA: Record<Locale, string> = { en: ', ', ar: '، ' };
/** A name that already says what it is for. */
const saysVehicle = (name: string) => /motor|bike|دراج|سيكل/i.test(name);

/** The first that fits, best first. The last is a name as the owner wrote it, and that is never cut. */
const title = (...best: string[]) => best.find((s) => s.length <= TITLE_MAX) ?? best[best.length - 1]!;

/** Text typed on several lines as sentences: a line's bullet goes, and a line that ends in nothing gets its full stop. */
function sentencesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-•*]\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .flatMap((line) => line.split(/(?<=[.!?؟…])\s+/))
    .map((s) => (/[.!?؟…]$/.test(s) ? s : `${s.replace(/[:،,؛;]$/, '')}.`));
}

const atWord = (s: string) => (s.length <= DESCRIPTION_MAX ? s : `${s.slice(0, DESCRIPTION_MAX - 1).replace(/[\s،,:;.]*\s\S*$/, '')}…`);

/** Whole sentences while they fit. `text` is told from its start, so it stops at the first that does not; each of `more` stands alone. */
function describe(text: string[], more: string[]): string {
  let out = atWord(text[0] ?? '');
  const take = (s: string) => {
    if (!s || out.length + 1 + s.length > DESCRIPTION_MAX) return false;
    out = out ? `${out} ${s}` : s;
    return true;
  };
  for (const s of text.slice(1)) if (!take(s)) break;
  more.forEach(take);
  return out;
}

/** `sentence` with as many of `items` in it as fit; '' when not even one does. */
function withList(locale: Locale, items: string[], sentence: (list: string) => string, max = DESCRIPTION_MAX): string {
  let best = '';
  for (let n = 1; n <= items.length; n++) {
    const s = sentence(items.slice(0, n).join(COMMA[locale]));
    if (s.length > max) break;
    best = s;
  }
  return best;
}

export function paying(t: SearchWords, config: Said, piastres = 0): string {
  const ways = paymentMethods(config, piastres).filter((m) => m.available).map((m) => m.method);
  return ways.length === 2 ? t('payBoth') : ways[0] === 'COD' ? t('payCod') : ways[0] === 'INSTAPAY' ? t('payInstapay') : '';
}

export const delivering = (t: SearchWords, config: Said) =>
  config.deliveryFees.length === EGYPT_GOVERNORATES.length ? t('everywhere') : config.deliveryFees.length ? t('toDoor') : '';

export const categoryNames = (locale: Locale, categories: ShopCategory[]) => categories.filter((c) => c.productCount > 0).map((c) => pick(locale, c.name, c.nameAr));

export function homeText(t: SearchWords, locale: Locale, config: Said, categories: ShopCategory[]): SearchText {
  const lead = withList(locale, categoryNames(locale, categories), (list) => t('homeLead', { list })) || t('homeLeadPlain');
  return { title: withShop(t('homeTitle')), description: describe([lead], [delivering(t, config), paying(t, config), t('imported')]) };
}

const pageNo = (t: SearchWords, page: number) => (page > 1 ? t('page', { n: String(page) }) : '');

/** The first page is told by its categories, a later one by the products on it, so that no two say the same. */
export function productsText(t: SearchWords, locale: Locale, config: Said, categories: ShopCategory[], products: ShopProduct[] = [], page = 1): SearchText {
  const names = page > 1 ? products.map((p) => productName(locale, p)) : categoryNames(locale, categories);
  const lead = withList(locale, names, (list) => t('productsLead', { list })) || t('productsLeadPlain');
  return {
    title: title(withShop(t('productsTitle') + pageNo(t, page)), t('productsTitle') + pageNo(t, page)),
    description: describe([lead], [paying(t, config), delivering(t, config)]),
  };
}

/** Made from the category's name and the products on this page of it, so a new category needs no words of its own. */
export function categoryText(t: SearchWords, locale: Locale, config: Said, category: ShopCategory, products: ShopProduct[], page = 1): SearchText {
  const name = pick(locale, category.name, category.nameAr);
  const said = saysVehicle(name);
  const what = said ? name : t('nameFor', { name });
  const n = pageNo(t, page);
  const lead =
    withList(locale, products.map((p) => productName(locale, p)), (list) => t(said ? 'categoryLeadSaid' : 'categoryLead', { name, list })) ||
    (said ? t('productLead', { name }) : t('categoryLeadPlain', { name }));
  return {
    title: title(withShop(t('inEgypt', { name: what }) + n), withShop(what + n), withShop(name + n), name + n),
    description: describe([lead], [paying(t, config), delivering(t, config)]),
  };
}

/** The Arabic page says nothing in English to a search engine: a product with no Arabic text is told by its name and facts. */
const own = (locale: Locale, en: string | null | undefined, ar: string | null | undefined) => (locale === 'ar' ? ar : en)?.trim() ?? '';

/** A product's name, with its kind of thing when the name does not say it, and what it is for. */
function namesOf(t: SearchWords, locale: Locale, p: ShopProduct) {
  const name = productName(locale, p);
  const kind = p.category && !saysKind(name, p.category) ? t('nameKind', { name, category: pick(locale, p.category.name, p.category.nameAr) }) : null;
  const what = (s: string) => (saysVehicle(s) ? s : t('nameFor', { name: s }));
  return { name, kind, what };
}

const factsOf = (locale: Locale, p: ShopProduct) =>
  (p.content?.specs ?? [])
    .map((s) => [own(locale, s.label, s.labelAr), pick(locale, s.value, s.valueAr).trim()] as const)
    .filter(([label, value]) => label && value)
    .map(([label, value]) => `${label}: ${value}`);

const moreOf = (locale: Locale, p: ShopProduct) =>
  sentencesOf([own(locale, p.content?.full, p.content?.fullAr), ...(locale === 'ar' ? p.content?.featuresAr : p.content?.features) ?? []].join('\n'));

/** All that the shop says about a product, for the file Google's shopping pages read (lib/product-feed.ts): there is room for it. */
export function productInFull(t: SearchWords, locale: Locale, p: ShopProduct): SearchText {
  const { name, kind, what } = namesOf(t, locale, p);
  const heading = what(kind ?? name);
  const text = sentencesOf(own(locale, p.description, p.descriptionAr));
  const facts = factsOf(locale, p);
  const said = [...new Set([...text, ...moreOf(locale, p), ...(facts.length ? [`${facts.join(COMMA[locale])}.`] : [])])];
  return { title: heading, description: said.length ? said.join(' ') : t('productLead', { name: heading }) };
}

export function productText(t: SearchWords, locale: Locale, config: Said, p: ShopProduct): SearchText {
  const { name, kind, what } = namesOf(t, locale, p);
  const heading = title(...(kind ? [withShop(what(kind))] : []), withShop(what(name)), withShop(name), name);

  const facts = factsOf(locale, p);
  const text = sentencesOf(own(locale, p.description, p.descriptionAr));
  const more = moreOf(locale, p);
  const lead = text.length ? text : [t('productLead', { name: what(kind ?? name) })];
  const told = describe(lead, []);
  const spec = withList(locale, facts, (list) => `${list}.`, DESCRIPTION_MAX - told.length - 1);
  return {
    title: heading,
    description: describe(lead, [
      spec,
      ...(told.length + spec.length < 90 ? more.filter((s) => !text.includes(s)).slice(0, 2) : []),
      heading.includes(t('riderWord')) ? '' : t('productShop'),
      paying(t, config, toPiastres(p.priceEgp)),
      t('promise'),
    ]),
  };
}

export type InfoPage = 'about' | 'delivery-returns' | 'privacy' | 'terms';
export const infoText = (t: SearchWords, page: InfoPage | 'guides'): SearchText => ({
  title: t(`pages.${page}.title`).includes(SHOP_NAME) ? t(`pages.${page}.title`) : withShop(t(`pages.${page}.title`)),
  description: t(`pages.${page}.description`),
});

/** The guide's own words, but for the Arabic ones written for a search engine. */
export function guideText(locale: Locale, g: Guide): SearchText {
  const said = locale === 'ar' ? g.searchAr : undefined;
  const heading = said?.title ?? g.title[locale];
  return { title: title(withShop(heading), heading), description: said?.description ?? g.description[locale] };
}

export const trackText = (t: SearchWords): SearchText => ({ title: withShop(t('trackTitle')), description: t('trackDescription') });
