// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; quantities and money must not become floats
import { Prisma } from '@prisma/client';
import { freeOnBatch } from './batch-stock';
import { badRequest } from './api-error';
import { formatQty } from './money';
import { movedCostEgp } from './carried-costs';

/**
 * Leftover stock moving to another cycle at its cost (BUSINESS_LOGIC §8 —
 * owner 2026-10-11, built L5). The rules, written once: the service, the
 * cycle page's "Move leftovers" and the transfers list all read these, so the
 * button is offered exactly when the server would accept (rule 11).
 *
 * Pure except `cycleTransfersInEgp`, which reads.
 */

const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
const ZERO = new Prisma.Decimal(0);
const money = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** A cycle can hand leftovers on only once it is selling or settling (§8). */
export const TRANSFER_SOURCE_STATUSES = ['SELLING', 'SETTLEMENT'] as const;

/** A cycle being settled, closed or cancelled takes nothing in. */
export const TRANSFER_TARGET_REFUSED = [
  'SETTLEMENT',
  'CLOSED',
  'CANCELLED',
] as const;

/** Codes the transfer refusals carry (rule 9) — the web translates each. */
type Cycle = {
  id: string;
  code: string;
  status: string;
  /** MAIN, or REMAINDER (§8, 2026-12-01); absent reads as MAIN. */
  kind?: string;
};

/**
 * Why `cycle` cannot hand leftovers on, or null. `paid`: the cycle has a PAID
 * settlement — its partners have had their capital back, so moving stock out
 * now would take value from a cycle already split.
 */
export function sourceRefusal(cycle: Cycle, opts: { paid: boolean }) {
  // A remainder keeps its goods until it settles (decision 2026-12-01,
  // GUESS): its capital was fixed when it was kept open, and moving goods on
  // would leave it paying for goods it no longer holds.
  if (cycle.kind === 'REMAINDER') {
    return badRequest(
      'REMAINDER_NO_MOVE_OUT',
      `${cycle.code} is a remainder; its goods stay in it until it is settled.`,
      { cycle: cycle.code },
    );
  }
  if (!(TRANSFER_SOURCE_STATUSES as readonly string[]).includes(cycle.status)) {
    return badRequest(
      'TRANSFER_SOURCE_NOT_SELLING',
      `Cycle ${cycle.code} is ${cycle.status}. Leftovers can be moved only from a cycle that is selling or being settled.`,
      { cycle: cycle.code, status: cycle.status },
    );
  }
  if (opts.paid) {
    return badRequest(
      'TRANSFER_SOURCE_PAID',
      `Cycle ${cycle.code} has been paid out; its stock can no longer move.`,
      { cycle: cycle.code },
    );
  }
  return null;
}

/** Why `to` cannot take `from`'s leftovers, or null. */
export function targetRefusal(from: Pick<Cycle, 'id' | 'code'>, to: Cycle) {
  if (from.id === to.id) {
    return badRequest(
      'TRANSFER_SAME_CYCLE',
      `Leftovers cannot be moved from ${from.code} to itself.`,
      { cycle: from.code },
    );
  }
  // Goods reach a remainder once, by Keep the rest open (decision 2026-12-01,
  // GUESS): its capital is that move's cost and the costs it carried.
  if (to.kind === 'REMAINDER') {
    return badRequest(
      'TRANSFER_TARGET_REMAINDER',
      `${to.code} is a remainder; nothing more can be moved into it once it is kept open.`,
      { cycle: to.code },
    );
  }
  if ((TRANSFER_TARGET_REFUSED as readonly string[]).includes(to.status)) {
    return badRequest(
      'TRANSFER_TARGET_CLOSED',
      `Cycle ${to.code} is ${to.status} and cannot take stock in.`,
      { cycle: to.code, status: to.status },
    );
  }
  return null;
}

/** One verified batch on the giving cycle, as `planTransferLines` reads it. */
export interface ShelfBatch {
  id: string;
  productId: string;
  productName: string;
  /** Sellable on the shelf (`saleableQty`). */
  saleableQty: Prisma.Decimal.Value;
  /** Units on this batch held for a shop's request right now. */
  heldQty: Prisma.Decimal.Value;
  /** The shops those holds are for, by name (spec 18): the refusal names them. */
  heldFor?: string[];
  landedUnitCostEgp: Prisma.Decimal.Value;
  createdAt: Date;
}

/** What one batch gives: the line written and the units its new batch gets. */
export interface PlannedLine {
  productId: string;
  productName: string;
  sourceBatchId: string;
  qty: Prisma.Decimal;
  unitCostEgp: Prisma.Decimal;
  costEgp: Prisma.Decimal;
}

