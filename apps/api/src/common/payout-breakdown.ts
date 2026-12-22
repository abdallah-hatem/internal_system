// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';
import { SAMPLES_WRITTEN_OFF_CATEGORY } from './samples';
import { DAMAGED_IN_STORAGE_CATEGORY } from './stock-damage';
import {
  operatingExpenseEgp,
  otherIncomeEgp,
  recoveredEgp,
} from './ledger-categories';
import { PROFIT_DRAWN_COMPONENT, owedAfterPayout } from './profit-draws';
import { CAPITAL_TAKEN_EARLY_COMPONENT } from './capital-back-early';
import { REMAINDER_OWED_COMPONENT, leftInFromPayout } from './cycle-remainder';

/**
 * A payout explains itself (§8, owner 2026-10-11; built L7).
 *
 * The settlement screen showed one "Expenses" figure, and a partner reading
 * his payout could not see what went into it. Here the same figures the
 * settlement subtracts are kept line by line, and each participant's payout is
 * laid out from the settlement's own lines: nothing is recomputed beside it, so
 * the explanation cannot disagree with what was paid (rule 11).
 */

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
const ZERO = D(0);
const fixed = (v: Prisma.Decimal) => v.toFixed(2);

/**
 * One line of a cycle's costs, as it takes from the cycle's profit: a cost is
 * positive, a gain (a refund, other income, the dirham falling) negative.
 *
 * - `charge`: a ledger entry charged to the cycle, by category (extra freight,
 *   customs, any other cycle-charged category), net of reversals.
 * - `loss`: goods lost on the way (§2); with a category, samples written off
 *   (`samples_written_off`) or goods damaged in storage (`damaged_in_storage`).
 * - `exchange`: repaying friends at a moved rate (§18).
 * - `recovery`: money a supplier or shipper gave back (§6).
 * - `otherIncome`: other income credited to the cycle (§9).
 * - `shared`: history — its part of the running costs, by category, where its
 *   settlement took one while they were shared to cycles (§8, 2026-11-08 to
 *   2026-12-22). A cost with no cycle is the partners' now.
 * - `carriedOut` / `carriedIn`: part of one of the lines above that leftovers
 *   moved to another cycle took with them (§8, owner 2026-12-01) — negative
 *   on the giving cycle ("carried to B"), positive on the taking one
 *   ("carried from A"). `of` is the line's own kind, `cycle` the other cycle.
 */
export type OwnCostKind =
  'charge' | 'loss' | 'exchange' | 'recovery' | 'otherIncome' | 'shared';

export interface CycleCostLine {
  kind: OwnCostKind | 'carriedOut' | 'carriedIn';
  category: string | null;
  amountEgp: string;
  /** For a carried line: the kind of the line it is part of. */
  of?: OwnCostKind;
  /** For a carried line: the cycle it went to or came from. */
  cycle?: { id: string; code: string };
}

type Row = {
  direction: string;
  category: string;
  amount: Prisma.Decimal.Value;
  reversalOfId?: string | null;
};

function byCategory(
  rows: Row[],
  kind: CycleCostLine['kind'],
  signed: (r: Row) => Prisma.Decimal,
): CycleCostLine[] {
  const totals = new Map<string, Prisma.Decimal>();
  for (const r of rows) {
    totals.set(r.category, (totals.get(r.category) ?? ZERO).add(signed(r)));
  }
  return [...totals.entries()]
    .filter(([, v]) => !v.isZero())
    .map(([category, v]) => ({ kind, category, amountEgp: fixed(v) }));
}

/**
 * The settlement's expenses, line by line, from the very rows and figures the
 * projection subtracts — through the same signed readings (rule 11). The
 * lines add up to the expenses exactly (`sumCostLines`).
 */
