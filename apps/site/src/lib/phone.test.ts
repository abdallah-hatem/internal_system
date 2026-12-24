import { describe, expect, it } from 'vitest';
import { hasArabicDigits, nextPhoneValue } from './phone';

/** Owner 2026-12-24: English digits only. Arabic ones are pointed out, never converted. */
describe('Arabic and Persian digits', () => {
  it.each(['٠١٠١٢٣٤٥٦٧٨', '۰۱۰۱۲۳۴۵۶۷۸', '010٣', '٠', '٩', '۰', '۹'])('%s is seen', (raw) => {
    expect(hasArabicDigits(raw)).toBe(true);
  });

  it.each(['', '01012345678', '+20 101 234 5678', 'SF-1234567', 'رقم', '010،'])('"%s" has none', (raw) => {
    expect(hasArabicDigits(raw)).toBe(false);
  });

  it('are never turned into a number by the phone rule', () => {
    expect(nextPhoneValue('', '٠١٠١٢٣٤٥٦٧٨')).toBe('');
  });
});
