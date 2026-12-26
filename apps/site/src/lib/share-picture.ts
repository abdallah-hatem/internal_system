import type { ShopCategory, ShopProduct } from '@sf/shared';
import type { Locale } from '@/i18n/routing';
import { categoryArt, type CategoryKind } from './category-art';
import { productName } from './localise';
import { photoLoader } from './photo-loader';
import { photoSize } from './photo-size';

/**
 * The picture a chat or a social page draws for a link (§24): one a page and language, all drawn by
 * scripts/share-cards.mjs at one size. A product has its own photo instead, when it has one.
 */
export const SHARE_PAGES = ['home', 'products', 'guides', 'about', 'delivery-returns', 'privacy', 'terms', 'track'] as const;
export type SharePage = (typeof SHARE_PAGES)[number];
export interface SharePicture { url: string; width?: number; height?: number; alt: string }

const card = (name: SharePage | `kind-${CategoryKind}` | `guide-${string}`, locale: Locale, alt: string): SharePicture => ({ url: `/images/share/${name}-${locale}.jpg`, width: 1200, height: 630, alt });

export const pageCard = (page: SharePage, locale: Locale, alt: string) => card(page, locale, alt);
/** Its title over the picture of what it is about. A new guide needs the script run once (a test looks for its pictures). */
export const guideCard = (slug: string, locale: Locale, alt: string) => card(`guide-${slug}`, locale, alt);
/** Of its kind of thing, so a new category has one too. */
export const categoryCard = (c: Pick<ShopCategory, 'slug' | 'name' | 'nameAr'> | null, locale: Locale, alt: string) => card(`kind-${c ? categoryArt(c).kind : 'parts'}`, locale, alt);
/** Its first photo at the middle width: a chat leaves out a heavy one. */
export async function productPicture(p: ShopProduct, locale: Locale): Promise<SharePicture> {
  const [photo] = p.images;
  const alt = productName(locale, p);
  if (!photo) return categoryCard(p.category, locale, alt);
  const url = photoLoader({ src: photo, width: 800 });
  return { url, ...(await photoSize(url)), alt };
}
