import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { badRequest } from '../../common/api-error';
const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

/** Money is carried at 2dp; shares at 4dp. */
const money = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export type ParticipantType = 'CORE_PARTNER' | 'TEMP_INVESTOR';

export interface ParticipantInput {
  id: string;
  type: ParticipantType;
  contribution: Prisma.Decimal;
  /** Agreed profit percentage (0-100) overriding the contribution split. */
  customProfitPct: Prisma.Decimal | null;
  /** Percentage of this investor's own profit taken as a fee (0-100). */
  investorFeePct: Prisma.Decimal | null;
  /**
   * A temporary investor paid out and taken off the cycle (§8, owner
   * 2026-11-27): his share as it was frozen at exit. Absent or null for
   * everyone still on the cycle.
   */
  exited?: ExitedShare | null;
}

/** An exited investor's share of the profit, as frozen when he was paid out. */
export interface ExitedShare {
  /** His share before any fee (negative on a loss). */
  grossProfit: Prisma.Decimal;
  /** The fee off it, positive — passes to the core partners like any fee. */
  investorFee: Prisma.Decimal;
  /** gross − fee: the profit he was paid for. */
  netProfit: Prisma.Decimal;
  /** His share of the split at exit, in percent (4dp). */
  sharePct: Prisma.Decimal;
}

/**
 * A cycle's participant rows as the split reads them — the one mapping, for
 * settling (`SettlementsService.project`) and for what a partner may take
 * before then (`common/profit-draws.ts`), so the two cannot split differently
 * (rule 11).
 */
export function participantInputsOf(
  rows: {
    id: string;
    participantType: string;
    contributionAmount: Prisma.Decimal.Value;
    customProfitPct: Prisma.Decimal.Value | null;
    investorFeePct: Prisma.Decimal.Value | null;
    exitedOn?: Date | null;
    exitGrossProfitEgp?: Prisma.Decimal.Value | null;
    exitFeeEgp?: Prisma.Decimal.Value | null;
    exitProfitEgp?: Prisma.Decimal.Value | null;
    exitSharePct?: Prisma.Decimal.Value | null;
  }[],
): ParticipantInput[] {
  return rows.map((p) => ({
    id: p.id,
    type:
      p.participantType === 'TEMP_INVESTOR' ? 'TEMP_INVESTOR' : 'CORE_PARTNER',
    contribution: new Prisma.Decimal(p.contributionAmount),
    // As settling always read them: a stored value (a Decimal) is set.
    customProfitPct: p.customProfitPct
      ? new Prisma.Decimal(p.customProfitPct)
      : null,
    investorFeePct: p.investorFeePct
      ? new Prisma.Decimal(p.investorFeePct)
      : null,
    exited: exitedShareOf(p),
  }));
}

/**
 * A participant row's frozen exit (§8, 2026-11-27), or null while he is on
 * the cycle. The one reading of the exit columns for the split.
 */
export function exitedShareOf(p: {
  exitedOn?: Date | null;
  exitGrossProfitEgp?: Prisma.Decimal.Value | null;
  exitFeeEgp?: Prisma.Decimal.Value | null;
  exitProfitEgp?: Prisma.Decimal.Value | null;
  exitSharePct?: Prisma.Decimal.Value | null;
}): ExitedShare | null {
  if (!p.exitedOn) return null;
  return {
    grossProfit: new Prisma.Decimal(p.exitGrossProfitEgp ?? 0),
    investorFee: new Prisma.Decimal(p.exitFeeEgp ?? 0),
    netProfit: new Prisma.Decimal(p.exitProfitEgp ?? 0),
    sharePct: new Prisma.Decimal(p.exitSharePct ?? 0),
  };
}

export interface SettlementLineResult {
  participantId: string;
  type: ParticipantType;
  /** Percentage of cycle profit allocated to this participant. */
  sharePct: Prisma.Decimal;
  grossProfit: Prisma.Decimal;
  /** Fee taken off this participant's profit (temporary investors only). */
  investorFee: Prisma.Decimal;
  netProfit: Prisma.Decimal;
  capitalReturn: Prisma.Decimal;
  /** Share of investor fees passed to this core partner. */
  feeReceived: Prisma.Decimal;
  payout: Prisma.Decimal;
}