/** What can be moved off one batch: sellable less held, never below zero. */
export function movableOn(b: Pick<ShelfBatch, 'saleableQty' | 'heldQty'>) {
  // The shelf a move reads holds verified batches only; the rule itself is
  // the one every writer takes from (common/batch-stock.ts).
  return freeOnBatch({ verificationStatus: 'VERIFIED', ...b });
}

/** Oldest check-in first (§3), the batch id breaking a tie — the order sales draw in. */
export function fifo<T extends { createdAt: Date; id: string }>(rows: T[]) {
  return [...rows].sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1),
  );
}

/**
 * Turn "this many of each product" into lines, one per source batch, oldest
 * check-in first — the units that would have sold first move first.
 *
 * Refuses: no lines; a product twice; zero, negative or not a number; more
 * than is on the shelf (sellable, less what is held for a shop's request) —
 * including a product the cycle never had, whose shelf is zero.
 *
 * Each line is costed at its batch's own landed unit cost, never re-priced
 * (§3), to the piastre.
 */
export function planTransferLines(
  batches: ShelfBatch[],
  wanted: { productId: string; qty: Prisma.Decimal.Value }[],
  names: Map<string, string> = new Map(),
): PlannedLine[] {
  if (wanted.length === 0) {
    throw badRequest(
      'TRANSFER_NO_LINES',
      'Say how many of which product to move.',
    );
  }
  const nameOf = (id: string) =>
    batches.find((b) => b.productId === id)?.productName ?? names.get(id) ?? id;

  const seen = new Set<string>();
  for (const w of wanted) {
    if (seen.has(w.productId)) {
      throw badRequest(
        'TRANSFER_DUPLICATE_PRODUCT',
        `${nameOf(w.productId)} is listed twice; give one quantity per product.`,
        { product: nameOf(w.productId) },
      );
    }
    seen.add(w.productId);
    let qty: Prisma.Decimal;
    try {
      qty = D(w.qty);
    } catch {
      qty = ZERO;
    }
    if (!qty.isFinite() || qty.lte(0)) {
      throw badRequest(
        'TRANSFER_QTY_NOT_POSITIVE',
        `The quantity of ${nameOf(w.productId)} to move must be more than zero.`,
        { product: nameOf(w.productId) },
      );
    }
  }

  const lines: PlannedLine[] = [];
  for (const w of wanted) {
    const own = fifo(batches.filter((b) => b.productId === w.productId));
    const available = own.reduce((s, b) => s.add(movableOn(b)), ZERO);
    const requested = D(w.qty);
    // Units on the shelf held for a shop's request (spec 18, 2026-12-01):
    // named, so "Only 0 can be moved" never reads as a wrong count of a
    // product that is plainly on the shelf.
    const held = own.reduce(
      (s, b) => s.add(Prisma.Decimal.min(D(b.heldQty), D(b.saleableQty))),
      ZERO,
    );
    if (requested.gt(available) && held.gt(0)) {
      const shops = [...new Set(own.flatMap((b) => b.heldFor ?? []))].join(
        ', ',
      );
      throw badRequest(
        'TRANSFER_UNITS_HELD',
        `Only ${formatQty(available)} of ${nameOf(w.productId)} can be moved; ${formatQty(held)} on the shelf ${held.eq(1) ? 'is' : 'are'} held for ${shops || "a shop's request"}. ${formatQty(requested)} was asked for.`,
        {
          product: nameOf(w.productId),
          available: formatQty(available),
          requested: formatQty(requested),
          held: formatQty(held),
          shops: shops || '—',
        },
      );
    }
    if (requested.gt(available)) {
      throw badRequest(
        'TRANSFER_MORE_THAN_ON_SHELF',
        `Only ${formatQty(available)} of ${nameOf(w.productId)} can be moved; ${formatQty(requested)} was asked for.`,
        {
          product: nameOf(w.productId),
          available: formatQty(available),
          requested: formatQty(requested),
        },
      );
    }
    let left = requested;
    for (const b of own) {
      if (left.lte(0)) break;
      const take = Prisma.Decimal.min(left, movableOn(b));
      if (take.lte(0)) continue;
      const unit = D(b.landedUnitCostEgp);
      lines.push({
        productId: b.productId,
        productName: b.productName,
        sourceBatchId: b.id,
        qty: take,
        unitCostEgp: unit,
        costEgp: money(take.mul(unit)),
      });
      left = left.sub(take);
    }
  }
  return lines;
}

/**
 * One draw of an open samples order on the giving cycle's batches — units
 * out at a shop (§4, samples at shops), as `planSampleTransferLines` reads it.
 */
