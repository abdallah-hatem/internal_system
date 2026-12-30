import { describe, expect, it } from 'vitest';
import { fromBalanceCents, paidFromBalance, toCents } from './customer-balance';

/** The preview's arithmetic (§7c): whole cents, never negative, never made up. */

describe('toCents', () => {
  it('is exact where a float is not', () => {
    // 1.1 * 3 is 3.3000000000000003 and 0.1 + 0.2 is 0.30000000000000004.
    expect(toCents(1.1 * 3)).toBe(330);
    expect(toCents(0.1 + 0.2)).toBe(toCents('0.30'));
    expect(toCents('100000.01')).toBe(10_000_001);
  });

  it('nothing, or anything unreadable, is nothing — never NaN on a screen about money', () => {
    for (const v of [null, undefined, '', 'abc', NaN, Infinity]) expect(toCents(v), String(v)).toBe(0);
  });
});

describe('paidFromBalance', () => {
  it.each([
    ['a balance smaller than the order pays part', 30_000_000, 10_000_000, { fromBalance: 10_000_000, owes: 20_000_000, left: 0 }],
    ['a bigger one pays all and keeps the rest', 4_000_000, 10_000_000, { fromBalance: 4_000_000, owes: 0, left: 6_000_000 }],
    ['the same to the cent leaves nothing either way', 500, 500, { fromBalance: 500, owes: 0, left: 0 }],
    ['one cent short is still owed', 501, 500, { fromBalance: 500, owes: 1, left: 0 }],
    ['no balance pays nothing', 500, 0, { fromBalance: 0, owes: 500, left: 0 }],
    ['an order of nothing takes nothing', 0, 500, { fromBalance: 0, owes: 0, left: 500 }],
    ['a balance below nothing is never charged to him', 500, -200, { fromBalance: 0, owes: 500, left: 0 }],
  ])('%s', (_what, total, balance, expected) => {
    expect(paidFromBalance(total, balance)).toEqual(expected);
  });
});

describe('fromBalanceCents', () => {
  it('counts only what was paid from the balance, and never a payment since reversed', () => {
    expect(
      fromBalanceCents([
        { amount: '100.10', appliedOn: '2026-12-20', payment: { status: 'RECORDED' } },
        { amount: '0.20', appliedOn: '2026-12-21' },
        { amount: '900.00', appliedOn: null, payment: { status: 'RECORDED' } },
        { amount: '700.00', appliedOn: '2026-12-22', payment: { status: 'REVERSED' } },
      ]),
    ).toBe(10_030);
    expect(fromBalanceCents(undefined)).toBe(0);
    expect(fromBalanceCents([])).toBe(0);
  });
});