export interface DistributionResult {
  lines: SettlementLineResult[];
  totals: {
    capitalReturned: Prisma.Decimal;
    grossProfit: Prisma.Decimal;
    feesRedistributed: Prisma.Decimal;
    netProfit: Prisma.Decimal;
    payout: Prisma.Decimal;
  };
}

/**
 * Split a cycle's profit across its participants.
 *
 * Profit follows actual contribution unless the partners agreed an explicit
 * split for the cycle. A temporary investor's fee is a percentage of that
 * investor's own allocated profit -- never of their capital -- and it moves to
 * the core partners. Capital return stays a separate component so a settlement
 * shows what is a refund and what is earnings.
 *
 * Rounding: shares are computed at full precision and each line is rounded to
 * 2dp, with the last line absorbing the residual so the parts always re-sum to
 * the total being distributed.
 *
 * An investor who exited (§8, owner 2026-11-27: "kick them both out by giving
 * them their money") keeps the share frozen when he was paid out, whatever the
 * profit does afterwards. What is left — `totalProfit` less every exited
 * share before fees — is split among the participants still on the cycle by
 * their own basis: their contributions, or their agreed percentages
 * renormalised among them (GUESS). His fee, if any, still passes to the core
 * partners. So the lines still re-sum to `totalProfit`.
 */
export function distributeCycleProfit(
  participants: ParticipantInput[],
  totalProfit: Prisma.Decimal,
): DistributionResult {
  if (participants.length === 0) {
    throw badRequest(
      'CYCLE_NO_PARTICIPANTS',
      'Cycle has no participants to settle',
    );
  }

  const shares = resolveLiveShares(participants);
  const isLive = participants.map((p) => !p.exited);
  // What the participants still on the cycle share: the profit less what the
  // exited ones were fixed at (before their fees).
  const toSplit = participants.reduce(
    (left, p) => (p.exited ? left.sub(p.exited.grossProfit) : left),
    totalProfit,
  );

  // --- Gross profit per participant, residual to the last line -------------
  // The last line with a share, so the piastres rounding leaves over never
  // land on someone the split gives nothing — a participant who put in
  // nothing takes nothing — nor on someone who has exited.
  let residualIdx = participants.length - 1;
  while (
    residualIdx > 0 &&
    (!isLive[residualIdx] || shares[residualIdx].lte(0))
  )
    residualIdx--;
  const amounts = participants.map((p, idx) =>
    p.exited
      ? p.exited.grossProfit
      : idx === residualIdx
        ? ZERO
        : money(toSplit.mul(shares[idx])),
  );
  const allocated = amounts.reduce(
    (s, a, idx) => (isLive[idx] ? s.add(a) : s),
    ZERO,
  );
  const gross = amounts.map((amount, idx) =>
    idx === residualIdx && isLive[idx] ? toSplit.sub(allocated) : amount,
  );

  // --- Investor fees: a share of the investor's profit, only on a gain -----
  // An exited investor's was fixed with his share, and still goes to the
  // core partners.
  const fees = participants.map((p, idx) => {
    if (p.exited) return p.exited.investorFee;
    if (p.type !== 'TEMP_INVESTOR' || !p.investorFeePct) return ZERO;
    if (gross[idx].lte(0)) return ZERO; // no fee is charged against a loss
    return money(gross[idx].mul(p.investorFeePct).div(HUNDRED));
  });

  const feePool = fees.reduce((s, f) => s.add(f), ZERO);

  // --- Fees go to the core partners, split equally -------------------------
  // BRD 19 records equal split as the working assumption; the per-line amounts
  // are stored so a different split can be recorded without changing this code.
  const coreIdx = participants
    .map((p, i) => (p.type === 'CORE_PARTNER' ? i : -1))
    .filter((i) => i >= 0);

  const feeReceived = participants.map(() => ZERO);
  if (feePool.gt(0) && coreIdx.length > 0) {
    let handed = ZERO;
    coreIdx.forEach((pi, n) => {
      const amount =
        n === coreIdx.length - 1
          ? feePool.sub(handed)
          : money(feePool.div(coreIdx.length));
      feeReceived[pi] = amount;
      handed = handed.add(amount);
    });
  }

  const lines: SettlementLineResult[] = participants.map((p, idx) => {
    const netProfit = gross[idx].sub(fees[idx]);
    const capitalReturn = money(p.contribution);
    return {
      participantId: p.id,
      type: p.type,
      sharePct: p.exited
        ? p.exited.sharePct
        : shares[idx].mul(HUNDRED).toDecimalPlaces(4),
      grossProfit: gross[idx],
      investorFee: fees[idx],
      netProfit,
      capitalReturn,
      feeReceived: feeReceived[idx],
      payout: capitalReturn.add(netProfit).add(feeReceived[idx]),
    };
  });

  const sum = (pick: (l: SettlementLineResult) => Prisma.Decimal) =>
    lines.reduce((s, l) => s.add(pick(l)), ZERO);

  return {
    lines,
    totals: {
      capitalReturned: sum((l) => l.capitalReturn),
      grossProfit: sum((l) => l.grossProfit),
      feesRedistributed: feePool,
      netProfit: sum((l) => l.netProfit).add(sum((l) => l.feeReceived)),
      payout: sum((l) => l.payout),
    },
  };
}

