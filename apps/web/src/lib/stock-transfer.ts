/**
 * Leftover stock moved to another cycle at its cost (BUSINESS_LOGIC §8, L5) —
 * what the web needs to offer the move only where the server would accept it.
 *
 * The two status lists are COPIES of `apps/api/src/common/stock-transfers.ts`.
 * Next cannot import across apps; `stock-transfer.test.ts` compares the two and
 * fails the moment they disagree. Change the API's first, then these.
 */

/** A cycle hands leftovers on only while selling or settling, not paid out. */
export const TRANSFER_SOURCE_STATUSES = ['SELLING', 'SETTLEMENT'] as const;

/** A cycle being settled, closed or cancelled takes nothing in. */
export const TRANSFER_TARGET_REFUSED = ['SETTLEMENT', 'CLOSED', 'CANCELLED'] as const;

/** Whether "Move leftovers" belongs on a cycle in `status` at all. */
export function canMoveFrom(status: string | undefined | null): boolean {
  return !!status && (TRANSFER_SOURCE_STATUSES as readonly string[]).includes(status);
}

/** The cycles that may take `fromId`'s leftovers: not itself, not settling, closed or cancelled. */
export function transferTargets<T extends { id: string; status: string }>(cycles: T[], fromId: string): T[] {
  return cycles.filter(
    (c) => c.id !== fromId && !(TRANSFER_TARGET_REFUSED as readonly string[]).includes(c.status),
  );
}

/** One product A could move, as `GET /cycles/:id/transfers/movable` answers. */
export interface MovableProduct {
  productId: string;
  productName: string;
  sku: string;
  available: string;
  /** Oldest check-in first — the order the server takes them in. */
  batches: { id: string; available: string; unitCostEgp: string; arrivedOn: string | null }[];
}

/**
 * Units of the cycle out at one shop as samples, one product on one samples
 * order (§8, owner 2026-12-01: "i want to move the samples as well").
 */
export interface MovableSample {
  orderId: string;
  orderNo: string;
  shop: string;
  branch: string | null;
  productId: string;
  productName: string;
  sku: string;
  available: string;
  /** Oldest batch first — the order the server takes them in. */
  batches: { id: string; available: string; unitCostEgp: string }[];
}

export interface MovableAnswer {
  cycle: { id: string; code: string; status: string };
  refusal: { code: string; message: string; params?: Record<string, string | number> } | null;
  products: MovableProduct[];
  /** Absent from a server that predates moving samples. */
  samples?: MovableSample[];
  /**
   * Why this cycle's costs cannot be carried now (§8, 2026-12-01) — an
   * approved or paid settlement, or no goods cost — or null.
   */
  carryRefusal?: { code: string; message: string; params?: Record<string, string | number> } | null;
}

/** One of the giving cycle's cost lines a move carries (§8, 2026-12-01). */
export interface CarriedCostLine {
  kind: 'charge' | 'loss' | 'exchange' | 'recovery' | 'otherIncome' | 'shared';
  category: string | null;
  /**
   * The line on the giving cycle when the move was made — null for an
   * investor who does not see the giving cycle (R1).
   */
  totalEgp: string | null;
  /** The part carried, signed (a gain carries a negative amount). */
  carriedEgp: string;
}

/** `POST /cycles/:id/transfers/preview` — what the move would be, nothing written. */
export interface TransferPreview {
  totalCostEgp: string;
  carry: { goodsCostEgp: string; share: string; totalEgp: string; lines: CarriedCostLine[] } | null;
}

/**
 * What moving `qty` of a product costs, taken oldest batch first at each
 * batch's own landed cost, to the piastre — the preview of the server's
 * `planTransferLines`, which has the last word.
 */
export function moveCost(product: { batches: { available: string; unitCostEgp: string }[] }, qty: number): number {
  let left = Math.round(qty * 1000);
  let cents = 0;
  for (const b of product.batches) {
    if (left <= 0) break;
    const take = Math.min(left, Math.round(Number(b.available) * 1000));
    if (take <= 0) continue;
    cents += Math.round((take / 1000) * Number(b.unitCostEgp) * 100);
    left -= take;
  }
  return cents / 100;
}

export interface TransferLine {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  sourceBatchId: string;
  destBatchId: string | null;
  qty: string;
  unitCostEgp: string;
  costEgp: string;
  /** Units out at a shop moved with the leftovers (§8, 2026-12-01); null for shelf units. */
  samples?: { orderId: string; shop: string; orderNo: string } | null;
}

export interface Transfer {
  id: string;
  status: 'ACTIVE' | 'REVERSED';
  movedOn: string;
  reason: string;
  createdAt: string;
  createdBy: { id: string; name: string };
  reversedAt: string | null;
  reversalReason: string | null;
  reversedBy: { id: string; name: string } | null;
  fromCycle: { id: string; code: string };
  toCycle: { id: string; code: string };
  totalCostEgp: string;
  lines: TransferLine[];
  /** Whether the move carried the leftovers' share of the giving cycle's costs (§8, 2026-12-01). */
  carriesCosts?: boolean;
  goodsCostEgp?: string | null;
  carriedTotalEgp?: string;
  carriedCosts?: CarriedCostLine[];
  /**
   * The move Keep the rest open made into the cycle's remainder (§8,
   * 2026-12-01): "kept open in the remainder"; undone with the remainder.
   */
  keptOpen?: boolean;
  undo:{ allowed: true } | { allowed: false; code: string; params: Record<string, string | number> };
}

/** `GET /cycles/:id/transfers`. */
export interface CycleTransfers {
  out: Transfer[];
  in: Transfer[];
}
