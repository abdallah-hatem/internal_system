import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { literals, readMessages, SITE_ROOT, sourceFiles } from '@/test/buyer-text';

/**
 * The owner's rule (2026-12-17): the buyer is never told that items are held,
 * reserved or booked for them — not in a word, not on a badge. The office
 * holds stock while an order waits for payment; the shop only says how long
 * there is to pay.
 *
 * This reads everything a buyer can be shown — every message in both
 * languages, and every string and JSX text in the site's source — and fails on
 * any of those words. Code identifiers (holdMinutes, SHOP_HOLD_MINUTES,
 * HoldTimer, the `holdHint` message key) are not text and are not read:
 * only literals and JSX text are, and comments are skipped.
 */
const FORBIDDEN = /\b(hold|holds|held|holding|on hold|reserve|reserved|reserving|reservation|reservations|book|booked|booking)\b|محجوز|محجوزة|حجز|نحجز|يحجز|بنحجز|اتحجز/i;

describe('the buyer is never told stock is held, reserved or booked', () => {
  it.each(['en', 'ar'])('messages/%s.json says none of those words', (locale) => {
    const found = readMessages(locale);
    expect(found.length).toBeGreaterThan(100);
    expect(found.filter((s) => FORBIDDEN.test(s.text))).toEqual([]);
  });

  it('no string or JSX text in apps/site/src says them', () => {
    const files = sourceFiles(join(SITE_ROOT, 'src'));
    expect(files.length).toBeGreaterThan(50);
    const hits = files.flatMap(literals).filter((s) => FORBIDDEN.test(s.text));
    expect(hits).toEqual([]);
  });

  it('the scan recognises the words it is looking for (and leaves identifiers alone)', () => {
    for (const bad of ['HOLD', 'Held for you', 'reserved for 20 minutes', 'booked', 'محجوز لك', 'هنحجز لك القطعة']) expect(FORBIDDEN.test(bad), bad).toBe(true);
    for (const ok of ['holdMinutes', 'product.gaugePayTime', 'threshold', 'checkout.holdHint', 'Facebook', 'placeholder']) expect(FORBIDDEN.test(ok), ok).toBe(false);
  });
});