/**
 * How `amount` of the cycle's profit lands on each participant: the same
 * split `distributeCycleProfit` makes of the whole profit — by contribution,
 * or the agreed percentages — each line's share before any investor's fee,
 * to the piastre, re-summing to `amount`. The Funding card's exchange line
 * reads each partner's part of the exchange difference here (owner
 * 2026-10-26), because settlement takes it off the profit before splitting
 * it, so this is what it costs each of them.
 *
 * Null when settling would refuse to split at all (`CYCLE_NOT_FUNDED`, a
 * partial or off-100 custom split) — no basis, so no split is shown
 * (CLAUDE.md §10).
 */
export function profitShareOf(
  participants: ParticipantInput[],
  amount: Prisma.Decimal,
): Prisma.Decimal[] | null {
  if (participants.length === 0) return null;
  try {
    return distributeCycleProfit(participants, amount).lines.map(
      (l) => l.grossProfit,
    );
  } catch (e) {
    if (e instanceof BadRequestException) return null;
    throw e;
  }
}

/** One participant's part of an amount of profit, as his payout would pay it. */
export interface ProfitTakeLine {
  /** His share before any fee. */
  grossProfit: Prisma.Decimal;
  /** The fee off it (a temporary investor's only), positive. */
  investorFee: Prisma.Decimal;
  /** His part of the investors' fees (a core partner's only). */
  feeReceived: Prisma.Decimal;
  /** What is his to take: gross − fee + fee received. */
  takeable: Prisma.Decimal;
}

/**
 * How `amount` of the cycle's profit lands on each participant as money he
 * may take before settlement (§8, owner 2026-11-16: an investor takes his
 * profit early too) — `distributeCycleProfit`'s own lines, never a second
 * split (rule 11): an investor's share net of his fee, a core partner's share
 * plus his part of those fees, exactly as the payout's PROFIT_SHARE and
 * INVESTOR_FEE_RECEIVED lines pay them. The lines re-sum to `amount` whenever
 * there is a core partner to receive the fees.
 *
 * Null when settling would refuse to split at all, as `profitShareOf`.
 */
export function profitTakeOf(
  participants: ParticipantInput[],
  amount: Prisma.Decimal,
): ProfitTakeLine[] | null {
  if (participants.length === 0) return null;
  try {
    return distributeCycleProfit(participants, amount).lines.map((l) => ({
      grossProfit: l.grossProfit,
      investorFee: l.investorFee,
      feeReceived: l.feeReceived,
      takeable: l.netProfit.add(l.feeReceived),
    }));
  } catch (e) {
    if (e instanceof BadRequestException) return null;
    throw e;
  }
}

/**
 * What is wrong with an agreed profit split, or null when nothing is (§8).
 * `pcts` is each participant's agreed percentage, null where none is set.
 * The one rule for it — settling (`resolveShares`), the Funding card's split
 * line (`profitSplitView`) and saving a split (`CyclesService.saveSplit`, at
 * save time since 2026-10-27) all ask here, so they cannot disagree
 * (CLAUDE.md §11):
 *
 * - all set, or none: a partial split is `PARTIAL_CUSTOM_SPLIT`;
 * - when set, exactly 100 between them: otherwise `SPLIT_NOT_100`.
 *
 * None set is no problem — profit then follows the contributions.
 */