export interface SampleDrawForMove {
  allocationId: string;
  orderId: string;
  shop: string;
  orderNo?: string;
  branch?: string | null;
  sku?: string;
  productId: string;
  productName: string;
  batchId: string;
  qty: Prisma.Decimal.Value;
  /** The batch's landed unit cost — what the moved units carry, never re-priced. */
  landedUnitCostEgp: Prisma.Decimal.Value;
  batchCreatedAt: Date;
}

/** What one draw gives: the line written, and how much of the draw moves. */
export interface PlannedSampleLine extends PlannedLine {
  allocationId: string;
  orderId: string;
  shop: string;
  /** The draw's units before the move: less than it, the draw is split. */
  drawQty: Prisma.Decimal;
}

/**
 * Units out at shops moved with the leftovers (§8, owner 2026-12-01: "i want
 * to move the samples as well"): per samples order and product, how many —
 * taken from that order's draws of the product, oldest batch first, as the
 * shop's own decisions take them. Each line is costed at its batch's landed
 * unit cost, to the piastre, as a shelf line is.
 *
 * Refuses: a zero, negative or unreadable quantity; the same order and
 * product twice; more than the order holds of it on this cycle
 * (`TRANSFER_MORE_THAN_AT_SHOP`).
 */
export function planSampleTransferLines(
  draws: SampleDrawForMove[],
  wanted: { orderId: string; productId: string; qty: Prisma.Decimal.Value }[],
): PlannedSampleLine[] {
  const seen = new Set<string>();
  const lines: PlannedSampleLine[] = [];
  for (const w of wanted) {
    const own = draws
      .filter((d) => d.orderId === w.orderId && d.productId === w.productId)
      .sort(
        (a, b) =>
          a.batchCreatedAt.getTime() - b.batchCreatedAt.getTime() ||
          (a.batchId < b.batchId ? -1 : a.batchId > b.batchId ? 1 : 0),
      );
    const name = own[0]?.productName ?? w.productId;
    const shop = own[0]?.shop ?? '—';
    const key = `${w.orderId}|${w.productId}`;
    if (seen.has(key)) {
      throw badRequest(
        'TRANSFER_DUPLICATE_PRODUCT',
        `${name} is listed twice; give one quantity per product.`,
        { product: name },
      );
    }
    seen.add(key);
    let qty: Prisma.Decimal;
    try {
      qty = D(w.qty);
    } catch {
      qty = ZERO;
    }
    if (!qty.isFinite() || qty.lte(0)) {
      throw badRequest(
        'TRANSFER_QTY_NOT_POSITIVE',
        `The quantity of ${name} to move must be more than zero.`,
        { product: name },
      );
    }
    const available = own.reduce((s, d) => s.add(D(d.qty)), ZERO);
    if (qty.gt(available)) {
      throw badRequest(
        'TRANSFER_MORE_THAN_AT_SHOP',
        `Only ${formatQty(available)} of ${name} is at ${shop} as samples of this cycle; ${formatQty(qty)} was asked for.`,
        {
          product: name,
          shop,
          available: formatQty(available),
          requested: formatQty(qty),
        },
      );
    }
    let left = qty;
    for (const d of own) {
      if (left.lte(0)) break;
      const take = Prisma.Decimal.min(left, D(d.qty));
      if (take.lte(0)) continue;
      const unit = D(d.landedUnitCostEgp);
      lines.push({
        allocationId: d.allocationId,
        orderId: d.orderId,
        shop: d.shop,
        drawQty: D(d.qty),
        productId: d.productId,
        productName: d.productName,
        sourceBatchId: d.batchId,
        qty: take,
        unitCostEgp: unit,
        costEgp: money(take.mul(unit)),
      });
      left = left.sub(take);
    }
  }
  return lines;
}

/** Sum of the lines' costs — the amount each side of the ledger pair carries. */
export function transferTotalEgp(lines: { costEgp: Prisma.Decimal.Value }[]) {
  return lines.reduce<Prisma.Decimal>((s, l) => s.add(D(l.costEgp)), ZERO);
}

/**
 * The one total of a move (2026-12-01): the exact Σ qty × unit cost, rounded
 * to the piastre once (`movedCostEgp`) — the ledger pair, the stored total and
 * a remainder's capital all read it. The lines are display: each keeps its own
 * rounded cost, and the LAST absorbs the residual (in place) so the stored
 * lines add up to the total exactly, whatever reads them. Rounding each line
 * and summing gave 16,904.86 for goods of 16,904.8679.
 */
