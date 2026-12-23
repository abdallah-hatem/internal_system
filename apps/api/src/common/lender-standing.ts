// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money must not become a float
import { Prisma } from '@prisma/client';
import type { InstalmentState } from './instalment-schedule';

/**
 * Where things stand with a friend, as their card and their page say it
 * (BUSINESS_LOGIC §18, 2026-12-24): how much was repaid, what is late, what
 * comes next. Read from the financings' own views, so it can never say a debt
 * the page itself does not list.
 *
 * Pure — no Nest, no Prisma client. Pounds at today's rate are the caller's to
 * add (`lenders-owed.ts`).
 */

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = D(0);

export interface CurrencyAmount {
  currency: string;
  amount: string;
}

/** The parts of a financing's view this reads. */
export interface StandingView {
  removedAt: Date | null;
  currency: string;
  amount: string;
  amountEgp: string;
  owed: string;
  repaid: string;
  paidEgp: string;
  exchangeDiffEgp: string;
  repayments: readonly {
    paidOn: string;
    reversedAt: Date | null;
    clearedAtOrderRateEgp: string;
  }[];
  plan: {
    instalments: readonly {
      dueOn: string;
      outstanding: string;
      state: InstalmentState;
    }[];
  } | null;
}

/**
 * How much of a debt is repaid, a whole percent. Never 100 while anything is
 * owed, and never 0 once something was repaid: a card that says "100%" beside
 * a debt, or "0%" beside a repayment, is telling two stories.
 */
export function repaidPercent(
  lent: Prisma.Decimal.Value,
  repaid: Prisma.Decimal.Value,
): number {
  const of = D(lent);
  const back = D(repaid);
  if (of.lte(0) || back.lte(0)) return 0;
  if (back.gte(of)) return 100;
  const p = back.mul(100).div(of).toDecimalPlaces(0).toNumber();
  return Math.min(99, Math.max(1, p));
}

/** Amounts added up per currency, zero ones left out, in currency order. */
export function perCurrency(
  parts: readonly { currency: string; amount: Prisma.Decimal.Value }[],
): CurrencyAmount[] {
  const by = new Map<string, Prisma.Decimal>();
  for (const p of parts) {
    by.set(p.currency, (by.get(p.currency) ?? ZERO).add(p.amount));
  }
  return [...by]
    .filter(([, amount]) => amount.gt(0))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amount: amount.toFixed(2) }));
}

/** What to pay next: the earliest day anything is due, and all due that day. */
export interface NextDue {
  dueOn: string;
  amounts: CurrencyAmount[];
}

function earliest(
  due: readonly { dueOn: string; currency: string; amount: string }[],
): NextDue | null {
  if (due.length === 0) return null;
  const dueOn = due.reduce((d, x) => (x.dueOn < d ? x.dueOn : d), due[0].dueOn);
  return { dueOn, amounts: perCurrency(due.filter((x) => x.dueOn === dueOn)) };
}

/**
 * `views` may be one friend's or everybody's: the Lenders page's three figures
 * are this same reading over all of them.
 */
export function lenderStanding(views: readonly StandingView[]) {
  const standing = views.filter((v) => v.removedAt === null);
  // A plan stops mattering the moment its debt is gone.
  const open = standing.filter((v) => D(v.owed).gt(0));
  const lines = open.flatMap((v) =>
    (v.plan?.instalments ?? []).map((i) => ({
      state: i.state,
      dueOn: i.dueOn,
      currency: v.currency,
      amount: i.outstanding,
    })),
  );
  const late = lines.filter((l) => l.state === 'OVERDUE');
  const coming = lines.filter(
    (l) => l.state === 'DUE' || l.state === 'UPCOMING',
  );
  const repaidOn = standing
    .flatMap((v) => v.repayments)
    .filter((r) => r.reversedAt === null)
    .map((r) => r.paidOn)
    .sort();

  // In one currency the share is of that currency, which is what is written
  // beside it. In several there is no common unit but pounds, each debt at the
  // rate of the day it was made (GUESS, §18).
  const single = new Set(standing.map((v) => v.currency)).size <= 1;
  const sum = (of: (v: StandingView) => Prisma.Decimal.Value) =>
    standing.reduce((s, v) => s.add(of(v)), ZERO);
  const lent = sum((v) => (single ? v.amount : v.amountEgp));
  const back = sum((v) =>
    single
      ? v.repaid
      : v.repayments
          .filter((r) => r.reversedAt === null)
          .reduce((s, r) => s.add(r.clearedAtOrderRateEgp), ZERO),
  );

  return {
    /** Null when they never paid for anything: there is no share of nothing. */
    repaidPercent: standing.length === 0 ? null : repaidPercent(lent, back),
    repaid: perCurrency(
      standing.map((v) => ({ currency: v.currency, amount: v.repaid })),
    ),
    /** The pounds that repaid it. */
    repaidEgp: sum((v) => v.paidEgp).toFixed(2),
    /** Positive: repaying cost more than the debt was worth when it was made. */
    exchangeDiffEgp: sum((v) => v.exchangeDiffEgp).toFixed(2),
    lastRepaidOn: repaidOn.at(-1) ?? null,
    overdueAmounts: perCurrency(late),
    overdueSince: late.length
      ? late.reduce((d, l) => (l.dueOn < d ? l.dueOn : d), late[0].dueOn)
      : null,
    nextDue: earliest(coming),
  };
}