export function customSplitProblem(
  pcts: (Prisma.Decimal | null)[],
):
  | { code: 'PARTIAL_CUSTOM_SPLIT' }
  | { code: 'SPLIT_NOT_100'; total: string }
  | null {
  const set = pcts.filter((p): p is Prisma.Decimal => p !== null);
  if (set.length === 0) return null;
  if (set.length !== pcts.length) return { code: 'PARTIAL_CUSTOM_SPLIT' };
  const total = set.reduce((s, p) => s.add(p), ZERO);
  if (!total.equals(HUNDRED))
    return { code: 'SPLIT_NOT_100', total: total.toFixed(2) };
  return null;
}

/**
 * Whether an agreed (custom) profit split gives every participant the same
 * share (§8, owner 2026-11-20: "we 4 share everything equally so 25%
 * contribution each"): every participant has a percentage, they add up to
 * 100, there are at least two, and each is within a hundredth of 100 ÷ n —
 * so thirds stored as 33.33 / 33.33 / 33.34 count as equal (GUESS: the
 * largest-remainder rounding the card itself shows). Investors count like
 * anyone else: an agreed split names everybody on the cycle.
 */
export function agreedSplitIsEqual(pcts: (Prisma.Decimal | null)[]): boolean {
  if (pcts.length < 2 || customSplitProblem(pcts) !== null) return false;
  if (pcts.some((p) => p === null)) return false;
  const each = HUNDRED.div(pcts.length);
  return pcts.every((p) => p!.sub(each).abs().lt('0.01'));
}

/** `customSplitProblem`, refused with its code. */
export function assertCustomSplit(pcts: (Prisma.Decimal | null)[]): void {
  const problem = customSplitProblem(pcts);
  if (!problem) return;
  if (problem.code === 'PARTIAL_CUSTOM_SPLIT') {
    throw badRequest(
      'PARTIAL_CUSTOM_SPLIT',
      'A custom profit split must be set for every participant in the cycle, or for none of them',
    );
  }
  throw badRequest(
    'SPLIT_NOT_100',
    `Custom profit percentages must add up to 100 (currently ${problem.total})`,
    { total: problem.total },
  );
}

/**
 * What a cycle's profit would be split on (§8), or `NONE` when settlement
 * would refuse it as `CYCLE_NOT_FUNDED`. The one reading for the split itself
 * and for the cycle page's "Funding not entered yet" note (owner 2026-10-18),
 * so the note shows exactly when settling would be refused (CLAUDE.md §11).
 *
 * - `CUSTOM_SPLIT`: an agreed percentage on any participant (a partial one is
 *   refused separately, as `PARTIAL_CUSTOM_SPLIT`).
 * - `CONTRIBUTIONS`: someone put money in — directly, or as their share of
 *   repaying a friend who paid the supplier (§18, owner 2026-10-19).
 *
 * There was a third, `LENDERS` (2026-10-11 to 2026-10-19): no contributions
 * and a friend paid the whole cost, split equally. The owner replaced it on
 * 2026-10-19 — the partners repay the friend, in whatever shares they agree,
 * and those shares are their contributions — so a cycle a friend paid for
 * with nothing recorded from the partners refuses like any other.
 */
export type ProfitBasis = 'CUSTOM_SPLIT' | 'CONTRIBUTIONS' | 'NONE';

/**
 * A new cycle's profit split: `n` equal shares at the column's four places,
 * the last taking what rounding leaves so they add up to exactly 100 (§8,
 * owner 2026-12-16: "we 4 always take 25% until we say otherwise"). Four
 * partners: 25 each; three: 33.3333 / 33.3333 / 33.3334; one: 100. The one
 * definition — creating a cycle and re-dividing it when a partner joins both
 * read it, and `isDefaultEqualSplit` recognises it (CLAUDE.md §11).
 */
export function equalSplit(n: number): Prisma.Decimal[] {
  if (!Number.isInteger(n) || n < 1) return [];
  const each = HUNDRED.div(n).toDecimalPlaces(4, Prisma.Decimal.ROUND_DOWN);
  const last = HUNDRED.sub(each.mul(n - 1));
  return [...Array.from({ length: n - 1 }, () => each), last];
}

