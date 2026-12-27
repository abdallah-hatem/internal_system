import { offerOf } from './offer';
import { EGYPT_GOVERNORATES, shopDeliveryDays, type ShopCategory, type ShopConfig, type ShopProduct } from '@sf/shared';
import type { Guide } from '@/content/guides';
import type { Locale } from '@/i18n/routing';
import { internationalNumber, pick, productName, siteUrl } from './localise';
import { fromPiastres, toPiastres } from './money';
import { productSpecs } from './product-specs';
import { SHOP_NAME } from './search-text';

/**
 * What the pages say about themselves in schema.org's words (§24, "Being found on Google"), after Google's own pages on
 * merchant listings, organisations, site names, breadcrumbs and shipping policies. Only what the page itself says: no
 * reviews, no return policy (it waits for a lawyer), no maker the product does not name.
 */
export type Thing = { '@type': string } & Record<string, unknown>;

const SCHEMA = 'https://schema.org';
const shopId = () => `${siteUrl()}/#shop`;
const deliveryId = () => `${siteUrl()}/#delivery`;
const absolute = (locale: Locale, path: string) => `${siteUrl()}/${locale}${path}`;

const theShop = (): Thing => ({ '@type': 'OnlineStore', '@id': shopId(), name: SHOP_NAME, url: `${siteUrl()}/` });

type Reach = Pick<ShopConfig, 'brandNameEn' | 'brandNameAr' | 'phoneNumber' | 'contactEmail' | 'social'>;

/** The shop, and the site it is on: for the home page. Only the ways to reach it that the office set. */
export function shopAndSite(config: Reach): Thing[] {
  const names = [...new Set([config.brandNameEn, config.brandNameAr, 'S&F'].map((n) => n.trim()))].filter((n) => n && n !== SHOP_NAME);
  const phone = internationalNumber(config.phoneNumber);
  const email = config.contactEmail?.trim();
  const reach = { ...(phone && { telephone: `+${phone}` }), ...(email && { email }) };
  const pages = config.social?.map((s) => s.url) ?? [];
  return [
    {
      ...theShop(),
      alternateName: names,
      logo: `${siteUrl()}/images/sf-email-avatar.png`,
      ...reach,
      ...((phone || email) && { contactPoint: { '@type': 'ContactPoint', contactType: 'customer service', ...reach, areaServed: 'EG', availableLanguage: ['ar', 'en'] } }),
      ...(pages.length > 0 && { sameAs: pages }),
    },
    { '@type': 'WebSite', '@id': `${siteUrl()}/#website`, name: SHOP_NAME, alternateName: names, url: `${siteUrl()}/`, inLanguage: ['ar', 'en'], publisher: { '@id': shopId() } },
  ];
}

/** Where a page stands, from the home page down. The last is the page itself. */
export function breadcrumbs(locale: Locale, trail: { name: string; path: string }[]): Thing {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(({ name, path }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: absolute(locale, path) })),
  };
}

/** The products on one page of a list, numbered through the whole of it. */
export function productList(locale: Locale, name: string, products: ShopProduct[], from = 1): Thing[] {
  if (!products.length) return [];
  return [{
    '@type': 'ItemList',
    name,
    itemListElement: products.map((p, i) => ({ '@type': 'ListItem', position: from + i, name: productName(locale, p), url: absolute(locale, `/p/${p.slug}`) })),
  }];
}

const MAKER_LABEL = /^(brand|make|maker|manufacturer|made by|الماركة|العلامة التجارية|الشركة المصنعة|المصنع|الصانع)$/i;
const NOBODY = /^(-+|n\/?a|none|no ?-?brand|no name|generic|unbranded|oem|other|unknown|بدون.*|غير .*|لا يوجد)$/i;

/** Who made it, only when one of the product's own specifications says so. Most are other makers', never ours. */
export function makerOf(p: Pick<ShopProduct, 'content'>): string | null {
  const label = (s: string) => s.replace(/[ً-ْ]/g, '').replace(/\s*:$/, '').trim();
  const row = p.content?.specs.find((s) => MAKER_LABEL.test(label(s.label)) || MAKER_LABEL.test(label(s.labelAr)));
  const name = row?.value.trim();
  return name && name.length <= 70 && !NOBODY.test(name) ? name : null;
}

type Fees = Pick<ShopConfig, 'deliveryFees' | 'freeDeliveryFromEgp'>;

/**
 * What delivery costs at most, and how long it takes, for the whole country; null when that cannot be said truly. Google
 * reads no Egyptian governorates, and shows the lowest of several prices for one country: so it is told the highest, once,
 * and only while every governorate is delivered to. A fee of 0 is a fee nobody set, not free delivery (§24).
 */
