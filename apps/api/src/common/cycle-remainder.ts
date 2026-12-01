// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';
import { badRequest } from './api-error';
import { movedCostEgp, piastres } from './carried-costs';
import {
  distributeCycleProfit,
  type ParticipantInput,
} from '../modules/settlements/settlement-math';

/**
 * A cycle's remainder (BUSINESS_LOGIC §8 — owner 2026-12-01: "lets say we
 * finished 90% of cycle 1 we want to settle to take money but there is still
 * another 10%, and its slow … so i move to a smaller section just so I can
 * clear the big cycle"). The rules, written once: the service that keeps the
 * rest open, the settlement's Mark paid and reversal, and the cycle page read
 * these (CLAUDE.md §11).
 *
 * A remainder is a cycle row (`kind REMAINDER`, `parentCycleId`), so every
 * path that is scoped to a cycle — expenses, sales, samples, settlement,
 * running costs, stock — works on it unchanged. It is never listed as a cycle
 * of its own: its parent's row carries it.
 *
 * Pure: no reads.
 */

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
const ZERO = new Prisma.Decimal(0);

/** The code a remainder takes: its parent's, plus " · R" (spec 1). */
export const REMAINDER_CODE_SUFFIX = ' · R';

export function remainderCode(parentCode: string) {
  return `${parentCode}${REMAINDER_CODE_SUFFIX}`;
}

/** A remainder undone (Undo keep open) is CANCELLED: it is gone everywhere. */
export const OPEN_REMAINDER = {
  kind: 'REMAINDER',
  status: { not: 'CANCELLED' },
} as const satisfies Prisma.ImportCycleWhereInput;

/**
 * A main cycle whose remainder is still selling (review of PR #26): the Cycles
 * list's Selling filter lists it, whatever its own status — its tail is on the
 * shelf.
 */
export const PARENT_OF_SELLING_REMAINDER = {
  kind: 'MAIN',
  remainders: { some: { kind: 'REMAINDER', status: 'SELLING' } },
} as const satisfies Prisma.ImportCycleWhereInput;

/**
 * A main cycle whose remainder is not yet closed or undone: the dashboard
 * counts it among the active cycles while its own status is Closed.
 */
export const PARENT_OF_ACTIVE_REMAINDER = {
  kind: 'MAIN',
  remainders: {
    some: { kind: 'REMAINDER', status: { notIn: ['CLOSED', 'CANCELLED'] } },
  },
} as const satisfies Prisma.ImportCycleWhereInput;

/** What a parent's row and page say of its remainder. */
export const REMAINDER_TAG_SELECT = {
  id: true,
  code: true,
  status: true,
  settlements: { select: { status: true } },
} as const satisfies Prisma.ImportCycleSelect;

/**
 * A remainder as its parent's row shows it (spec 2, 11; decision 8): "Remainder
 * open", or "Remainder settled" once its own settlement is paid.
 */
export function remainderTag(r: {
  id: string;
  code: string;
  status: string;
  settlements: { status: string }[];
}) {
  return {
    id: r.id,
    code: r.code,
    status: r.status,
    state: r.settlements.some((s) => s.status === 'PAID')
      ? ('SETTLED' as const)
      : ('OPEN' as const),
  };
}

/**
 * Why `parent` cannot keep its rest open now, or null (spec 14; decisions
 * 2026-12-01). In this order: a remainder is never the parent of another
 * (GUESS); an approved or paid split is agreed (`REMAINDER_PARENT_LOCKED`); only
 * a cycle that is selling (`REMAINDER_PARENT_NOT_SELLING`); one open remainder
 * at a time (`REMAINDER_ALREADY_OPEN`).
 */
export function remainderCreateRefusal(input: {
  parent: { code: string; status: string; kind: string };
  /** Statuses of the parent's settlements. */
  settlements: { status: string }[];
  /** The parent's remainders that are not undone. */
  openRemainders: number;
}) {
  const { parent } = input;
  if (parent.kind === 'REMAINDER') {
    return badRequest(
      'REMAINDER_OF_REMAINDER',
      `${parent.code} is already a remainder; it cannot keep a rest of its own open.`,
      { cycle: parent.code },
    );
  }
  if (input.settlements.some((s) => ['APPROVED', 'PAID'].includes(s.status))) {
    return remainderLockedRefusal(parent.code);
  }
  if (parent.status !== 'SELLING') {
    return badRequest(
      'REMAINDER_PARENT_NOT_SELLING',
      `Cycle ${parent.code} is ${parent.status}. The rest can be kept open only from a cycle that is selling.`,
      { cycle: parent.code, status: parent.status },
    );
  }
  if (input.openRemainders > 0) {
    return badRequest(
      'REMAINDER_ALREADY_OPEN',
      `Cycle ${parent.code} already has a remainder open.`,
      { cycle: parent.code },
    );
  }
  return null;
}

/** The parent's split is agreed: nothing may change what it holds (spec 14, 15). */
export function remainderLockedRefusal(parentCode: string) {
  return badRequest(
    'REMAINDER_PARENT_LOCKED',
    `Cycle ${parentCode}'s settlement is approved or paid, so what it holds can no longer change. Reverse the settlement first.`,
    { cycle: parentCode },
  );
}

/**
 * No investor exit while a remainder is open on the cycle, nor on a
 * remainder (decision 2026-12-01): `code` is the remainder's.
 */
export function exitRemainderOpenRefusal(code: string) {
  return badRequest(
    'EXIT_REMAINDER_OPEN',
    `${code} is open as a remainder; an investor cannot be paid out and removed while it is. Settle it, or undo keep open, first.`,
    { cycle: code },
  );
}