/**
 * Whether a cycle's split is still the default a new cycle starts with (§8,
 * 2026-12-16): only core partners, none exited, and their percentages exactly
 * `equalSplit` of how many they are — in any order, so the row that holds the
 * odd ten-thousandth does not matter. A split anyone changed to something
 * else, or one naming an investor, is an agreed split and is left alone.
 * An equal split entered by hand reads the same, and is treated the same:
 * there is nothing to tell them apart and nothing that should.
 */
export function isDefaultEqualSplit(
  participants: Pick<ParticipantInput, 'type' | 'customProfitPct' | 'exited'>[],
): boolean {
  if (participants.length === 0) return false;
  if (participants.some((p) => p.type !== 'CORE_PARTNER' || p.exited))
    return false;
  if (participants.some((p) => p.customProfitPct === null)) return false;
  const have = participants
    .map((p) => new Prisma.Decimal(p.customProfitPct!))
    .sort((a, b) => a.comparedTo(b));
  const want = equalSplit(participants.length);
  return have.every((v, i) => v.equals(want[i]));
}

export function profitBasisOf(
  participants: Pick<
    ParticipantInput,
    'type' | 'contribution' | 'customProfitPct' | 'exited'
  >[],
): ProfitBasis {
  const total = participants.reduce((s, p) => s.add(p.contribution), ZERO);
  if (participants.some((p) => p.customProfitPct !== null)) {
    // The default equal split is not funding (§8, 2026-12-16). Every new
    // cycle carries it, so letting it settle a cycle nobody put money into
    // would hand out the goods' cost as profit and return nobody's capital
    // — the CYCLE_NOT_FUNDED refusal (CLAUDE.md §10) gone for every cycle.
    // A split the partners agreed (50 / 30 / 20) still settles with nothing
    // entered, as it always has (TC-INV-47).
    if (total.lte(0) && isDefaultEqualSplit(participants)) return 'NONE';
    return 'CUSTOM_SPLIT';
  }
  if (total.gt(0)) return 'CONTRIBUTIONS';
  return 'NONE';
}

/**
 * The profit split as the cycle page reads it (the Funding card, owner
 * 2026-10-26): its basis and each participant's percentage, in the
 * participants' order. A display of `resolveShares`' answer, not a second
 * rule: a custom split shows the agreed percentages as stored (with the
 * refusal settling would give, if any); a split by contribution shows each
 * one's share of the contributions to two places by largest remainder
 * (`percentagesOf`), so the line reads 100 and every row is within a
 * hundredth of its true share (33.33 / 33.33 / 33.34). `NONE` has no
 * percentages: nothing says how it splits.
 */
export function profitSplitView(
  participants: Pick<
    ParticipantInput,
    'type' | 'contribution' | 'customProfitPct' | 'exited'
  >[],
): {
  basis: ProfitBasis;
  /** Every contribution the same (an equal split by construction). */
  equal: boolean;
  problem: 'PARTIAL_CUSTOM_SPLIT' | 'SPLIT_NOT_100' | null;
  pcts: (string | null)[];
} {
  // An exited investor (§8, 2026-11-27) has his share fixed: the others'
  // percentages are of what is left, so they read 100 among themselves and
  // his reads as none.
  if (participants.some((p) => p.exited)) {
    const whole = profitSplitView(
      participants.map((p) => ({ ...p, exited: null })),
    );
    const liveIdx = participants
      .map((p, i) => (p.exited ? -1 : i))
      .filter((i) => i >= 0);
    const of =
      whole.basis === 'CUSTOM_SPLIT'
        ? liveIdx.map((i) => participants[i].customProfitPct ?? ZERO)
        : liveIdx.map((i) => participants[i].contribution);
    const total = of.reduce((s, v) => s.add(v), ZERO);
    const canShow =
      whole.basis !== 'NONE' &&
      whole.problem === null &&
      total.gt(0) &&
      of.every((v) => v.gte(0));
    const live = canShow ? percentagesOf(of) : [];
    const pcts: (string | null)[] = participants.map(() => null);
    liveIdx.forEach((i, n) => {
      pcts[i] = canShow ? live[n].toFixed(2) : null;
    });
    return { ...whole, pcts };
  }
  const basis = profitBasisOf(participants);
  if (basis === 'CUSTOM_SPLIT') {
    const problem =
      customSplitProblem(participants.map((p) => p.customProfitPct))?.code ??
      null;
    return {
      basis,
      equal: false,
      problem,
      // A whole split reads to two places by largest remainder, so the
      // default thirds (33.3333 / 33.3333 / 33.3334) read 33.33 / 33.33 /
      // 33.34 and the line adds up to 100, not 99.99 (2026-12-16). A split
      // with a problem shows as stored, so the reader sees what is wrong.
      pcts:
        problem === null
          ? percentagesOf(
              participants.map((p) => p.customProfitPct ?? ZERO),
            ).map((v) => v.toFixed(2))
          : participants.map((p) =>
              p.customProfitPct === null ? null : p.customProfitPct.toFixed(2),
            ),
    };
  }
  if (basis === 'NONE') {
    return {
      basis,
      equal: false,
      problem: null,
      pcts: participants.map(() => null),
    };
  }
  const rounded = percentagesOf(participants.map((p) => p.contribution));
  return {
    basis,
    equal: participants.every((p) =>
      p.contribution.equals(participants[0].contribution),
    ),
    problem: null,
    pcts: rounded.map((v) => v.toFixed(2)),
  };
}

