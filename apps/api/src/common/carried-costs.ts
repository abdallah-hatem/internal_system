// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';
import { badRequest } from './api-error';
import { cycleLossesEgp } from './cycle-losses';
import type { CycleCostLine, OwnCostKind } from './payout-breakdown';

/**
 * Leftovers moved to another cycle carry their share of the giving cycle's
 * costs (BUSINESS_LOGIC §8 — owner 2026-12-01: "option 2 where you can do it
 * all in one go … so we know this was a part of cycle 1").
 *
 * The rules, written once. The move (`StockTransfersService`) plans and
 * stores the lines; the settlement projection reads them back as cost lines
 * on both cycles; the cost to fund and Analytics' cycle profitability read
 * the same rows. Nothing here sums the costs itself: the lines carried are
 * the giving cycle's own settlement cost lines (`cycleCosts`), so a cost the
 * settlement subtracts is a cost the move can carry, and nothing else is
 * (CLAUDE.md rule 11).
 *
 * - share = landed cost moved ÷ the giving cycle's goods cost, exact — never a
 *   rounded percent (decision 2026-12-01: the spec's 7.102% figures were from
 *   a rounded share);
 * - each line's carried amount = its GROSS amount on the giving cycle (before
 *   anything it carried out) × share, rounded half away from zero to the
 *   piastre; the total is the sum of the rounded lines, no residual games;
 * - every move is sized on the same gross lines and the same denominator, so
 *   two moves of 10% and 20% carry exactly what one of 30% would, in either
 *   order (decision 2026-12-01, order-independent);
 * - frozen once made: stored on the transfer, never recomputed.
 */

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
const ZERO = new Prisma.Decimal(0);

/** To the piastre, half away from zero — −0.125 is −0.13 (decimal.js HALF_UP). */
export const piastres = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** One of the giving cycle's own cost lines, as a move reads it. */
export interface GrossCostLine {
  kind: OwnCostKind;
  category: string | null;
  totalEgp: Prisma.Decimal;
}

/** One line a move carries: the line on the giving cycle, and its part. */
export interface PlannedCarriedLine {
  kind: OwnCostKind;
  category: string | null;
  totalEgp: Prisma.Decimal;
  carriedEgp: Prisma.Decimal;
}

const keyOf = (kind: string, category: string | null) =>
  `${kind}|${category ?? ''}`;

/**
 * The giving cycle's own cost lines, gross: what its settlement subtracts,
 * less nothing it has carried out. Lines carried IN from another cycle are
 * this cycle's own costs from then on (decision 2026-12-01, the chain) and
 * merge with its own line of the same kind and category. Lines carried OUT
 * are left aside — every move is sized on the gross line.
 */
export function grossCostLines(lines: CycleCostLine[]): GrossCostLine[] {
  const totals = new Map<string, GrossCostLine>();
  for (const l of lines) {
    if (l.kind === 'carriedOut') continue;
    const kind: OwnCostKind =
      l.kind === 'carriedIn' ? (l.of ?? 'charge') : l.kind;
    const key = keyOf(kind, l.category);
    const prev = totals.get(key);
    totals.set(key, {
      kind,
      category: l.category,
      totalEgp: (prev?.totalEgp ?? ZERO).add(D(l.amountEgp)),
    });
  }
  return [...totals.values()].filter((l) => !l.totalEgp.isZero());
}

/**
 * What a move carries: each gross line's slice for this move's goods, to the
 * piastre, sized cumulatively (review of PR #25, 2026-12-01) —
 *
 *   part = round(line × (moved before + this move) ÷ goods)
 *        − round(line × moved before ÷ goods)
 *
 * where "moved before" is the landed cost of every earlier move out of the
 * giving cycle that stands (carrying or not). With the line unchanged, the
 * parts of any number of moves add up to round(line × all moved ÷ goods)
 * exactly — 1.00 in thirds is 0.33 + 0.34 + 0.33, 0.03 in halves 0.02 + 0.01
 * — so no residual is lost or invented, and the last move takes it. Each part
 * has the line's sign and, the share never above one, the parts never pass
 * the line. A move undone later leaves the others frozen: they were right
 * when made; the next move is sized on what stands then.
 *
 * Refused when the share cannot be worked out — a giving cycle whose goods
 * cost is not above zero (`TRANSFER_NO_GOODS_COST`). A line whose part rounds
 * to nothing is not stored.
 */
