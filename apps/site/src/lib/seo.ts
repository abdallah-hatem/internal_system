import type { Metadata } from 'next';
import { LOCALES, routing, type Locale } from '@/i18n/routing';

/** One page's address in each language, and the one for a reader of neither: the same set on the page and in the site map. */
export function languages(path: string, base = ''): Record<Locale | 'x-default', string> {
  const at = (l: Locale) => `${base}/${l}${path}`;
  return { ...(Object.fromEntries(LOCALES.map((l) => [l, at(l)])) as Record<Locale, string>), 'x-default': at(routing.defaultLocale) };
}

/** canonical + hreflang for a path that exists in both languages. */
export function alternates(locale: Locale, path: string): Metadata['alternates'] {
  return { canonical: `/${locale}${path}`, languages: languages(path) };
}
