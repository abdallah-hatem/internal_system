import { describe, expect, it } from 'vitest';
import * as web from './payment-split';
// The server's own file: the rule this copy must agree with.
import * as server from '../../../api/src/common/payment-split';

/**
 * One rule, kept in two files (Next cannot import across apps). Record payment
 * shows where the money goes; this fails the moment it would show anything but
 * what the server does.
 */
const books: web.SplitOrder[][] = [
  [],
  [{ outstanding: 300, soldOn: '2026-01-05' }],
  [
    { outstanding: 0.1, soldOn: '2026-01-05' },
    { outstanding: 0.2, soldOn: '2026-01-05' },
    { outstanding: 1234.57, soldOn: '2026-02-01' },
    { outstanding: 0, soldOn: '2026-02-02' },
    { outstanding: 800, soldOn: '2026-03-10' },
  ],
];
const amounts = [-5, 0, 0.01, 0.1, 0.3, 299.99, 300, 300.01, 1234.87, 2034.87, 99999];
const days = ['2025-12-31', '2026-01-05', '2026-02-01', '2026-12-22'];

describe('payment split: the web copy equals the server', () => {
  it('every payment over every set of orders splits the same', () => {
    for (const open of books)
      for (const amount of amounts)
        for (const day of days)
          expect(web.splitOldestFirst(open, amount, day), JSON.stringify({ open, amount, day })).toEqual(
            server.splitOldestFirst(open, amount, day),
          );
  });

  it('never makes money or loses it, and never overfills an order', () => {
    for (const open of books)
      for (const amount of amounts)
        for (const day of days) {
          const { parts, leftCents } = web.splitOldestFirst(open, amount, day);
          expect(parts.reduce((s, p) => s + p.cents, 0) + leftCents).toBe(Math.max(0, Math.round(amount * 100)));
          for (const p of parts) expect(p.cents).toBeLessThanOrEqual(Math.round(p.order.outstanding * 100));
        }
  });

  it('the same day pays; the day after is what stops it', () => {
    const open = [{ outstanding: 100, soldOn: '2026-01-05' }];
    expect(web.splitOldestFirst(open, 50, '2026-01-05').blockedBy).toBeNull();
    expect(web.splitOldestFirst(open, 50, '2026-01-04')).toMatchObject({ parts: [], blockedBy: open[0], leftCents: 5000 });
  });
});
