import { costPositions } from './cost-payments';

/** What is still to pay of an order and its legs (BUSINESS_LOGIC §9, 2026-12-28). */
describe('what is still to pay of a cycle’s goods and shipping', () => {
  const order = (paid = '0', total = '9854.71') => ({
    id: 'o',
    total,
    currency: 'AED',
    rate: '15.2',
    paid,
  });
  const leg = (id: string, total: string, paid = '0', rate = '15.2') => ({
    id,
    total,
    currency: 'AED',
    rate,
    paid,
  });
  const friend = (amount: string, currency = 'AED', amountEgp = '0') => ({
    purchaseOrderId: 'o',
    currency,
    amount,
    amountEgp,
  });
  const toPay = (r: ReturnType<typeof costPositions>) =>
    [...r.values()].map((p) => p.toPay.toFixed(2));

  it('with nobody having paid, everything is to pay', () => {
    expect(toPay(costPositions([order()], [leg('a', '3144.42')], []))).toEqual([
      '9854.71',
      '3144.42',
    ]);
  });

  it('a friend who paid the goods and the shipping in one sum leaves nothing (CYC-2026-0002)', () => {
    const r = costPositions(
      [order()],
      [leg('a', '3144.42')],
      [friend('12999.13')],
    );
    expect(toPay(r)).toEqual(['0.00', '0.00']);
    expect(r.get('a')!.friends.toFixed(2)).toBe('3144.42');
  });

  it('what a friend paid over the goods covers the legs in turn, at each leg’s rate', () => {
    // CYC-2026-0001: 9,878.84 at 13.85 over goods of 6,862.95 and two legs.
    const r = costPositions(
      [{ ...order('0', '6862.95'), rate: '13.85' }],
      [leg('a', '1792.81', '0', '13.85'), leg('b', '5250', '0', '14')],
      [friend('9878.84')],
    );
    expect(toPay(r)).toEqual(['0.00', '0.00', '4040.02']);
  });

  it('never covers twice: what the business already paid is not covered by a friend as well', () => {
    const r = costPositions(
      [order('9854.71')],
      [leg('a', '3144.42')],
      [friend('3000')],
    );
    expect(toPay(r)).toEqual(['0.00', '144.42']);
    expect(r.get('o')!.friends.toFixed(2)).toBe('0.00');
  });

  it('a friend who paid in another currency covers it at the order’s rate', () => {
    const r = costPositions([order()], [], [friend('152', 'EGP', '152')]);
    expect(toPay(r)).toEqual(['9844.71']);
  });

  it('a cost corrected below what was paid leaves nothing to pay, never less', () => {
    expect(toPay(costPositions([order('100', '40')], [], []))).toEqual([
      '0.00',
    ]);
  });
});
