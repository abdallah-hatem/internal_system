import localFont from 'next/font/local';

/**
 * S&F Apex typography (SF-Apex/tokens.json):
 * - Display (EN): Barlow Condensed 600–800
 * - UI & Tabular Numbers (EN): Figtree 400–800
 * - Arabic (RTL): Cairo 400–900
 * - Brand Wordmark: Archivo 400–800
 * - Code/SKU Mono: IBM Plex Mono 400–500
 *
 * Self-hosted from src/fonts (Fontsource woff2, OFL — src/fonts/OFL.txt), not next/font/google: the build fetched
 * Google Fonts and failed whenever that fetch did (the GitHub runner, offline). Same families, weights, subsets and
 * CSS variables as the Google version, as apps/site did (apps/site/src/lib/fonts.ts).
 *
 * Cairo comes as two files, Arabic and Latin, each limited to its own characters with unicode-range as Google serves
 * it. next/font/local gives each call its own family, so they are two fonts here and `--font-ar` puts them back
 * together (app/globals.css): Latin first, then Arabic. No face here gets a metric-adjusted fallback, which next/font
 * would make from Arial — and Arial has Arabic glyphs, so the Latin half's fallback would catch Arabic text before the
 * Arabic half did. The ranges are Fontsource's (Google's) and written inline: next/font reads its arguments as literals.
 *
 * `display: 'block'`, never 'swap' (next/font's default): with swap the installed app opened in a stand-in font and
 * the text changed shape once for each file as it came in, five times in a second (owner 2026-12-24). Now a text waits
 * for its own font, preloaded and kept a year by the browser; after three seconds without it, the stand-in is shown.
 */

export const figtree = localFont({
  src: '../fonts/figtree-latin-wght-normal.woff2',
  weight: '400 800',
  style: 'normal',
  variable: '--font-ui',
  display: 'block',
  adjustFontFallback: false,
  fallback: ['Cairo'],
});

export const barlow = localFont({
  src: [
    { path: '../fonts/barlow-condensed-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: '../fonts/barlow-condensed-latin-700-normal.woff2', weight: '700', style: 'normal' },
    { path: '../fonts/barlow-condensed-latin-800-normal.woff2', weight: '800', style: 'normal' },
  ],
  variable: '--font-display',
  display: 'block',
  // Its Arial-made fallback has Arabic glyphs and stands before Cairo, so the
  // Arabic words in a large figure ("لا متأخرات") came out in Arial.
  adjustFontFallback: false,
});

export const cairoArabic = localFont({
  src: '../fonts/cairo-arabic-wght-normal.woff2',
  weight: '400 900',
  style: 'normal',
  variable: '--font-ar-arabic',
  display: 'block',
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC,U+102E0-102FB,U+10E60-10E7E,U+10EC2-10EC4,U+10EFC-10EFF,U+1EE00-1EEFF' }],
});

export const cairoLatin = localFont({
  src: '../fonts/cairo-latin-wght-normal.woff2',
  weight: '400 900',
  style: 'normal',
  variable: '--font-ar-latin',
  display: 'block',
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
});

export const archivo = localFont({
  src: '../fonts/archivo-latin-wght-normal.woff2',
  weight: '400 800',
  style: 'normal',
  variable: '--font-brand',
  display: 'block',
});

export const mono = localFont({
  src: [
    { path: '../fonts/ibm-plex-mono-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/ibm-plex-mono-latin-500-normal.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-plex-mono',
  display: 'block',
});

/** Every font's CSS variable class, for the <html> element. */
export const fontVariables = [figtree, barlow, cairoArabic, cairoLatin, archivo, mono].map((f) => f.variable).join(' ');
