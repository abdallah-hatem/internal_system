import { describe, expect, it } from 'vitest';
import ar from '../../messages/ar.json';
import en from '../../messages/en.json';
import { dirFor, htmlAttrs, routing } from './routing';

type Tree = { [k: string]: string | Tree };
const keys = (t: Tree, p = ''): string[] => Object.entries(t).flatMap(([k, v]) => (typeof v === 'string' ? [`${p}${k}`] : keys(v, `${p}${k}.`)));

describe('locales', () => {
  it('Arabic is the default and reads right to left; English left to right', () => {
    expect(routing.defaultLocale).toBe('ar');
    expect(htmlAttrs('ar')).toEqual({ lang: 'ar', dir: 'rtl' });
    expect(htmlAttrs('en')).toEqual({ lang: 'en', dir: 'ltr' });
    expect(dirFor('ar')).toBe('rtl');
  });

  it('both message files have exactly the same keys, and no Arabic string is left in English', () => {
    expect(keys(ar as Tree).sort()).toEqual(keys(en as Tree).sort());
    const flatAr = Object.fromEntries(keys(ar as Tree).map((k) => [k, k.split('.').reduce<unknown>((o, s) => (o as Tree)[s], ar) as string]));
    const untranslated = Object.entries(flatAr).filter(([, v]) => /^[A-Za-z][a-z]+( [a-z]+){2,}/.test(v));
    expect(untranslated).toEqual([]);
  });
});
