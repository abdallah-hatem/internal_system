import { describe, expect, it } from 'vitest';
import { buildOrder, EMPTY_CHECKOUT, type CheckoutInput } from './checkout';
import { nextPhoneValue } from './phone';

const KEY = '2b0e4b1c-1d6f-4a51-9d6c-7f2a1c3b5e00';
const LINES = [{ productId: '3f6a1e40-1b2c-4d3e-8f40-5a6b7c8d9e02', slug: 'y30-headset', qty: 2 }];
const good: CheckoutInput = {
  ...EMPTY_CHECKOUT,
  name: 'أحمد مصطفى',
  phone: '01012345678',
  governorate: 'CAI',
  city: 'مدينة نصر',
  line: '12 شارع عباس العقاد',
  paymentMethod: 'INSTAPAY',
};

describe('checkout validation (the contract schema)', () => {
  it('an empty form names every required field, and nothing is sent', () => {
    const r = buildOrder({ ...EMPTY_CHECKOUT }, LINES, KEY, 'ar');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toMatchObject({ name: 'required', phone: 'required', governorate: 'governorate', city: 'required', line: 'required', paymentMethod: 'method' });
  });

  it('too short, too long, a bad email', () => {
    const r = buildOrder({ ...good, name: 'أ', line: 'شارع', email: 'not-an-email', city: 'x'.repeat(81) }, LINES, KEY, 'ar');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual({ name: 'nameShort', line: 'addressShort', email: 'email', city: 'tooLong' });
  });

  it('a governorate that is not one of the 27 is refused', () => {
    const r = buildOrder({ ...good, governorate: 'XXX' }, LINES, KEY, 'ar');
    expect(!r.ok && r.errors.governorate).toBe('governorate');
  });

  it('normalises a pasted +20 number to 01…, and refuses a landline or a short number', () => {
    const r = buildOrder({ ...good, phone: '+20 101 234 5678' }, LINES, KEY, 'en');
    expect(r.ok && r.order.buyer.phone).toBe('01012345678');
    const r2 = buildOrder({ ...good, phone: '0020 1112345678' }, LINES, KEY, 'en');
    expect(r2.ok && r2.order.buyer.phone).toBe('01112345678');
    for (const bad of ['0221234567', '0131234567x', '0101234567']) {
      const r3 = buildOrder({ ...good, phone: bad }, LINES, KEY, 'en');
      expect(!r3.ok && r3.errors.phone).toBe('phone');
    }
  });

  it('the honeypot filled by a bot fails the schema; an empty email and notes are dropped', () => {
    expect(buildOrder({ ...good, website: 'http://spam' }, LINES, KEY, 'ar').ok).toBe(false);
    const r = buildOrder({ ...good, email: '', notes: '   ' }, LINES, KEY, 'ar');
    expect(r.ok && r.order.buyer.email).toBeUndefined();
    expect(r.ok && r.order.address.notes).toBeUndefined();
  });

  it('an empty cart cannot be ordered', () => {
    const r = buildOrder(good, [], KEY, 'ar');
    expect(!r.ok && r.errors.lines).toBeTruthy();
  });
});

describe('the phone field as typed', () => {
  it('never takes a 12th digit — the change is refused, not trimmed', () => {
    expect(nextPhoneValue('01012345678', '010123456789')).toBe('01012345678');
  });
  it('turns a paste of +20 / 0020 / 20 into 01…', () => {
    expect(nextPhoneValue('', '+20 101 234 5678')).toBe('01012345678');
    expect(nextPhoneValue('', '00201012345678')).toBe('01012345678');
    expect(nextPhoneValue('', '201012345678')).toBe('01012345678');
  });
  it('refuses letters and a prefix that cannot be an Egyptian mobile', () => {
    expect(nextPhoneValue('010', '010a')).toBe('010');
    expect(nextPhoneValue('01', '013')).toBe('01');
    expect(nextPhoneValue('', '5')).toBe('');
  });
  it('accepts the number typed without its 0 beside the +20 prefix', () => {
    expect(nextPhoneValue('101234567', '1012345678')).toBe('01012345678');
  });
});