/** Nothing on the shelf and nothing at shops chosen (spec 14). */
export function remainderNothingLeftRefusal(parentCode: string) {
  return badRequest(
    'REMAINDER_NOTHING_LEFT',
    `Nothing of ${parentCode} is chosen to keep open: no units on the shelf and none at shops.`,
    { cycle: parentCode },
  );
}

/**
 * A remainder is settled only after its parent is paid (decision 2026-12-01,
 * GUESS): until then its capital is still inside the parent's payout, and
 * settling would hand back capital nobody has put in yet.
 */
export function remainderParentNotPaidRefusal(
  code: string,
  parentCode: string,
) {
  return badRequest(
    'REMAINDER_PARENT_NOT_PAID',
    `${code} is settled after ${parentCode}'s settlement is paid: its capital comes from that payout.`,
    { cycle: code, parent: parentCode },
  );
}

/**
 * A record on a remainder dated before it was kept open (decision 2026-12-01:
 * "Expenses or sales on the remainder dated before it was created: refused"):
 * it did not exist that day. `day` is a Cairo day, YYYY-MM-DD. Null when fine,
 * or when the cycle is not a remainder.
 */
export function remainderDateRefusal(
  cycle: { kind?: string | null; code: string; startedOn: Date | null },
  day: string,
) {
  // The day it was kept open is its `startedOn` — the one field the page
  // shows and this guard reads (review of PR #26).
  if (cycle.kind !== 'REMAINDER' || !cycle.startedOn) return null;
  const opened = cycle.startedOn.toISOString().slice(0, 10);
  if (day >= opened) return null;
  return badRequest(
    'REMAINDER_DATE_BEFORE',
    `${cycle.code} was kept open on ${opened}; nothing on it can be dated ${day}, before it existed.`,
    { cycle: cycle.code, opened, day },
  );
}

/** What has happened on a remainder since it was kept open (spec 15, 16). */
export type RemainderActivity =
  'sale' | 'expense' | 'settlement' | 'draw' | 'contribution' | 'stock';

export function remainderActivityRefusal(
  code: string,
  what: RemainderActivity,
) {
  return badRequest(
    'REMAINDER_HAS_ACTIVITY',
    `Something has happened on ${code} since it was kept open (${what}); it can no longer be undone or have its capital taken back. Settle it instead.`,
    { cycle: code, what },
  );
}

/**
 * What a remainder keeps open (spec 7): the goods at landed cost, rounded to the
 * piastre ONCE from the exact sum of qty × unit cost (never a sum of rounded
 * lines, never left unrounded), plus the costs carried — already whole
 * piastres. The one figure the capital shown, the shares, the kept-open page
 * and check 14.3 all read (2026-12-01: 16,904.8679 + 1,214.88 shares summed to
 * 18,119.74 against a capital of 18,119.75).
 */
export function remainderCapitalEgp(
  moved: { qty: Prisma.Decimal.Value; unitCostEgp: Prisma.Decimal.Value }[],
  carriedEgp: Prisma.Decimal.Value,
) {
  return movedCostEgp(moved).add(piastres(D(carriedEgp)));
}

/**
 * Each participant's capital share of the remainder (spec 7; decision
 * 2026-12-01: "the SAME rounding rule the parent's profit distribution uses —
 * one function, no second sum"): the parent's own split
 * (`distributeCycleProfit`) applied to the capital, among the participants
 * still on the parent — an exited investor (§8, 2026-11-27) is given nothing
 * and takes no part; the others' shares are renormalised exactly as the
 * parent's profit is among them. To the piastre, the last takes the residual.
 *
 * Returns the participants who take a share, in the parent's order.
 */
export function remainderCapitalShares(
  parent: ParticipantInput[],
  capitalEgp: Prisma.Decimal.Value,
): { participantId: string; shareEgp: Prisma.Decimal }[] {
  // To the piastre first, so the shares add up to the capital shown.
  const capital = piastres(D(capitalEgp));
  // An exited investor's frozen share is of the parent's profit; here he has
  // none at all, so the whole capital goes to those still on.
  const inputs = parent.map((p) =>
    p.exited
      ? {
          ...p,
          exited: {
            ...p.exited,
            grossProfit: ZERO,
            investorFee: ZERO,
            netProfit: ZERO,
          },
        }
      : p,
  );
  const { lines } = distributeCycleProfit(inputs, capital);
  return lines
    .filter((_, i) => !parent[i].exited)
    .map((l) => ({ participantId: l.participantId, shareEgp: l.grossProfit }));
}

/**
 * What a participant's payout on the parent leaves in the remainder (spec 8):
 * his capital share still to come, never more than the payout, never below
 * zero. A payout his draws took to nothing leaves nothing; the rest stays owed.
 */
export function leftInFromPayout(
  payout: Prisma.Decimal.Value,
  stillToCome: Prisma.Decimal.Value,
) {
  const p = D(payout);
  const owed = D(stillToCome);
  if (p.lte(0) || owed.lte(0)) return ZERO;
  return Prisma.Decimal.min(p, owed);
}

/** His capital share less what has arrived of it, never below zero. */
export function stillOwedIntoRemainder(
  shareEgp: Prisma.Decimal.Value,
  putInEgp: Prisma.Decimal.Value,
) {
  const owed = D(shareEgp).sub(D(putInEgp));
  return owed.isNegative() ? ZERO : owed;
}

/**
 * The line a remainder's settlement takes off a participant who never put in
 * all his capital share (decision 2026-12-01: "at the remainder's settlement
 * any still-unpaid part comes off his payout"). Negative, like the draws.
 */
export const REMAINDER_OWED_COMPONENT = 'REMAINDER_OWED';
