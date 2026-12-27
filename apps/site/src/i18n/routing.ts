import { defineRouting } from 'next-intl/routing';

/** English first (owner 2026-12-28; Arabic until then). `/` goes to `/en` whatever the browser asks for. */
export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: 'en',
  localePrefix: 'always',
  localeDetection: false,
  // The pages name their other language themselves (lib/seo.ts). The header it would add names another address for readers
  // of neither language, and Google follows one of the two, not both.
  alternateLinks: false,
});

export function isLocale(value: string | undefined): value is Locale {
  return value === 'ar' || value === 'en';
}

/** The writing direction of a locale. The whole page mirrors from this one attribute. */
export function dirFor(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

/** The <html> attributes for a locale. */
export function htmlAttrs(locale: Locale) {
  return { lang: locale, dir: dirFor(locale) } as const;
}
