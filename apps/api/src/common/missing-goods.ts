import type { CycleStatus, Prisma } from '@prisma/client';
import { badRequest } from './api-error';
import { legHandovers } from './leg-handovers';
import { CLOSED_CYCLE_STATUSES } from './manual-ledger-categories';
import type { LoadedShipment } from './shipment-load';
import type { ShipmentPosition } from './shipment-position';

/**
 * Pieces that did not arrive and nobody knows yet what became of them
 * (BUSINESS_LOGIC §1, owner 2026-12-30).
 *
 * A missing record moves nothing: the pieces are still to come, as they were,
 * so no stock, cost, profit or settlement figure changes. It is a note on some
 * of the pieces still to come, and the one rule it brings is here: the pieces
 * noted can never be more than the pieces still to come. Whatever would use
 * them up (a delivery, a loss, an undo, All arrived, a receipt) is refused
 * until a partner says what happened to them.
 */

const milli = (q: number | string | { toString(): string }) =>
  Math.round(Number(q.toString()) * 1000);

/** Why a record is over. */
export type MissingOutcome = 'ARRIVED' | 'PAID' | 'LOST';
export const MISSING_HOLDERS = ['SHIPPING_PROVIDER', 'SUPPLIER'] as const;
export type MissingHolder = (typeof MISSING_HOLDERS)[number];
/** Every week, two weeks or month; none is no reminder. */
export const MISSING_REMINDERS = [7, 14, 30] as const;

/** Per order line of one leg, in thousandths: still to come, and noted missing. */
interface Room {
  purchaseOrderItemId: string;
  /** On the way, or with the forwarder on a leg in handovers. */
  way: number;
  /** Brought by a last-leg delivery and never found when it was counted. */
  waiting: number;
  missing: number;
}

export function missingRoom(
  cycle: LoadedShipment,
  position: ShipmentPosition,
  legId: string,
) {
  const leg = cycle.shippingLegs.find((l) => l.id === legId)!;
  const pos = position.legs.find((l) => l.legId === legId)!;
  // `missing` is absent only from a test double's rows. Those whose goods were
  // paid for are lost already; only the money is still waited for.
  const open = (leg.missing ?? []).filter((m) => m.lossId === null);
  const lines: Room[] = pos.lines.map((l) => ({
    purchaseOrderItemId: l.purchaseOrderItemId,
    // Which products a handover carried is not known before they come (§1).
    way: milli(l.onTheWay) + (leg.usesHandovers ? milli(l.atOrigin) : 0),
    waiting: milli(l.waiting ?? 0),
    missing: open
      .filter((m) => m.purchaseOrderItemId === l.purchaseOrderItemId)
      .reduce((s, m) => s + milli(m.qty), 0),
  }));
  // A leg in handovers cannot miss more than its open handovers still hold.
  let held = Infinity;
  if (leg.usesHandovers) {
    const lots = legHandovers(cycle, position, legId)!.handovers.filter(
      (h) => h.open,
    );
    if (lots.every((h) => h.toCome !== null)) {
      held = lots.reduce((s, h) => s + milli(h.toCome!), 0);
    }
  }
  const fromWay = lines.reduce(
    (s, l) => s + Math.max(0, l.missing - l.waiting),
    0,
  );
  return {
    lines,
    /** What more can be noted missing of one line. */
    free: (purchaseOrderItemId: string) => {
      const l = lines.find(
        (x) => x.purchaseOrderItemId === purchaseOrderItemId,
      );
      if (!l) return 0;
      const waitingLeft = Math.max(0, l.waiting - l.missing);
      const wayLeft = l.way - Math.max(0, l.missing - l.waiting);
      return Math.max(
        0,
        waitingLeft + Math.max(0, Math.min(wayLeft, held - fromWay)),
      );
    },
    over:
      lines.find((l) => l.missing > l.way + l.waiting) ??
      (fromWay > held ? lines.find((l) => l.missing > l.waiting) : undefined),
  };
}

/**
 * Refuse a write that used up pieces noted missing. Called after the write,
 * inside its transaction, so the refusal takes the write back.
 */
export function assertMissingStillToCome(
  cycle: LoadedShipment,
  position: ShipmentPosition,
) {
  for (const leg of cycle.shippingLegs) {
    if (!leg.missing?.length) continue;
    const { over } = missingRoom(cycle, position, leg.id);
    if (!over) continue;
    const product = cycle.purchaseOrders
      .flatMap((po) => po.items)
      .find((i) => i.id === over.purchaseOrderItemId)!.product.name;
    throw badRequest(
      'MISSING_DECIDE_FIRST',
      `${over.missing / 1000} of ${product} are marked missing. Say what happened to them first.`,
      { product, missing: over.missing / 1000 },
    );
  }
}

/** The client, or a transaction: this only reads. */
type Reader = Pick<Prisma.TransactionClient, 'missingGoods'>;

/**
 * What the dashboard says needs an answer (owner 2026-12-30): the pieces
 * marked missing that nobody has said the fate of, on cycles still running,
 * and the one missing longest, which is where it leads. Pieces already lost or
 * paid for are not among them, even while the rest of their money is awaited:
 * what became of those is known.
 */
export async function missingToAnswer(db: Reader) {
  const open = await db.missingGoods.findMany({
    where: {
      closedAt: null,
      lossId: null,
      leg: {
        cycle: {
          status: { notIn: [...CLOSED_CYCLE_STATUSES] as CycleStatus[] },
        },
      },
    },
    orderBy: [{ missingSince: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: {
      qty: true,
      missingSince: true,
      leg: { select: { cycle: { select: { id: true, code: true } } } },
      purchaseOrderItem: {
        select: { product: { select: { name: true, nameAr: true } } },
      },
    },
  });
  const [first] = open;
  return {
    pieces: open.reduce((s, m) => s + milli(m.qty), 0) / 1000,
    /** Records, each one product on one leg. */
    records: open.length,
    first: first
      ? {
          cycleId: first.leg.cycle.id,
          cycleCode: first.leg.cycle.code,
          product: first.purchaseOrderItem.product.name,
          productAr: first.purchaseOrderItem.product.nameAr,
          missingSince: first.missingSince.toISOString().slice(0, 10),
        }
      : null,
  };
}
