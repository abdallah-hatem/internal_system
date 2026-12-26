import type { Metadata } from 'next';
import { LOCALES, routing, type Locale } from '@/i18n/routing';
import { SHOP_NAME, type SearchText } from './search-text';
import type { SharePicture } from './share-picture';

/** One page's address in each language, and the one for a reader of neither: the same set on the page and in the site map. */
export function languages(path: string, base = ''): Record<Locale | 'x-default', string> {
  const at = (l: Locale) => `${base}/${l}${path}`;
  return { ...(Object.fromEntries(LOCALES.map((l) => [l, at(l)])) as Record<Locale, string>), 'x-default': at(routing.defaultLocale) };
}

/** canonical + hreflang for a path that exists in both languages. */
export function alternates(locale: Locale, path: string): Metadata['alternates'] {
  return { canonical: `/${locale}${path}`, languages: languages(path) };
}

const OG_LOCALE: Record<Locale, string> = { ar: 'ar_EG', en: 'en_US' };

/**
 * What a public page says about itself, to a search engine and to a chat that draws its link. `path` is its one address,
 * without the language ("/products?page=2"); null keeps it out of search and names no address (the buyer's own searches).
 */
export function pageMeta({ locale, path, text, picture }: { locale: Locale; path: string | null; text: SearchText; picture: SharePicture }): Metadata {
  const { title, description } = text;
  return {
    title: { absolute: title },
    description,
    ...(path === null ? { robots: { index: false, follow: true } } : { alternates: alternates(locale, path) }),
    openGraph: {
      siteName: SHOP_NAME,
      type: 'website',
      locale: OG_LOCALE[locale],
      alternateLocale: LOCALES.filter((l) => l !== locale).map((l) => OG_LOCALE[l]),
      ...(path !== null && { url: `/${locale}${path}` }),
      title,
      description,
      images: [picture],
    },
    twitter: { card: 'summary_large_image', title, description, images: [{ url: picture.url, alt: picture.alt }] },
  };
}
