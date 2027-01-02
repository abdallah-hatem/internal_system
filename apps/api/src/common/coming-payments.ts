// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import type { BillEvery } from './recurring-bills';

/** One payment still to make (BUSINESS_LOGIC §12 "Coming payments", owner 2027-01-01). */
export interface ComingRow {
  kind:
    'SUPPLIER' | 'SHIPPING' | 'HANDOVER' | 'LENDER' | 'BILL' | 'ONWARD_FREIGHT';
  id: string;
  name?: string;
  cycle?: { id: string; code: string } | null;
  /** In `currency`, two decimals. */
  amount: string;
  currency: string;
  /** The day it is to be paid, when one was agreed. */
  dueOn?: string;
  late?: boolean;
  /** A bill whose notice has started: something to act on. */
  due?: boolean;
  /** A bill's own: how often it comes, and what it is an expense for. */
  every?: BillEvery;
  category?: string;
  /** Worked out, not entered: no total counts it as owed. */
  estimate?: boolean;
  pieces?: number;
  /** A handover's number on its trip. */
  number?: number;
  lenderId?: string;
}

const rank = (r: ComingRow) => (r.estimate ? 3 : r.late ? 0 : r.dueOn ? 1 : 2);

/** Late first, then by their day, then what has no day by its cycle and name, and guesses last. */
export function sortComing(rows: readonly ComingRow[]): ComingRow[] {
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.dueOn ?? '').localeCompare(b.dueOn ?? '') ||
      (a.cycle?.code ?? '').localeCompare(b.cycle?.code ?? '') ||
      (a.name ?? '').localeCompare(b.name ?? '') ||
      (a.number ?? 0) - (b.number ?? 0) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * What is owed and what is only expected, apart, in pounds at today's rates,
 * beside what the partners' accounts hold. A currency with no rate is in
 * neither sum, and `missingRate` says so rather than counting it as nothing.
 * The customers' down payments (§7c) are cash we hold that is still theirs, so
 * they stand apart: what would be left with them is its own figure.
 */
export function sumComing(
  rows: readonly ComingRow[],
  rates: ReadonlyMap<string, Prisma.Decimal>,
  accountsEgp: Prisma.Decimal,
  downPaymentsEgp: Prisma.Decimal,
) {
  let owed = new Prisma.Decimal(0);
  let expected = new Prisma.Decimal(0);
  let missingRate = false;
  for (const r of rows) {
    const rate = rates.get(r.currency);
    if (!rate) {
      missingRate = true;
      continue;
    }
    const egp = new Prisma.Decimal(r.amount)
      .mul(rate)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (r.estimate) expected = expected.add(egp);
    else owed = owed.add(egp);
  }
  const after = accountsEgp.sub(owed).sub(expected);
  return {
    owedEgp: owed.toFixed(2),
    expectedEgp: expected.toFixed(2),
    accountsEgp: accountsEgp.toFixed(2),
    /** What the accounts hold once all of it is paid; below zero, what is short. */
    afterEgp: after.toFixed(2),
    downPaymentsEgp: downPaymentsEgp.toFixed(2),
    /** The same, if the customers' money is used as well. */
    afterWithDownPaymentsEgp: after.add(downPaymentsEgp).toFixed(2),
    missingRate,
  };
}
