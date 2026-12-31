import wordmark from '../fonts/archivo-wordmark.woff2?url';
import barlow800i from '../fonts/barlow-condensed-latin-800-italic.woff2?url';
import barlow800 from '../fonts/barlow-condensed-latin-800-normal.woff2?url';
import cairoArabic from '../fonts/cairo-arabic-wght-normal.woff2?url';
import langAr from '../fonts/cairo-lang-ar.woff2?url';
import cairoLatin from '../fonts/cairo-latin-wght-normal.woff2?url';
import chakra600 from '../fonts/chakra-petch-latin-600-normal.woff2?url';
import langEn from '../fonts/figtree-lang-en.woff2?url';
import figtree from '../fonts/figtree-latin-wght-normal.woff2?url';
import type { Locale } from '@/i18n/routing';

/**
 * The font files a page asks for before its stylesheet has named them: what its first screen draws, by language.
 * Every page has the text, the wordmark and the language switch; a page with prices or a big title adds its own.
 * Asking for one a page does not draw costs the buyer that file for nothing. The faces are in styles/fonts.css.
 */
const EVERY: Record<Locale, string[]> = {
  en: [figtree, wordmark, langAr],
  ar: [cairoArabic, cairoLatin, wordmark, langEn],
};
const PRICES = [barlow800];
/** English titles are in the slanted Barlow; Arabic ones are Cairo, already asked for. */
const TITLE: Record<Locale, string[]> = { en: [barlow800i], ar: [] };
/** `/index.html` renders the home page with that as its language, beside the layout that answers "not found". */
const titles = (locale: string) => TITLE[locale as Locale] ?? [];

export const fontsAhead = {
  every: (locale: Locale) => EVERY[locale],
  /** The last is the dial's readouts. */
  home: (locale: Locale) => [...PRICES, ...titles(locale), chakra600],
  list: () => PRICES,
  product: (locale: Locale) => [...PRICES, ...titles(locale)],
  /** A page of a title and a form. Drawn once in a stand-in and once in its own font, the title took a line less and all below it rose. */
  title: titles,
};
