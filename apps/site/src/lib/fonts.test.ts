import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANGUAGE_NAMES, WORDMARK } from './drawn-words';
import { fontsAhead } from './fonts';

/** Owner 2026-12-24: "cut the store fonts". Every page asked for all 13 files ahead, 285 KB. */
const src = path.resolve(__dirname, '..');
const read = (file: string) => readFileSync(path.join(src, file), 'utf8');
const css = read('styles/fonts.css').replace(/\/\*[\s\S]*?\*\//g, '');
const faces = css.match(/@font-face \{[^}]*\}/g)!.map((rule) => ({
  family: /font-family: "?([^";]+)/.exec(rule)![1],
  file: /fonts\/([^"]+)/.exec(rule)?.[1],
  range: /unicode-range: ([^;]+)/.exec(rule)?.[1],
}));
const names = (files: string[]) => files.map((f) => path.basename(f.split('?')[0]));

const LOCALES = ['en', 'ar'] as const;
const pages = LOCALES.flatMap((l) => [
  { page: `${l} home`, files: names([...fontsAhead.every(l), ...fontsAhead.home(l)]) },
  { page: `${l} list`, files: names([...fontsAhead.every(l), ...fontsAhead.list()]) },
  { page: `${l} product`, files: names([...fontsAhead.every(l), ...fontsAhead.product(l)]) },
]);

describe('a page asks ahead only for its own fonts', () => {
  it.each(pages)('$page: under 105 KB, each file once', ({ files }) => {
    expect(new Set(files).size).toBe(files.length);
    expect(files.reduce((sum, f) => sum + statSync(path.join(src, 'fonts', f)).size, 0)).toBeLessThan(105 * 1024);
  });

  it('English pages do not ask for the Arabic font, nor Arabic pages for the English one', () => {
    const asked = (l: string) => pages.filter((p) => p.page.startsWith(l)).flatMap((p) => p.files);
    expect(asked('en').filter((n) => /cairo-(arabic|latin)/.test(n))).toEqual([]);
    expect(asked('ar').filter((n) => /figtree-latin|italic/.test(n))).toEqual([]);
  });

  it('every file asked for ahead has a face, or it would be fetched for nothing', () => {
    const drawn = faces.map((f) => f.file);
    for (const f of pages.flatMap((p) => p.files)) expect(drawn).toContain(f);
  });
});

describe('the faces', () => {
  it('a word with its own file is asked for by its own letters and the space, nothing else', () => {
    const range = (family: string) => faces.find((f) => f.family === family)!.range!.split(', ').map((u) => String.fromCodePoint(parseInt(u.slice(2), 16))).sort().join('');
    const letters = (s: string) => [...new Set(s + ' ')].sort().join('');
    expect(range('archivo')).toBe(letters(WORDMARK));
    expect(range('langAr')).toBe(letters(LANGUAGE_NAMES.ar));
    expect(range('langEn')).toBe(letters(LANGUAGE_NAMES.en));
  });

  it('every face has its file and is named by the tokens, and no font file is left over', () => {
    const tokens = read('styles/tokens.css');
    for (const f of faces) expect(tokens).toMatch(new RegExp(`--ff-[a-z-]+: [^;]*"?${f.family}\\b`));
    const files = faces.flatMap((f) => f.file ?? []);
    for (const f of files) expect(existsSync(path.join(src, 'fonts', f))).toBe(true);
    expect(readdirSync(path.join(src, 'fonts')).filter((f) => f.endsWith('.woff2')).sort()).toEqual(files.sort());
  });
});