export function cycleCostLines(input: {
  expenseRows: Row[];
  recoveryRows: Row[];
  otherIncomeRows: Row[];
  lossesEgp: Prisma.Decimal;
  /** Samples the shops kept or lost (§4, samples at shops): its own line. */
  samplesWrittenOffEgp?: Prisma.Decimal;
  /** Goods damaged in storage (§3, 2026-11-28): its own line, "Damaged in storage". */
  damagedInStorageEgp?: Prisma.Decimal;
  exchangeDifferenceEgp: Prisma.Decimal;
  /** Running costs its settlement took, by category (§8; history). */
  sharedByCategory?: Map<string, Prisma.Decimal>;
  /** Costs carried out with leftovers, or in with them (§8, 2026-12-01). */
  carried?: CycleCostLine[];
}): CycleCostLine[] {
  const lines: CycleCostLine[] = [
    ...byCategory(input.expenseRows, 'charge', operatingExpenseEgp),
  ];
  if (!input.lossesEgp.isZero()) {
    lines.push({
      kind: 'loss',
      category: null,
      amountEgp: fixed(input.lossesEgp),
    });
  }
  for (const [category, amount] of input.sharedByCategory ?? []) {
    if (amount.isZero()) continue;
    lines.push({ kind: 'shared', category, amountEgp: fixed(amount) });
  }
  if (input.samplesWrittenOffEgp && !input.samplesWrittenOffEgp.isZero()) {
    lines.push({
      kind: 'loss',
      category: SAMPLES_WRITTEN_OFF_CATEGORY,
      amountEgp: fixed(input.samplesWrittenOffEgp),
    });
  }
  if (input.damagedInStorageEgp && !input.damagedInStorageEgp.isZero()) {
    lines.push({
      kind: 'loss',
      category: DAMAGED_IN_STORAGE_CATEGORY,
      amountEgp: fixed(input.damagedInStorageEgp),
    });
  }
  if (!input.exchangeDifferenceEgp.isZero()) {
    lines.push({
      kind: 'exchange',
      category: null,
      amountEgp: fixed(input.exchangeDifferenceEgp),
    });
  }
  lines.push(
    ...byCategory(input.recoveryRows, 'recovery', (r) => recoveredEgp(r).neg()),
    ...byCategory(input.otherIncomeRows, 'otherIncome', (r) =>
      otherIncomeEgp(r).neg(),
    ),
    ...(input.carried ?? []),
  );
  return lines;
}

export function sumCostLines(lines: CycleCostLine[]): Prisma.Decimal {
  return lines.reduce((s, l) => s.add(l.amountEgp), ZERO);
}

/** What the settlement stores beside its figures (`Settlement.costBreakdown`). */
export interface StoredCostBreakdown {
  costs: CycleCostLine[];
}

export function isStoredCostBreakdown(v: unknown): v is StoredCostBreakdown {
  return (
    typeof v === 'object' &&
    v !== null &&
    Array.isArray((v as { costs?: unknown }).costs)
  );
}

export interface ParticipantPayout {
  participantId: string;
  type: string;
  /** His share of the cycle's profit, in percent; null when there is no profit to share. */
  sharePct: string | null;
  /** His share of the cycle's profit, before any fee. */
  profitShareEgp: string;
  /** The fee taken from an investor's share (negative), zero otherwise. */
  investorFeeEgp: string;
  /** Investors' fees passed to this core partner. */
  feeReceivedEgp: string;
  capitalBackEgp: string;
  /** His share of the running costs taken from this payout (negative). */
  runningCostsEgp: string;
  runningCostsFrom: string | null;
  runningCostsTo: string | null;
  /**
   * `charged` (paid out and taken), `projected` (what paying now would take),
   * `released` (taken, then put back when the settlement was reversed), or
   * `none`.
   */
  runningCostsStatus: 'charged' | 'projected' | 'released' | 'none';
  /**
   * Profit he took before settlement, and anything he still owed from an
   * earlier payout (§8, 2026-11-08), taken off this payout (negative).
   */
  profitDrawnEgp: string;
  /**
   * Capital he took back before settlement (§8, 2026-11-08), taken off his
   * capital back (negative).
   */
  capitalTakenEarlyEgp: string;
  /**
   * What his draws came to beyond this payout: owed, and taken off his next
   * payout instead (`owedAfterPayout`). Zero when the payout covers them.
   */
  owedEgp: string;
  /** What he is (or was, or would be) paid: the sum of the lines above, plus what is owed. */
  paidEgp: string;
  /**
   * Paid out and taken off the cycle before it settled (§8, 2026-11-27): the
   * day, and what he was handed then. His lines are frozen at that payout, so
   * this settlement pays him nothing more.
   */
  exitedOn: string | null;
  exitPaidEgp: string | null;
  /**
   * On a remainder's settlement (§8, 2026-12-01): his capital share that never
   * arrived, taken off this payout (negative). Zero otherwise.
   */
  remainderOwedEgp: string;
  /**
   * On the parent of a remainder (§8, 2026-12-01): his capital share of it
   * left in out of this payout (negative) — `left` once paid, `projected`
   * ("if paid today") before; `none` when he has no share there.
   */
  leftInRemainderEgp: string;
  leftInRemainderStatus: 'left' | 'projected' | 'none';
  /** Of his share, what this payout cannot cover: still owed into the remainder. */
  stillOwedIntoRemainderEgp: string;
  /** What he is handed: paid less what stays in the remainder. */
  handedEgp: string;
}

