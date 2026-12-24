import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { literals, readMessages, SITE_ROOT, sourceFiles } from '@/test/buyer-text';
import { countdown, formatDateTime, formatDay } from './dates';
import { formatAmount } from './money';

/**
 * The shop writes Latin digits in both languages. The Arabic account page wrote its dates in Arabic-Indic ones
 * (٢٠٢٦/١٢/٢٤): it had its own date call beside the shared one (2026-12-24).
 */
const ARABIC_DIGITS = /[\u0660-\u0669\u06f0-\u06f9]/;
/** The browser picks the digits in these, by language, unless told. */
const OWN_FORMAT = /\.toLocale(?:Date|Time)?String\(|\bIntl\.(?:DateTime|Number|RelativeTime)Format\b/;
const SHARED = ['src/lib/dates.ts', 'src/lib/money.ts'];

describe('no page writes Arabic-Indic digits', () => {
  it('not the dates, the time left or the prices', () => {
    for (const iso of ['2026-12-24T19:05:00.000Z', '2026-01-02T00:00:00.000Z', '2026-12-31T22:59:00.000Z']) {
      for (const said of [formatDay(iso, 'ar'), formatDateTime(iso, 'ar'), countdown(iso, Date.parse(iso) - 95e3)]) {
        expect(said).toMatch(/\d/);
        expect(said).not.toMatch(ARABIC_DIGITS);
      }
    }
    expect(formatAmount('1234567.80')).toBe('1,234,567.80');
  });

  it('not the messages, and not a word in the source', () => {
    const shown = [...readMessages('ar'), ...readMessages('en'), ...sourceFiles(join(SITE_ROOT, 'src')).flatMap(literals)];
    expect(shown.length).toBeGreaterThan(500);
    expect(shown.filter((s) => ARABIC_DIGITS.test(s.text))).toEqual([]);
  });

  it('nobody formats a date or a number but the shared helpers', () => {
    const files = sourceFiles(join(SITE_ROOT, 'src')).map((f) => [relative(SITE_ROOT, f), readFileSync(f, 'utf8')] as const);
    expect(files.filter(([f, code]) => !SHARED.includes(f) && OWN_FORMAT.test(code)).map(([f]) => f)).toEqual([]);
    // The scan sees the calls it is looking for.
    expect(files.filter(([, code]) => OWN_FORMAT.test(code)).map(([f]) => f).sort()).toEqual(SHARED);
  });
});
