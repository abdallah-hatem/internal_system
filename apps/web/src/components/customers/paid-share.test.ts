import { describe, expect, it } from 'vitest';
import { paidShare } from './paid-share';

const order = (total: string, outstanding: string, extra = {}) => ({ status: 'PARTIALLY_PAID', total, outstanding, currency: 'EGP', ...extra });

describe('how much of what they bought is paid', () => {
  it('from what each order is worth now and still owes', () => {
    expect(paidShare([order('1000', '200'), order('1000', '0', { status: 'PAID' })])).toBe(90);
    // A return cut the order to 400: 100 of 400 owed, not 100 of 1,000.
    expect(paidShare([order('1000', '100', { valueNowEgp: '400.00' })])).toBe(75);
  });

  it('nothing bought: nothing to say — no orders, only a draft or a cancelled one, or all of it returned', () => {
    expect(paidShare([])).toBeNull();
    expect(paidShare([order('500', '500', { status: 'DRAFT' }), order('500', '0', { status: 'CANCELLED' })])).toBeNull();
    expect(paidShare([order('500', '0', { status: 'RETURNED', valueNowEgp: '0.00' })])).toBeNull();
  });

  it('never 100 while something is owed, never below 0 or above 100', () => {
    expect(paidShare([order('1000000', '0.01')])).toBe(99.9);
    expect(paidShare([order('100', '250')])).toBe(0);
    expect(paidShare([order('100', '-50')])).toBe(100);
  });

  it('an order in dirhams cannot be added to pounds: no figure rather than a wrong one', () => {
    expect(paidShare([order('100', '0'), order('100', '0', { currency: 'AED' })])).toBeNull();
  });
});