export interface PayoutBreakdown {
  revenueEgp: string;
  cogsEgp: string;
  /** Null for a settlement calculated before costs were kept line by line. */
  costs: CycleCostLine[] | null;
  expensesEgp: string;
  cycleProfitEgp: string;
  /** Leftovers moved to another cycle at cost (§8, L5): shown, not a cost. */
  leftoversMovedEgp: string;
  /** The remainder this settlement's payouts fund (§8, 2026-12-01), or null. */
  remainderCode: string | null;
  participants: ParticipantPayout[];
}

/** A remainder's seat for each of the parent's participants (§8, 2026-12-01). */
export interface RemainderSeats {
  code: string;
  /** By the parent's participant id. */
  seats: Map<
    string,
    {
      /** His capital share still to come (before the payout). */
      toComeEgp: Prisma.Decimal;
      /** What the payout left in, once paid; null before. */
      leftInEgp: Prisma.Decimal | null;
    }
  >;
}

type SettlementLineIn = {
  participantId: string;
  component: string;
  amount: Prisma.Decimal.Value;
  participant: {
    participantType: string;
    // Paid out and taken off the cycle before it settled (§8, 2026-11-27).
    exitedOn?: Date | null;
    exitPaidEgp?: Prisma.Decimal.Value | null;
  };
};

/**
 * Lay a settlement out line by line.
 *
 * `runningCosts`: per participant, what this settlement's running-cost charges
 * come to and the days they cover — the charges it took (paid), or what paying
 * now would take (draft, approved).
 */
