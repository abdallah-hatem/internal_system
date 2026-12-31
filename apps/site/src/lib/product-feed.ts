import { offerOf } from './offer';
import type { ShopConfig, ShopProduct } from '@sf/shared';
import type { Locale } from '@/i18n/routing';
import { pick, siteUrl } from './localise';
import { toPiastres } from './money';
import { photoLoader } from './photo-loader';
import { productInFull, SHOP_NAME, type SearchWords } from './search-text';
import { deliveryForAll, makerOf } from './structured-data';
import { xmlText } from './xml';

/**
 * The file Google Merchant Center reads for its free product listings (§24): RSS 2.0 with Google's own fields, after its
 * product data specification. Every figure is the one the product's page shows.
 */
const MOST = { id: 50, title: 150, description: 5000, productType: 750, morePhotos: 10 } as const;
/** The largest size a photo is kept in: Google refuses a small one. */
const LARGEST = 1600;

const AVAILABILITY = { IN_STOCK: 'in_stock', LOW_STOCK: 'in_stock', OUT_OF_STOCK: 'out_of_stock' } as const;

/** At a word, by whole characters: half of an emoji is not one. */
export function cut(s: string, most: number): string {
  if (s.length <= most) return s;
  const short = s.slice(0, most - 1).replace(/[\uD800-\uDBFF]$/, '');
  return `${short.replace(/\s+\S*$/, '') || short}…`;
}

type Said = Pick<ShopConfig, 'deliveryFees' | 'freeDeliveryFromEgp'>;

function item(t: SearchWords, locale: Locale, config: Said, p: ShopProduct): string {
  const { title, description } = productInFull(t, locale, p);
  const [photo, ...more] = p.images.map((src) => photoLoader({ src, width: LARGEST }));
  const maker = makerOf(p);
  const delivery = deliveryForAll(config);
  const free = delivery?.freeFromEgp && toPiastres(p.priceEgp) >= toPiastres(delivery.freeFromEgp);
  const offer = offerOf(p);
  const tag = (name: string, value: string) => `<g:${name}>${xmlText(value)}</g:${name}>`;
  return [
    '<item>',
    tag('id', p.sku && p.sku.length <= MOST.id ? p.sku : p.id),
    tag('title', cut(title, MOST.title)),
    tag('description', cut(description, MOST.description)),
    tag('link', `${siteUrl()}/${locale}/p/${p.slug}`),
    tag('image_link', photo!),
    ...more.slice(0, MOST.morePhotos).map((src) => tag('additional_image_link', src)),
    tag('availability', AVAILABILITY[p.stockBand]),
    // On offer, Google wants the old price as the price and what is paid as the sale price.
    tag('price', `${offer?.old ?? p.priceEgp} EGP`),
    ...(offer ? [tag('sale_price', `${p.priceEgp} EGP`)] : []),
    tag('condition', 'new'),
    ...(p.category ? [tag('product_type', cut(pick(locale, p.category.name, p.category.nameAr), MOST.productType))] : []),
    // With a maker, whether it has a barcode is for the maker to say; without one, the shop says that it has none.
    maker ? tag('brand', maker) : tag('identifier_exists', 'no'),
    ...(delivery
      ? [`<g:shipping>${tag('country', 'EG')}${tag('price', `${free ? '0' : delivery.feeEgp} EGP`)}${tag('min_transit_time', String(delivery.days.min))}${tag('max_transit_time', String(delivery.days.max))}</g:shipping>`]
      : []),
    '</item>',
  ].join('\n');
}

/** The whole file, or null when there is nothing to put in it: Google takes what is missing from it off its pages. */
export function productFeed(t: SearchWords, locale: Locale, config: Said, products: ShopProduct[]): string | null {
  // Google takes no product without a picture, and refuses one that only says "no photo".
  const shown = products.filter((p) => p.images.length > 0);
  if (!shown.length) return null;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '<channel>',
    `<title>${xmlText(SHOP_NAME)}</title>`,
    `<link>${xmlText(`${siteUrl()}/${locale}`)}</link>`,
    `<description>${xmlText(t('productsLeadPlain'))}</description>`,
    ...shown.map((p) => item(t, locale, config, p)),
    '</channel>',
    '</rss>',
    '',
  ].join('\n');
}
