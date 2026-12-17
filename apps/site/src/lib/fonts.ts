import localFont from 'next/font/local';

/**
 * Night ride type: Cairo (Arabic UI and display), Figtree (English UI), Barlow Condensed (figures, English display),
 * Chakra Petch (readouts), Archivo (the wordmark).
 *
 * Self-hosted from src/fonts (Fontsource 5.3.1, OFL — src/fonts/OFL.txt), not next/font/google: the build fetched
 * Google Fonts and failed whenever that fetch did (CI runners, offline). Same families, weights, styles, subsets and
 * CSS variables as the Google version.
 *
 * Cairo comes as two files, Arabic and Latin, each limited to its own characters with unicode-range as Google serves
 * it. next/font/local gives each call its own family, so they are two fonts here and `--ff-cairo` puts them back
 * together (styles/tokens.css): Latin first, then Arabic. Neither gets a metric-adjusted fallback, which next/font
 * would make from Arial — and Arial has Arabic glyphs, so the Latin half's fallback would catch Arabic text before the
 * Arabic half did. The ranges are Fontsource's (Google's) and written inline: next/font reads its arguments as literals.
 */

export const cairoArabic = localFont({
  src: '../fonts/cairo-arabic-wght-normal.woff2',
  weight: '500 900',
  style: 'normal',
  variable: '--ff-cairo-arabic',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC,U+102E0-102FB,U+10E60-10E7E,U+10EC2-10EC4,U+10EFC-10EFF,U+1EE00-1EEFF' }],
});
export const cairoLatin = localFont({
  src: '../fonts/cairo-latin-wght-normal.woff2',
  weight: '500 900',
  style: 'normal',
  variable: '--ff-cairo-latin',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' }],
});
export const figtree = localFont({
  src: '../fonts/figtree-latin-wght-normal.woff2',
  weight: '500 800',
  style: 'normal',
  variable: '--ff-figtree',
  display: 'swap',
});
export const barlow = localFont({
  src: [
    { path: '../fonts/barlow-condensed-latin-700-normal.woff2', weight: '700', style: 'normal' },
    { path: '../fonts/barlow-condensed-latin-700-italic.woff2', weight: '700', style: 'italic' },
    { path: '../fonts/barlow-condensed-latin-800-normal.woff2', weight: '800', style: 'normal' },
    { path: '../fonts/barlow-condensed-latin-800-italic.woff2', weight: '800', style: 'italic' },
    { path: '../fonts/barlow-condensed-latin-900-normal.woff2', weight: '900', style: 'normal' },
    { path: '../fonts/barlow-condensed-latin-900-italic.woff2', weight: '900', style: 'italic' },
  ],
  variable: '--ff-barlow',
  display: 'swap',
});
export const chakra = localFont({
  src: [
    { path: '../fonts/chakra-petch-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: '../fonts/chakra-petch-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: '../fonts/chakra-petch-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--ff-chakra',
  display: 'swap',
});
export const archivo = localFont({
  src: '../fonts/archivo-latin-wght-italic.woff2',
  weight: '800',
  style: 'italic',
  variable: '--ff-archivo',
  display: 'swap',
});

export const fontVariables = [cairoArabic, cairoLatin, figtree, barlow, chakra, archivo].map((f) => f.variable).join(' ');
