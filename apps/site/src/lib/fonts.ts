import { Archivo, Barlow_Condensed, Cairo, Chakra_Petch, Figtree } from 'next/font/google';

/** Night ride type: Cairo (Arabic UI and display), Figtree (English UI), Barlow Condensed (figures, English display), Chakra Petch (readouts), Archivo (the wordmark). */
export const cairo = Cairo({ subsets: ['arabic', 'latin'], weight: ['500', '600', '700', '800', '900'], variable: '--ff-cairo', display: 'swap' });
export const figtree = Figtree({ subsets: ['latin'], weight: ['500', '600', '700', '800'], variable: '--ff-figtree', display: 'swap' });
export const barlow = Barlow_Condensed({ subsets: ['latin'], weight: ['700', '800', '900'], style: ['normal', 'italic'], variable: '--ff-barlow', display: 'swap' });
export const chakra = Chakra_Petch({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--ff-chakra', display: 'swap' });
export const archivo = Archivo({ subsets: ['latin'], weight: ['800'], style: ['italic'], variable: '--ff-archivo', display: 'swap' });

export const fontVariables = [cairo, figtree, barlow, chakra, archivo].map((f) => f.variable).join(' ');