export function settleMoveTotal(
  lines: {
    qty: Prisma.Decimal.Value;
    unitCostEgp: Prisma.Decimal.Value;
    costEgp: Prisma.Decimal;
  }[],
) {
  const total = movedCostEgp(lines);
  if (lines.length > 0) {
    const last = lines[lines.length - 1];
    const others = lines.slice(0, -1).reduce((s, l) => s.add(l.costEgp), ZERO);
    last.costEgp = total.sub(others);
  }
  return total;
}

/** A destination batch as the undo checks it. Null: it is gone. */
export interface DestBatchState {
  remainingQty: Prisma.Decimal.Value;
  saleableQty: Prisma.Decimal.Value;
  reservedQty: Prisma.Decimal.Value;
  /** Sale allocations of any status — a cancelled sale is still history on it. */
  allocations: number;
  /** Holds of any status. */
  reservations: number;
  returns: number;
  /** Lines of a later transfer that moved its units on. */
  movedOn: number;
  /** Damages marked on it, standing or undone (§3, 2026-11-28). */
  damages?: number;
}

/**
 * For a line of units out at a shop (§8, 2026-12-01): the draw the move
 * pointed at the moved batch, as it is now. Null: the draw is gone — bought,
 * returned or written off since.
 */
export interface MovedSampleState {
  /** Still on the moved batch, with the units the move gave it. */
  onMovedBatch: boolean;
  qty: Prisma.Decimal.Value;
  /** Its order's status — still SAMPLES while the shop holds them. */
  orderStatus: string;
}

/**
 * Why a transfer cannot be undone, or null (§8: "only while none of the moved
 * units has sold in B and A has not been paid out").
 *
 * "Sold" is read strictly: any sale ever drawn from the moved batch — even one
 * since cancelled — any hold, any return, the units moved on again, or any
 * damage marked on it (2026-11-28), even one since undone. The
 * batch then has history of its own, and undoing would erase it.
 */
export function undoRefusal(input: {
  status: string;
  from: Cycle;
  fromPaid: boolean;
  to: Cycle;
  lines: {
    productName: string;
    qty: Prisma.Decimal.Value;
    dest: DestBatchState | null;
    /** Set on a line of units out at a shop (§8, 2026-12-01). */
    sample?: { draw: MovedSampleState | null; shop: string } | null;
  }[];
  /**
   * The move carried costs and the giving cycle's settlement is approved or
   * paid (§8, decision 2026-12-01): undoing would change an agreed split.
   */
  carryLocked?: boolean;
  /**
   * A later move out of the taking cycle that carried costs on, and still
   * stands (review of PR #25): its code. The taking cycle's costs and goods
   * that move was sized on included this one's; undoing this would leave the
   * third cycle holding a share of costs the taking cycle no longer has.
   */
  carriedOnTo?: string | null;
}) {
  if (input.status !== 'ACTIVE') {
    return badRequest(
      'TRANSFER_ALREADY_UNDONE',
      'This transfer has already been undone.',
    );
  }
  if (
    !(TRANSFER_SOURCE_STATUSES as readonly string[]).includes(
      input.from.status,
    ) ||
    input.fromPaid
  ) {
    return badRequest(
      'TRANSFER_SOURCE_PAID',
      `Cycle ${input.from.code} has been paid out; its stock can no longer move.`,
      { cycle: input.from.code },
    );
  }
  if (
    (TRANSFER_TARGET_REFUSED as readonly string[]).includes(input.to.status)
  ) {
    return badRequest(
      'TRANSFER_TARGET_CLOSED',
      `Cycle ${input.to.code} is ${input.to.status} and cannot take stock in.`,
      { cycle: input.to.code, status: input.to.status },
    );
  }
  if (input.carryLocked) {
    return carryLockedRefusal(input.from.code);
  }
  if (input.carriedOnTo) {
    return badRequest(
      'TRANSFER_UNDO_CARRIED_ON',
      `${input.to.code} has since moved leftovers to ${input.carriedOnTo} carrying its costs, and those were worked out with this move in them. Undo that move first.`,
      { cycle: input.to.code, onTo: input.carriedOnTo },
    );
  }
  for (const l of input.lines) {
    const d = l.dest;
    const qty = D(l.qty);
    if (l.sample) {
      // Units out at a shop: the moved batch holds none on its shelf, only
      // the draw the move pointed at it — still open, still those units.
      const draw = l.sample.draw;
      const unchanged =
        !!d &&
        !!draw &&
        draw.onMovedBatch &&
        draw.orderStatus === 'SAMPLES' &&
        D(draw.qty).eq(qty) &&
        d.allocations === 1 &&
        d.reservations === 0 &&
        d.returns === 0 &&
        d.movedOn === 0 &&
        (d.damages ?? 0) === 0 &&
        D(d.remainingQty).eq(0) &&
        D(d.saleableQty).eq(0) &&
        D(d.reservedQty).eq(0);
      if (!unchanged) {
        return badRequest(
          'TRANSFER_UNDO_SAMPLES_CHANGED',
          `The ${l.productName} moved to ${input.to.code} while at ${l.sample.shop} has been bought, returned or written off since; the move is permanent now.`,
          { product: l.productName, shop: l.sample.shop, cycle: input.to.code },
        );
      }
      continue;
    }
    const untouched =
      !!d &&
      d.allocations === 0 &&
      d.reservations === 0 &&
      d.returns === 0 &&
      d.movedOn === 0 &&
      (d.damages ?? 0) === 0 &&
      D(d.remainingQty).eq(qty) &&
      D(d.saleableQty).eq(qty) &&
      D(d.reservedQty).eq(0);
    if (!untouched) {
      return badRequest(
        'TRANSFER_UNITS_SOLD',
        `Some of the ${l.productName} moved to ${input.to.code} has been sold or used there; the move is permanent now.`,
        { product: l.productName, cycle: input.to.code },
      );
    }
  }
  return null;
}