/**
 * Each value's percentage of their total to two places, summing to exactly
 * 100.00, by largest remainder (owner 2026-10-27: "Each partner's share of
 * the cycle? something looks off"). Every row starts at its share rounded
 * down; the hundredths still missing go one each to the rows that lost the
 * most to rounding down, ties to the later row (as `equalShares` gives the
 * last partner the odd piastre: thirds read 33.33 / 33.33 / 33.34). So a row is never more than
 * a hundredth from its true share, and none absorbs everyone else's rounding:
 * truncating and letting the last row take the rest read Mohammed Setta's
 * 9.9419% on CYC-2026-0001 as 9.96. Display only — the money lines are
 * `distributeCycleProfit`'s.
 *
 * Refuses a total of zero or less: no basis, no percentages (CLAUDE.md §10).
 */
export function percentagesOf(
  values: Prisma.Decimal.Value[],
): Prisma.Decimal[] {
  const vs = values.map((v) => new Prisma.Decimal(v));
  const total = vs.reduce((s, v) => s.add(v), ZERO);
  if (total.lte(0) || vs.some((v) => v.lt(0))) {
    throw new Error('Percentages need a positive total and no negative part');
  }
  // In hundredths of a percent: 10,000 make the whole.
  const exact = vs.map((v) => v.div(total).mul(10_000));
  const floors = exact.map((e) => e.floor());
  let missing = 10_000 - floors.reduce((s, f) => s + f.toNumber(), 0);
  const order = exact
    .map((e, i) => ({ i, rest: e.sub(floors[i]) }))
    .sort((a, b) => b.rest.comparedTo(a.rest) || b.i - a.i);
  for (const { i } of order) {
    if (missing <= 0) break;
    floors[i] = floors[i].add(1);
    missing -= 1;
  }
  return floors.map((f) => f.div(100));
}

/**
 * Each participant's fraction (0-1) of what the participants still on the
 * cycle share; zero for one who exited (§8, 2026-11-27). With nobody exited,
 * exactly `resolveShares`. Otherwise an agreed split must still be whole
 * across everyone (the exited's percentage stays as it was), and the
 * remaining percentages are renormalised among the remaining (GUESS); a split
 * by contribution is taken over the remaining contributions.
 */
function resolveLiveShares(participants: ParticipantInput[]): Prisma.Decimal[] {
  if (!participants.some((p) => p.exited)) return resolveShares(participants);
  const live = participants.filter((p) => !p.exited);
  let liveShares: Prisma.Decimal[];
  if (profitBasisOf(participants) === 'CUSTOM_SPLIT') {
    assertCustomSplit(participants.map((p) => p.customProfitPct));
    const total = live.reduce((s, p) => s.add(p.customProfitPct!), ZERO);
    if (total.lte(0)) throw notFunded();
    liveShares = live.map((p) => p.customProfitPct!.div(total));
  } else {
    // No exited participant takes part, so contributions are the remaining's.
    if (live.length === 0) throw notFunded();
    liveShares = resolveShares(live);
  }
  let i = 0;
  return participants.map((p) => (p.exited ? ZERO : liveShares[i++]));
}