export function planCarriedCosts(input: {
  lines: GrossCostLine[];
  /** This move's landed cost, summed exactly and rounded once (`movedCostEgp`). */
  movedEgp: Prisma.Decimal.Value;
  /** Earlier moves out of the cycle that stand, the same way; zero for the first. */
  movedBeforeEgp?: Prisma.Decimal.Value;
  goodsCostEgp: Prisma.Decimal.Value;
  cycleCode: string;
}): {
  /** This move's share, exact; for display only. */
  share: Prisma.Decimal;
  lines: PlannedCarriedLine[];
  totalEgp: Prisma.Decimal;
} {
  const goods = D(input.goodsCostEgp);
  if (!goods.gt(0)) throw noGoodsCostRefusal(input.cycleCode);
  const before = D(input.movedBeforeEgp);
  const moved = D(input.movedEgp);
  // Never more than every unit the cycle had: a share above one would carry
  // more than the line.
  const upTo = (m: Prisma.Decimal) => Prisma.Decimal.min(m, goods);
  const slice = (line: Prisma.Decimal, m: Prisma.Decimal) =>
    // Multiply first, divide last: the exact share, never a rounded one.
    piastres(line.mul(upTo(m)).div(goods));
  const lines = input.lines
    .map((l) => ({
      kind: l.kind,
      category: l.category,
      totalEgp: piastres(l.totalEgp),
      carriedEgp: slice(l.totalEgp, before.add(moved)).sub(
        slice(l.totalEgp, before),
      ),
    }))
    .filter((l) => !l.carriedEgp.isZero());
  return {
    share: upTo(moved).div(goods),
    lines,
    totalEgp: lines.reduce((s, l) => s.add(l.carriedEgp), ZERO),
  };
}

/**
 * Landed cost of lines moved, the way goods cost is summed: quantity × unit
 * cost, exactly, rounded once — so a move's share is never above one through
 * per-line rounding.
 */
export function movedCostEgp(
  lines: { qty: Prisma.Decimal.Value; unitCostEgp: Prisma.Decimal.Value }[],
): Prisma.Decimal {
  return piastres(
    lines.reduce((s, l) => s.add(D(l.qty).mul(D(l.unitCostEgp))), ZERO),
  );
}

/** The share cannot be worked out: the giving cycle has no goods cost. */
export function noGoodsCostRefusal(cycleCode: string) {
  return badRequest(
    'TRANSFER_NO_GOODS_COST',
    `Cycle ${cycleCode} has no goods cost, so its leftovers' share of its costs cannot be worked out. Move them without their costs.`,
    { cycle: cycleCode },
  );
}

/**
 * A cycle's goods cost — the share's denominator (decision 2026-12-01): the
 * landed cost of every unit it bought and accounted for. Every unit received
 * into its stock, at its batch's landed unit cost, whatever became of it since
 * (sold, unsold, at shops, damaged, written off, moved out) — units moved in
 * from another cycle included, they are its goods now — and every unit lost
 * on the way, at the cost it was marked lost at.
 */
export async function goodsCostEgp(
  db: {
    inventoryBatch: Pick<
      Prisma.TransactionClient['inventoryBatch'],
      'findMany'
    >;
    shipmentLoss: Pick<Prisma.TransactionClient['shipmentLoss'], 'aggregate'>;
  },
  cycleId: string,
): Promise<Prisma.Decimal> {
  const batches = await db.inventoryBatch.findMany({
    where: { cycleId },
    select: { receivedQty: true, landedUnitCostEgp: true },
  });
  const received = batches.reduce(
    (s, b) => s.add(D(b.receivedQty).mul(D(b.landedUnitCostEgp))),
    ZERO,
  );
  const lost = await cycleLossesEgp(db, cycleId);
  return piastres(received.add(lost));
}