/**
 * What the partners are asked to fund: the cycle's cost, plus stock moved in
 * from another cycle at its cost (§8, L5) — never below zero. The arithmetic
 * of `CostingService.fundingFor`.
 *
 * Friends' payments are NOT taken off (owner 2026-10-19, §18): a friend who
 * paid a supplier lent the partners that money, and they repay him, so the
 * partners fund the whole cycle either way — directly, or by repaying him.
 * Until 2026-10-19 this subtracted them, and a cycle a friend paid for
 * entirely asked the partners for 0, which read as if they paid nothing.
 */
export function toFundEgp(input: {
  /**
   * The cycle's cost: goods and legs (the landed cost) and, since
   * 2026-10-16, the expenses charged to it (`CostingService.cycleCost`).
   */
  landed: Prisma.Decimal.Value;
  transferredIn: Prisma.Decimal.Value;
  /**
   * The giving cycles' costs carried in with those leftovers (§8,
   * 2026-12-01), signed: a gain carried in lowers it.
   */
  carriedIn?: Prisma.Decimal.Value;
}) {
  const rest = D(input.landed)
    .add(D(input.transferredIn))
    .add(D(input.carriedIn));
  return { toFund: rest.isNegative() ? ZERO : rest };
}

/**
 * The cost of the stock moved into `cycleId` by transfers that stand. Read by
 * `CostingService.fundingFor` — the one place a cycle's cost to fund is worked
 * out (rule 11).
 */
export async function cycleTransfersInEgp(
  db: {
    stockTransferLine: Pick<
      Prisma.TransactionClient['stockTransferLine'],
      'aggregate'
    >;
  },
  cycleId: string,
): Promise<Prisma.Decimal> {
  const { _sum } = await db.stockTransferLine.aggregate({
    where: { transfer: { toCycleId: cycleId, status: 'ACTIVE' } },
    _sum: { costEgp: true },
  });
  return D(_sum.costEgp);
}

/**
 * The cost of the leftovers moved OUT of `cycleId` by transfers that stand.
 * Shown on the cycle's payout breakdown (§8 "a payout explains itself", L7):
 * moved at cost, they make no profit and no loss for the giving cycle, so the
 * line is a note beside the figures, never a cost inside them.
 */
export async function cycleTransfersOutEgp(
  db: {
    stockTransferLine: Pick<
      Prisma.TransactionClient['stockTransferLine'],
      'aggregate'
    >;
  },
  cycleId: string,
): Promise<Prisma.Decimal> {
  const { _sum } = await db.stockTransferLine.aggregate({
    where: { transfer: { fromCycleId: cycleId, status: 'ACTIVE' } },
    _sum: { costEgp: true },
  });
  return D(_sum.costEgp);
}

/**
 * Carrying costs from a giving cycle whose settlement is approved or paid
 * (§8, decision 2026-12-01): the split there is agreed, and a carry would
 * change its profit. The move itself keeps its own rules — without the costs
 * it still goes where it went before.
 */
export function carryLockedRefusal(cycleCode: string) {
  return badRequest(
    'TRANSFER_CARRY_LOCKED',
    `Cycle ${cycleCode} has an approved or paid settlement, so its costs can no longer be carried with leftovers. Move them without their costs, or reverse the settlement first.`,
    { cycle: cycleCode },
  );
}
