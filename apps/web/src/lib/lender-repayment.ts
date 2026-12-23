/**
 * COPY of the arithmetic in `apps/api/src/common/lender-math.ts`
 * (`planRepayment`, `settlingEgp`) — the rule the server clears a friend's
 * debt by (BUSINESS_LOGIC §18).
 *
 * Record repayment shows what the pounds clear as they are typed, and it must
 * be what saving them records. Next cannot import across apps, so this is a
 * copy, and `lender-repayment.test.ts` runs both files over the same
 * repayments and fails the moment they disagree. Change the API's file first,
 * then this.
 *
 * Whole numbers throughout (piastres, and a rate as a fraction): a rate times
 * an amount in floating point is off by a piastre often enough to matter.
 */

const ZERO = BigInt(0);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);

interface Fraction {
  n: bigint;
  d: bigint;
}

/** What was typed, exactly; null when it is not a plain number. */
function fraction(v: string | number): Fraction | null {
  const m = /^(\d*)\.?(\d*)$/.exec(String(v).trim());
  if (!m || m[1] + m[2] === '') return null;
  return { n: BigInt(m[1] + m[2]), d: BigInt('1' + '0'.repeat(m[2].length)) };
}

/** An amount in piastres; null when it is not one, or is finer than a piastre. */
function piastres(v: string | number): bigint | null {
  const f = fraction(v);
  if (!f || (f.n * HUNDRED) % f.d !== ZERO) return null;
  return (f.n * HUNDRED) / f.d;
}

const written = (p: bigint) => {
  const digits = (p < ZERO ? -p : p).toString().padStart(3, '0');
  return `${p < ZERO ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

/** amount × rate, half up. */
const times = (amount: bigint, rate: Fraction) => (amount * rate.n * TWO + rate.d) / (rate.d * TWO);

/** `amount` of their currency in pounds at `rate`, half up — what settling it takes. */
export function poundsFor(amount: string | number, rate: string | number): string | null {
  const a = piastres(amount);
  const r = fraction(rate);
  if (a === null || !r || r.n === ZERO) return null;
  return written(times(a, r));
}

/** The parts of a friend's payment this reads, as the API sends them. */
export interface RepayableDebt {
  owed: string;
  amountEgp: string;
  fxRateToEgp: string;
  repayments: readonly { reversedAt: string | null; clearedAtOrderRateEgp: string }[];
}

export type RepaymentEffect =
  | {
      refused: null;
      cleared: string;
      owedAfter: string;
      /** Pounds paid less what they cleared at the rate it was lent at. Above zero is a loss. */
      exchangeDiffEgp: string;
    }
  /** The server would refuse it, with this code. */
  | { refused: 'LENDER_REPAYMENT_EXCEEDS_OWED' | 'LENDER_REPAYMENT_CLEARS_NOTHING' };

/** What `pounds` at `rate` does to the debt. Null until both are numbers above zero. */
export function repaymentEffect(debt: RepayableDebt, pounds: string, rate: string): RepaymentEffect | null {
  const paid = piastres(pounds);
  const r = fraction(rate);
  const owed = piastres(debt.owed);
  const lentAt = fraction(debt.fxRateToEgp);
  const lentEgp = piastres(debt.amountEgp);
  if (paid === null || !r || owed === null || !lentAt || lentEgp === null) return null;
  if (paid === ZERO || r.n === ZERO) return null;

  const settling = times(owed, r);
  if (owed === ZERO || paid > settling) return { refused: 'LENDER_REPAYMENT_EXCEEDS_OWED' };

  if (paid === settling) {
    // Pays it off: at the rate it was lent at, it takes whatever is left of what they paid.
    let before = ZERO;
    for (const x of debt.repayments) {
      if (x.reversedAt) continue;
      const at = piastres(x.clearedAtOrderRateEgp);
      if (at === null) return null;
      before += at;
    }
    return { refused: null, cleared: written(owed), owedAfter: written(ZERO), exchangeDiffEgp: written(paid - (lentEgp - before)) };
  }

  const cleared = (paid * r.d) / r.n;
  if (cleared === ZERO) return { refused: 'LENDER_REPAYMENT_CLEARS_NOTHING' };
  return {
    refused: null,
    cleared: written(cleared),
    owedAfter: written(owed - cleared),
    exchangeDiffEgp: written(paid - times(cleared, lentAt)),
  };
}