export function buildPayoutBreakdown(input: {
  settlement: {
    status: string;
    revenueEgp: Prisma.Decimal.Value | null;
    cogsEgp: Prisma.Decimal.Value | null;
    expensesEgp: Prisma.Decimal.Value | null;
    grossProfitEgp: Prisma.Decimal.Value | null;
    costBreakdown: unknown;
  };
  lines: SettlementLineIn[];
  runningCosts: Map<
    string,
    { amountEgp: Prisma.Decimal; from: string | null; to: string | null }
  >;
  leftoversMovedEgp: Prisma.Decimal;
  /** The remainder these payouts fund (§8, 2026-12-01); absent or null: none. */
  remainder?: RemainderSeats | null;
}): PayoutBreakdown {
  const s = input.settlement;
  const profit = D(s.grossProfitEgp);
  const open = s.status === 'DRAFT' || s.status === 'APPROVED';

  const byParticipant = new Map<string, SettlementLineIn[]>();
  for (const l of input.lines) {
    byParticipant.set(l.participantId, [
      ...(byParticipant.get(l.participantId) ?? []),
      l,
    ]);
  }

  const participants = [...byParticipant.entries()].map(
    ([participantId, group]): ParticipantPayout => {
      const pick = (c: string) =>
        group
          .filter((l) => l.component === c)
          .reduce((sum, l) => sum.add(D(l.amount)), ZERO);
      const net = pick('PROFIT_SHARE');
      // The INVESTOR_FEE line is the fee, negative, already inside PROFIT_SHARE.
      const fee = pick('INVESTOR_FEE');
      const gross = net.sub(fee);
      const received = pick('INVESTOR_FEE_RECEIVED');
      const capital = pick('CAPITAL_RETURN');
      const stored = pick('RUNNING_COSTS');
      const drawn = pick(PROFIT_DRAWN_COMPONENT);
      const capitalEarly = pick(CAPITAL_TAKEN_EARLY_COMPONENT);
      const remainderOwed = pick(REMAINDER_OWED_COMPONENT);
      const rc = input.runningCosts.get(participantId);

      let running = stored;
      let status: ParticipantPayout['runningCostsStatus'] = 'none';
      if (open) {
        running = rc ? rc.amountEgp.neg() : ZERO;
        if (!running.isZero()) status = 'projected';
      } else if (!stored.isZero()) {
        status = s.status === 'REVERSED' ? 'released' : 'charged';
      }

      // The same reading Mark paid makes of a payout his draws exceed.
      const payable = gross
        .add(fee)
        .add(received)
        .add(capital)
        .add(running)
        .add(drawn)
        .add(capitalEarly)
        .add(remainderOwed);
      const owed = owedAfterPayout(payable, drawn.add(capitalEarly).neg());
      const paid = payable.add(owed);

      // His capital share of the remainder these payouts fund: left in once
      // paid, or what paying now would leave in (Mark paid's own reading).
      const seat = input.remainder?.seats.get(participantId);
      const inRemainder = seat
        ? (seat.leftInEgp ?? leftInFromPayout(paid, seat.toComeEgp))
        : ZERO;
      const stillOwed = seat
        ? seat.leftInEgp === null
          ? seat.toComeEgp.sub(inRemainder)
          : seat.toComeEgp
        : ZERO;

      return {
        participantId,
        type: group[0].participant.participantType,
        sharePct: profit.isZero()
          ? null
          : gross.div(profit).mul(100).toFixed(2),
        profitShareEgp: fixed(gross),
        investorFeeEgp: fixed(fee),
        feeReceivedEgp: fixed(received),
        capitalBackEgp: fixed(capital),
        runningCostsEgp: fixed(running),
        runningCostsFrom: status === 'none' ? null : (rc?.from ?? null),
        runningCostsTo: status === 'none' ? null : (rc?.to ?? null),
        runningCostsStatus: status,
        profitDrawnEgp: fixed(drawn),
        capitalTakenEarlyEgp: fixed(capitalEarly),
        owedEgp: fixed(owed),
        paidEgp: fixed(paid),
        remainderOwedEgp: fixed(remainderOwed),
        leftInRemainderEgp: fixed(inRemainder.neg()),
        leftInRemainderStatus: !seat
          ? 'none'
          : seat.leftInEgp === null
            ? 'projected'
            : 'left',
        stillOwedIntoRemainderEgp: fixed(stillOwed),
        handedEgp: fixed(paid.sub(inRemainder)),
        exitedOn: group[0].participant.exitedOn
          ? group[0].participant.exitedOn.toISOString().slice(0, 10)
          : null,
        exitPaidEgp: group[0].participant.exitedOn
          ? fixed(D(group[0].participant.exitPaidEgp ?? 0))
          : null,
      };
    },
  );

  return {
    revenueEgp: fixed(D(s.revenueEgp)),
    cogsEgp: fixed(D(s.cogsEgp)),
    costs: isStoredCostBreakdown(s.costBreakdown)
      ? s.costBreakdown.costs
      : null,
    expensesEgp: fixed(D(s.expensesEgp)),
    cycleProfitEgp: fixed(profit),
    leftoversMovedEgp: fixed(input.leftoversMovedEgp),
    remainderCode: input.remainder?.code ?? null,
    participants,
  };
}
