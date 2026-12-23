import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { orderLineTotal, orderTotals, savedOrderTotal, typedNumber } from './purchase-totals';

interface Money { toNumber(): number }
interface ServerRule {
  purchaseLineTotal(item: { orderedQty: number; unitPrice: number; discount?: number }): Money;
  purchaseOrderTotals(lines: Money[], rate: number): { total: string; totalEgp: string };
}
// The server's own functions, loaded when the test runs: the file is a Nest
// service, and its decorators do not type-check under the web app's settings.
const SERVICE = resolve(process.cwd(), '../api/src/modules/purchases/purchases.service.ts');
const { purchaseLineTotal, purchaseOrderTotals } = (await import(/* @vite-ignore */ SERVICE)) as ServerRule;

const line = (qty: string, price: string, discount = '') => ({ qty, price, discount });

describe('a purchase order’s totals are the server’s (one rule, CLAUDE.md §11)', () => {
  // Quantities, prices, discounts and rates that a float gets wrong, or that sit on a half cent.
  const QTY = ['1', '3', '40', '0.5', '7.125', '999999'];
  const PRICE = ['0', '0.01', '1.005', '62', '21.5', '18.333', '123456.78'];
  const DISCOUNT = ['', '0', '5', '12.5', '33.33', '99.99', '100'];

  it('every line, to the cent', () => {
    for (const qty of QTY) for (const price of PRICE) for (const discount of DISCOUNT) {
      const server = purchaseLineTotal({ orderedQty: Number(qty), unitPrice: Number(price), discount: Number(discount) });
      expect(orderLineTotal(line(qty, price, discount)), `${qty} × ${price} less ${discount}%`).toBe(server.toNumber());
    }
  });

  it('the order, and in pounds at its rate', () => {
    const lines = [line('40', '62'), line('100', '21.5', '2.5'), line('7.125', '18.333', '33.33')];
    for (const rate of ['1', '50.86', '13.8455', '0.0001']) {
      const server = purchaseOrderTotals(
        lines.map((l) => purchaseLineTotal({ orderedQty: Number(l.qty), unitPrice: Number(l.price), discount: Number(l.discount) })),
        Number(rate),
      );
      const ours = orderTotals(lines, rate)!;
      expect(ours.total.toFixed(2)).toBe(server.total);
      expect(ours.egp!.toFixed(2), rate).toBe(server.totalEgp);
    }
  });
});

describe('what is not an order has no total', () => {
  it('a discount is a percentage: 5 off 40 × 62 is 2,356, not 2,475', () => {
    expect(orderLineTotal(line('40', '62', '5'))).toBe(2356);
  });

  it('a word, a negative or more than the whole price off gives nothing, never a figure', () => {
    for (const bad of [line('x', '1'), line('-1', '1'), line('1', '-1'), line('1', '1', '-5'), line('1', '1', '100.01'), line('1.2.3', '1'), line('.', '1')]) {
      expect(orderLineTotal(bad), JSON.stringify(bad)).toBeNull();
      expect(orderTotals([line('1', '10'), bad], '1'), JSON.stringify(bad)).toBeNull();
    }
  });

  it('empty is nothing, as it is sent; separators are only for reading', () => {
    expect(orderLineTotal(line('', '62'))).toBe(0);
    expect(orderLineTotal(line('1,000', '1,250.50'))).toBe(1250500);
    expect(orderTotals([], '50')).toEqual({ total: 0, egp: 0, pieces: 0 });
  });

  it('no rate, a zero one or a word has no figure in pounds — never one to one', () => {
    for (const rate of ['', '0', '-3', 'x']) expect(orderTotals([line('2', '10')], rate)?.egp, rate).toBeNull();
    expect(orderTotals([line('2', '10')], '')?.total).toBe(20);
  });

  it('what is sent is what was added up: 1,000 is a thousand, and 1e3 or 0x10 is nobody’s quantity', () => {
    expect(typedNumber('1,000')).toBe(1000);
    expect(typedNumber(' 2.5 ')).toBe(2.5);
    expect(typedNumber('')).toBe(0);
    expect(typedNumber('-4')).toBe(-4);
    for (const bad of ['1e3', '0x10', 'forty', '.', 'Infinity']) {
      expect(typedNumber(bad), bad).toBeNaN();
      expect(orderLineTotal(line(bad, '1')), bad).toBeNull();
    }
  });

  it('a saved order is the sum of its stored lines, to the cent, and nothing with none', () => {
    expect(savedOrderTotal([{ lineTotal: '0.10' }, { lineTotal: '0.20' }])).toBe(0.3);
    expect(savedOrderTotal([{ lineTotal: '0' }])).toBe(0);
    for (const none of [[], null, undefined, [{ lineTotal: 'x' }]]) expect(savedOrderTotal(none)).toBeNull();
  });

  it('pieces add up to the thousandth', () => {
    expect(orderTotals([line('0.1', '1'), line('0.2', '1'), line('3', '1')], '1')?.pieces).toBe(3.3);
  });
});
