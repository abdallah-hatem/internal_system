import { defineRouting } from 'next-intl/routing';

/** Arabic first: riders are mostly on a phone, mostly in Arabic. `/` always goes to `/ar`. */
export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: 'ar',
  localePrefix: 'always',
  localeDetection: false,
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