export function deliveryForAll({ deliveryFees, freeDeliveryFromEgp }: Fees) {
  const delivered = new Set(deliveryFees.map((f) => f.governorate));
  if (!EGYPT_GOVERNORATES.every((g) => delivered.has(g.code))) return null;
  const highest = Math.max(...deliveryFees.map((f) => toPiastres(f.feeEgp)));
  if (highest <= 0) return null;
  const days = deliveryFees.map((f) => shopDeliveryDays(f.governorate));
  return {
    feeEgp: fromPiastres(highest),
    freeFromEgp: freeDeliveryFromEgp && toPiastres(freeDeliveryFromEgp) > 0 ? freeDeliveryFromEgp : null,
    days: { min: Math.min(...days.map((d) => d.min)), max: Math.max(...days.map((d) => d.max)) },
  };
}

/** The delivery policy, for the one page that describes it. Offers point to it. */
export function deliveryPolicy(config: Fees): Thing[] {
  const all = deliveryForAll(config);
  if (!all) return [];
  const condition = (rate: Record<string, string>, order?: Record<string, string>) => ({
    '@type': 'ShippingConditions',
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'EG' },
    ...(order && { orderValue: { '@type': 'MonetaryAmount', currency: 'EGP', ...order } }),
    shippingRate: { '@type': 'MonetaryAmount', currency: 'EGP', ...rate },
    transitTime: { '@type': 'ServicePeriod', duration: { '@type': 'QuantitativeValue', minValue: all.days.min, maxValue: all.days.max, unitCode: 'DAY' } },
  });
  const upTo = all.freeFromEgp && fromPiastres(toPiastres(all.freeFromEgp) - 1);
  return [{
    ...theShop(),
    hasShippingService: {
      '@type': 'ShippingService',
      '@id': deliveryId(),
      fulfillmentType: `${SCHEMA}/FulfillmentTypeDelivery`,
      shippingConditions: all.freeFromEgp
        ? [condition({ maxValue: all.feeEgp }, { minValue: '0', maxValue: upTo! }), condition({ value: '0' }, { minValue: all.freeFromEgp })]
        : [condition({ maxValue: all.feeEgp })],
    },
  }];
}

const AVAILABILITY = { IN_STOCK: 'InStock', LOW_STOCK: 'LimitedAvailability', OUT_OF_STOCK: 'OutOfStock' } as const;

export function product(locale: Locale, p: ShopProduct, config: Fees): Thing {
  const url = absolute(locale, `/p/${p.slug}`);
  const maker = makerOf(p);
  const description = pick(locale, p.description ?? '', p.descriptionAr).replace(/\s+/g, ' ').trim();
  const specs = productSpecs(p.content, locale);
  const offer = offerOf(p);
  return {
    '@type': 'Product',
    '@id': `${url}#product`,
    name: productName(locale, p),
    url,
    sku: p.sku,
    ...(description && { description }),
    ...(p.images.length > 0 && { image: p.images }),
    ...(p.category && { category: pick(locale, p.category.name, p.category.nameAr) }),
    ...(maker && { brand: { '@type': 'Brand', name: maker } }),
    ...(specs.length > 0 && { additionalProperty: specs.map(({ label, value }) => ({ '@type': 'PropertyValue', name: label, value })) }),
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'EGP',
      price: p.priceEgp,
      ...(offer && { priceSpecification: { '@type': 'UnitPriceSpecification', priceType: `${SCHEMA}/StrikethroughPrice`, price: offer.old, priceCurrency: 'EGP' } }),
      availability: `${SCHEMA}/${AVAILABILITY[p.stockBand]}`,
      itemCondition: `${SCHEMA}/NewCondition`,
      seller: theShop(),
      ...(deliveryForAll(config) && { shippingDetails: { '@type': 'OfferShippingDetails', hasShippingService: { '@id': deliveryId() } } }),
    },
  };
}

/** A guide, written by the shop. It names the day its words last changed; the day it was first shown is not kept. */
export function article(locale: Locale, g: Guide, picture: string): Thing {
  const url = absolute(locale, `/guides/${g.slug}`);
  return {
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: g.title[locale],
    description: g.description[locale],
    image: [`${siteUrl()}${picture}`],
    inLanguage: locale,
    dateModified: g.updated,
    author: theShop(),
    publisher: theShop(),
    mainEntityOfPage: url,
  };
}

/** Home › category › product, as the page's own line of links says it. */
export function productTrail(home: string, locale: Locale, p: ShopProduct) {
  return [
    { name: home, path: '' },
    ...(p.category ? [categoryStep(locale, p.category)] : []),
    { name: productName(locale, p), path: `/p/${p.slug}` },
  ];
}
export const categoryStep = (locale: Locale, c: Pick<ShopCategory, 'slug' | 'name' | 'nameAr'>) => ({ name: pick(locale, c.name, c.nameAr), path: `/c/${c.slug}` });
