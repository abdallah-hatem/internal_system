import { describe, expect, it } from 'vitest';
import { legCostOf } from '../shipping/ShippingCostFields';
import { legsTotal, ordersTotal } from './cycle-so-far';

/** The new-cycle page's figures: only what was entered, and a dash for what is not known (CLAUDE.md §10). */

const line = (orderedQty: unknown, unitPrice: unknown, discount: unknown = 0) => ({ orderedQty, unitPrice, discount });
const order = (lines: ReturnType<typeof line>[], currency = 'USD', fxRateToEgp: unknown = 50) => ({ currency, fxRateToEgp, lines });

describe('ordersTotal', () => {
  it('quantity by price less the line discount, a percentage as on the order it becomes, at the order’s rate', () => {
    expect(ordersTotal([order([line(10, 5, 4), line('2', '1.5')])])).toEqual({
      lines: 2, pieces: 12, egp: 51 * 50, native: { currency: 'USD', total: 51 }, rate: 50,
    });
    // It was taken off as an amount: 5% of 2,480 read 2,475.
    expect(ordersTotal([order([line(1, 2480, 5)])]).native).toEqual({ currency: 'USD', total: 2356 });
    // Half a line typed, or a discount no order can have, adds nothing.
    expect(ordersTotal([order([line(3, ''), line(1, 100, 120)])]).native).toEqual({ currency: 'USD', total: 0 });
  });

  it('the empty row an order starts with is not a line', () => {
    expect(ordersTotal([order([line(0, 0)])])).toMatchObject({ lines: 0, pieces: 0, egp: 0 });
  });

  it('no rate: no pounds, rather than one to one', () => {
    for (const fx of ['', null, 0, -3, 'abc']) expect(ordersTotal([order([line(1, 100)], 'USD', fx)]).egp).toBeNull();
    // Even when another order has one: a total missing an order is wrong too.
    expect(ordersTotal([order([line(1, 100)]), order([line(1, 100)], 'AED', '')]).egp).toBeNull();
    expect(ordersTotal([order([line(1, 100)], 'EGP', '')]).egp).toBe(100);
  });

  it('two currencies are added in pounds only; two rates name neither', () => {
    const two = ordersTotal([order([line(1, 100)]), order([line(1, 100)], 'AED', 13)]);
    expect([two.egp, two.native, two.rate]).toEqual([6300, null, null]);
  });
});

describe('legCostOf and legsTotal', () => {
  it('each way of charging reads its own fields', () => {
    const all = { ratePerUnit: '2', chargeablePieces: '10', chargeableWeightKg: '30', amount: '7', currency: 'EGP' };
    expect(legCostOf({ ...all, costBasis: 'PER_PIECE' }).egp).toBe(20);
    expect(legCostOf({ ...all, costBasis: 'PER_WEIGHT' }).egp).toBe(60);
    expect(legCostOf({ ...all, costBasis: 'FLAT' }).egp).toBe(7);
  });

  it('a foreign leg with no rate has no figure in pounds', () => {
    expect(legCostOf({ costBasis: 'FLAT', amount: 1000, currency: 'USD', fxRateToEgp: '' })).toEqual({ native: 1000, egp: null });
  });

  it('counts the legs priced, and gives no total when one of them has no rate', () => {
    const priced = { costBasis: 'FLAT', amount: 10, currency: 'EGP' };
    expect(legsTotal([priced, {}])).toEqual({ priced: 1, of: 2, egp: 10 });
    expect(legsTotal([priced, { costBasis: 'FLAT', amount: 10, currency: 'AED' }])).toEqual({ priced: 2, of: 2, egp: null });
    expect(legsTotal([{}, {}])).toEqual({ priced: 0, of: 2, egp: 0 });
  });
});
