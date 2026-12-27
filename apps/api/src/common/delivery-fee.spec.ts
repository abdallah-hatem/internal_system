import {
  deliveryFeeEgp,
  manualKindOf,
  operatingExpenseEgp,
  otherIncomeEgp,
} from './ledger-categories';

/** Delivery paid by an online buyer (§24, owner 2026-12-27: "delivery should not be other income"). */
describe('delivery fees in the books', () => {
  const taken = { direction: 'INFLOW', category: 'delivery_fee', amount: 75 };
  const givenBack = { ...taken, direction: 'OUTFLOW', reversalOfId: 'taken' };

  it('a fee counts once, as a delivery fee, and giving it back undoes it', () => {
    expect(deliveryFeeEgp(taken).toNumber()).toBe(75);
    expect(deliveryFeeEgp(givenBack).toNumber()).toBe(-75);
    for (const row of [taken, givenBack]) {
      expect(otherIncomeEgp(row).toNumber()).toBe(0);
      expect(operatingExpenseEgp(row).toNumber()).toBe(0);
    }
  });

  it('nothing else is a delivery fee, and nobody can write one by hand', () => {
    for (const category of ['other_income', 'courier', 'revenue', ''])
      expect(deliveryFeeEgp({ ...taken, category }).toNumber()).toBe(0);
    expect(manualKindOf('delivery_fee')).toBeNull();
  });

  it('what the courier charges is an expense a partner records', () => {
    expect(manualKindOf('courier')).toBe('EXPENSE');
    expect(
      operatingExpenseEgp({
        direction: 'OUTFLOW',
        category: 'courier',
        amount: 60,
      }).toNumber(),
    ).toBe(60);
  });
});
