import { describe, expect, it } from 'vitest';
// The server's own file: the arithmetic this copy must agree with.
import * as server from '../../../api/src/common/lender-math';
import { poundsFor, repaymentEffect, type RepayableDebt } from './lender-repayment';

/** The server's own Decimal, so this needs no money library of the web's. */
const Decimal = server.settlingEgp(1, 1).constructor as new (v: string) => ReturnType<typeof server.settlingEgp>;
const D = (v: string) => new Decimal(v);

/** One debt and its standing repayments, as the server holds them and as the web is sent them. */
class Debt {
  standing: { amountEgp: string; cleared: string; clearedAtOrderRateEgp: string; exchangeDiffEgp: string }[] = [];
  readonly amountEgp: string;
  constructor(readonly amount: string, readonly lentAt: string) {
    this.amountEgp = server.settlingEgp(amount, lentAt).toFixed(2);
  }

  onServer(pounds: string, rate: string) {
    try {
      const p = server.planRepayment(
        { amount: D(this.amount), amountEgp: D(this.amountEgp), financingRate: D(this.lentAt) },
        this.standing.map((s) => ({
          amountEgp: D(s.amountEgp), cleared: D(s.cleared), clearedAtOrderRateEgp: D(s.clearedAtOrderRateEgp), exchangeDiffEgp: D(s.exchangeDiffEgp),
        })),
        pounds,
        rate,
      );
      return {
        refused: null,
        cleared: p.cleared.toFixed(2),
        owedAfter: D(this.owed).sub(p.cleared).toFixed(2),
        exchangeDiffEgp: p.exchangeDiffEgp.toFixed(2),
        atOrder: p.clearedAtOrderRateEgp.toFixed(2),
      };
    } catch (e) {
      return { refused: (e as { response: { code: string } }).response.code };
    }
  }

  get owed() {
    return server.owedOn(this.amount, this.standing).toFixed(2);
  }

  sent(): RepayableDebt {
    return {
      owed: this.owed,
      amountEgp: this.amountEgp,
      fxRateToEgp: this.lentAt,
      repayments: [
        // One that was reversed cleared nothing: it must not be counted.
        { reversedAt: '2026-10-01', clearedAtOrderRateEgp: '99999.99' },
        ...this.standing.map((s) => ({ reversedAt: null, clearedAtOrderRateEgp: s.clearedAtOrderRateEgp })),
      ],
    };
  }

  repay(pounds: string, rate: string) {
    const s = this.onServer(pounds, rate);
    if (s.refused !== null) throw new Error(s.refused);
    this.standing.push({ amountEgp: pounds, cleared: s.cleared!, clearedAtOrderRateEgp: s.atOrder!, exchangeDiffEgp: s.exchangeDiffEgp! });
  }
}

const debts = () => {
  const fresh = new Debt('3000.00', '49.8000');
  const part = new Debt('30000.00', '13.0000');
  part.repay('137000', '13.7');
  part.repay('125555.55', '12.5555');
  const odd = new Debt('1000.01', '50.8637');
  odd.repay('0.51', '50.99');
  return [fresh, part, odd, new Debt('0.01', '13.8500'), new Debt('9999999.99', '51.1234')];
};
const RATES = ['0.0001', '1', '12.5555', '13', '13.7', '49.8', '50.86', '51.1234', '999.9999'];
const POUNDS = ['0.01', '0.5', '1', '13.69', '25430', '137000', '125555.55', '9999999.99'];

describe('what a repayment clears: the web copy equals the server', () => {
  it('for every debt, amount and rate, the settling amount and a piastre either side included', () => {
    let refused = 0;
    let settled = 0;
    for (const debt of debts()) {
      for (const rate of RATES) {
        const settling = server.settlingEgp(debt.owed, rate);
        const around = [settling, settling.sub('0.01'), settling.add('0.01')].filter((x) => x.gt(0)).map((x) => x.toFixed(2));
        for (const pounds of [...POUNDS, ...around]) {
          const expected: Record<string, unknown> = { ...debt.onServer(pounds, rate) };
          delete expected.atOrder;
          const got = repaymentEffect(debt.sent(), pounds, rate);
          expect(got, JSON.stringify({ owed: debt.owed, pounds, rate })).toEqual(expected);
          if (got?.refused) refused += 1;
          else if (got?.owedAfter === '0.00') settled += 1;
        }
      }
    }
    // Neither branch went untested.
    expect(refused).toBeGreaterThan(20);
    expect(settled).toBeGreaterThan(20);
  });

  it('the pounds that settle an amount are the server’s, where floating point is a piastre out', () => {
    for (const amount of ['1.005', '0.01', '1000.01', '333.33', '9999999.99', '8.35'])
      for (const rate of RATES) {
        if (amount === '1.005') expect(poundsFor(amount, rate)).toBeNull();
        else expect(poundsFor(amount, rate), `${amount} × ${rate}`).toBe(server.settlingEgp(amount, rate).toFixed(2));
      }
    // 1.15 × 1.7 = 1.955: half up is 1.96, and 1.95 in floating point.
    expect((Math.round(1.15 * 1.7 * 100) / 100).toFixed(2)).toBe('1.95');
    expect(poundsFor('1.15', '1.7')).toBe('1.96');
  });
});

describe('nothing is said about what cannot be known', () => {
  const debt = new Debt('1000.00', '49.8000').sent();
  it.each([
    ['', '50'],
    ['0', '50'],
    ['0.00', '50'],
    ['-5', '50'],
    ['abc', '50'],
    ['.', '50'],
    ['1e3', '50'],
    ['10.001', '50'],
    ['100', ''],
    ['100', '0'],
    ['100', '.'],
    ['100', '-1'],
    ['100', '1.2.3'],
    ['NaN', 'Infinity'],
  ])('%s pounds at %s', (pounds, rate) => expect(repaymentEffect(debt, pounds, rate)).toBeNull());

  it('a rate still being typed counts as far as it goes', () => {
    expect(repaymentEffect(debt, '100', '50.')).toEqual(repaymentEffect(debt, '100', '50'));
  });

  it('a debt already repaid takes nothing more', () => {
    expect(repaymentEffect({ ...debt, owed: '0.00' }, '1', '50')).toEqual({ refused: 'LENDER_REPAYMENT_EXCEEDS_OWED' });
  });
});