function notFunded() {
  return badRequest(
    'CYCLE_NOT_FUNDED',
    'No contributions are recorded for this cycle, so there is no basis to split its profit. Record what each participant put in first.',
  );
}

/** Fractional share (0-1) per participant, from an agreed split or capital. */
function resolveShares(participants: ParticipantInput[]): Prisma.Decimal[] {
  const basis = profitBasisOf(participants);

  if (basis === 'CUSTOM_SPLIT') {
    assertCustomSplit(participants.map((p) => p.customProfitPct));
    return participants.map((p) => p.customProfitPct!.div(HUNDRED));
  }

  const totalContribution = participants.reduce(
    (s, p) => s.add(p.contribution),
    ZERO,
  );

  if (basis === 'NONE') {
    /**
     * Nobody funded the cycle, so there is no basis to split on — and
     * returning all-zero shares was worse than refusing.
     *
     * Every share came out zero, so every line rounded to zero except the
     * last, which takes the residual: the whole profit landed on whichever
     * participant happened to be created last, and the other two got nothing.
     * Silently. On 90,000 of profit across three equal partners the answer was
     * 0 / 0 / 90,000.
     *
     * A cycle reaches settlement with zero contributions by the ordinary
     * route: they are seeded at zero because the capital is not known yet, and
     * whoever set the cycle up never came back to fill them in.
     *
     * A cycle a friend paid for refuses too (owner 2026-10-19): the partners
     * repay him, and who repays what is their contribution — until it is
     * entered, nothing says how they share the profit.
     */
    throw badRequest(
      'CYCLE_NOT_FUNDED',
      'No contributions are recorded for this cycle, so there is no basis to split its profit. Record what each participant put in first.',
    );
  }

  return participants.map((p) => p.contribution.div(totalContribution));
}

export interface AllocationInput {
  /** Units drawn from this cycle's batches. */
  qty: Prisma.Decimal;
  /** Effective selling price per unit, net of line discount. */
  unitPrice: Prisma.Decimal;
  /** Cost of those units, as recorded at the time of sale. */
  cogs: Prisma.Decimal;
}

export interface CyclePnl {
  revenue: Prisma.Decimal;
  cogs: Prisma.Decimal;
  expenses: Prisma.Decimal;
  grossProfit: Prisma.Decimal;
  unsoldValue: Prisma.Decimal;
  unitsSold: Prisma.Decimal;
  unitsRemaining: Prisma.Decimal;
  fullySold: boolean;
}

/**
 * Profit and loss for one import cycle.
 *
 * Revenue and COGS come only from units actually drawn out of this cycle's
 * batches, so a sale that spans several cycles contributes to each of them in
 * the proportion it consumed. Stock still on the shelf is an asset, not a loss:
 * it is reported separately and never reduces profit.
 *
 * `expenses` covers cycle costs that were not capitalised into landed cost --
 * goods and shipping already sit inside COGS via the batch cost, so counting
 * them again here would double-charge the cycle.
 */
export function summarizeCyclePnl(input: {
  allocations: AllocationInput[];
  expenses: Prisma.Decimal;
  unsoldValue: Prisma.Decimal;
  unitsRemaining: Prisma.Decimal;
}): CyclePnl {
  const revenue = money(
    input.allocations.reduce((s, a) => s.add(a.qty.mul(a.unitPrice)), ZERO),
  );
  const cogs = money(input.allocations.reduce((s, a) => s.add(a.cogs), ZERO));
  const unitsSold = input.allocations.reduce((s, a) => s.add(a.qty), ZERO);
  const expenses = money(input.expenses);

  return {
    revenue,
    cogs,
    expenses,
    grossProfit: money(revenue.sub(cogs).sub(expenses)),
    unsoldValue: money(input.unsoldValue),
    unitsSold,
    unitsRemaining: input.unitsRemaining,
    fullySold: input.unitsRemaining.lte(0),
  };
}