/** A carried line as stored, read back with its move. */
export interface CarriedCostRow {
  kind: string;
  category: string | null;
  carriedEgp: Prisma.Decimal.Value;
  transfer: {
    id: string;
    fromCycleId: string;
    toCycleId: string;
    fromCycle: { code: string };
    toCycle: { code: string };
  };
}

/**
 * Every carried line of a move that stands, into or out of `cycleId`. The one
 * read of carried costs: the settlement projection, the stale check, the cost
 * to fund and Analytics' cycle profitability all take it from here.
 */
export function carriedCostRows(
  db: {
    stockTransferCarriedCost: Pick<
      Prisma.TransactionClient['stockTransferCarriedCost'],
      'findMany'
    >;
  },
  cycleId: string,
): Promise<CarriedCostRow[]> {
  return db.stockTransferCarriedCost.findMany({
    where: {
      transfer: {
        status: 'ACTIVE',
        OR: [{ fromCycleId: cycleId }, { toCycleId: cycleId }],
      },
    },
    orderBy: [{ transferId: 'asc' }, { position: 'asc' }],
    select: {
      kind: true,
      category: true,
      carriedEgp: true,
      transfer: {
        select: {
          id: true,
          fromCycleId: true,
          toCycleId: true,
          fromCycle: { select: { code: true } },
          toCycle: { select: { code: true } },
        },
      },
    },
  });
}

/**
 * The carried rows as `cycleId`'s cost lines: "carried to B" (negative) on
 * the giving cycle, "carried from A" (positive) on the taking one — one line
 * per other cycle, kind and category, so two moves to the same cycle read as
 * one line of each.
 */
export function carriedCostLines(
  rows: CarriedCostRow[],
  cycleId: string,
): CycleCostLine[] {
  const out = new Map<
    string,
    {
      kind: 'carriedOut' | 'carriedIn';
      of: OwnCostKind;
      category: string | null;
      cycle: { id: string; code: string };
      amount: Prisma.Decimal;
    }
  >();
  for (const r of rows) {
    const outgoing = r.transfer.fromCycleId === cycleId;
    // A row of a move this cycle neither gave nor took is not its cost —
    // whoever handed it the rows (`carriedCostRows` filters by cycle; a
    // caller holding more must not have them read as "carried in").
    if (!outgoing && r.transfer.toCycleId !== cycleId) continue;
    const kind = outgoing ? 'carriedOut' : 'carriedIn';
    const cycle = outgoing
      ? { id: r.transfer.toCycleId, code: r.transfer.toCycle.code }
      : { id: r.transfer.fromCycleId, code: r.transfer.fromCycle.code };
    const amount = outgoing ? D(r.carriedEgp).neg() : D(r.carriedEgp);
    const key = `${kind}|${cycle.id}|${keyOf(r.kind, r.category)}`;
    const prev = out.get(key);
    out.set(key, {
      kind,
      of: r.kind as OwnCostKind,
      category: r.category,
      cycle,
      amount: (prev?.amount ?? ZERO).add(amount),
    });
  }
  return [...out.values()]
    .filter((l) => !l.amount.isZero())
    .map((l) => ({
      kind: l.kind,
      of: l.of,
      category: l.category,
      cycle: l.cycle,
      amountEgp: l.amount.toFixed(2),
    }));
}

/** What carried costs add to `cycleId`'s costs, signed: in adds, out takes off. */
export function carriedNetEgp(
  rows: CarriedCostRow[],
  cycleId: string,
): Prisma.Decimal {
  return rows.reduce((s, r) => {
    if (r.transfer.toCycleId === cycleId) return s.add(D(r.carriedEgp));
    if (r.transfer.fromCycleId === cycleId) return s.sub(D(r.carriedEgp));
    return s;
  }, ZERO);
}

/** Costs carried INTO `cycleId` by moves that stand: part of its cost to fund. */
export function carriedInEgp(
  rows: CarriedCostRow[],
  cycleId: string,
): Prisma.Decimal {
  return rows.reduce(
    (s, r) => (r.transfer.toCycleId === cycleId ? s.add(D(r.carriedEgp)) : s),
    ZERO,
  );
}
