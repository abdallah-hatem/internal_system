import type { Metadata } from 'next';
import { LOCALES, type Locale } from '@/i18n/routing';

/** canonical + hreflang for a path that exists in both languages. */
export function alternates(locale: Locale, path: string): Metadata['alternates'] {
  return {
    canonical: `/${locale}${path}`,
    languages: { ...Object.fromEntries(LOCALES.map((l) => [l, `/${l}${path}`])), 'x-default': `/ar${path}` },
  };
}
