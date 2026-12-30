import type { CycleStatus, Prisma } from '@prisma/client';
import { legLeavesFrom } from './cycle-routes';
import { legHandovers } from './leg-handovers';
import { CLOSED_CYCLE_STATUSES } from './manual-ledger-categories';
import {
  loadShipments,
  type LoadedShipment,
  type ShipmentAndPosition,
} from './shipment-load';
import { positionDay, type ShipmentPosition } from './shipment-position';

/**
 * What is on the way to us, per product (BUSINESS_LOGIC §3, owner 2026-12-30:
 * "if is there an order of this product on the way … the first order thats
 * most likely to arrive").
 *
 * Nothing new is recorded or counted: how many pieces are where is
 * `shipmentPosition`'s answer and what the forwarder holds `legHandovers`'.
 * This only names the place, adds the day the pieces got there, and puts the
 * order closest to our shelf first.
 *
 * Office only: it says what the business buys and how its goods travel.
 */

/** Where pieces still to come can be, the closest to our shelf first. */
export const COMING_PLACES = [
  /** Arrived in Egypt, waiting to be received into stock. */
  'EGYPT',
  'TO_EGYPT',
  /** Part of the load went to the forwarder, and nobody knows which products. */
  'UAE_OR_TO_EGYPT',
  'UAE',
  'TO_UAE',
  'CHINA',
] as const;
export type ComingPlace = (typeof COMING_PLACES)[number];

export interface ComingPart {
  place: ComingPlace;
  pieces: number;
  /** The day the oldest of them got there. */
  since: string;
  /** Not gone anywhere yet: `since` is the day they were ordered. */
  sinceOrdered: boolean;
}

/** One cycle's pieces of a product that are not in stock yet. */
export interface ComingOrder {
  cycleId: string;
  cycleCode: string;
  /** False on a cycle bought in the UAE: it has no China stretch. */
  fromChina: boolean;
  orderedOn: string;
  ordered: number;
  received: number;
  /** Noted missing (§1): not counted as coming. */
  missing: number;
  /** Still to come: every part's pieces. */
  pieces: number;
  /** Closest first; more than one when the order travels in parts. */
  parts: ComingPart[];
}

/** What a card says: the part that should arrive first, and how much follows it. */
export interface ComingFirst extends ComingPart {
  /** Pieces still to come beside these, on this order and every other. */
  more: number;
}

const milli = (q: number | { toString(): string }) =>
  Math.round(Number(q.toString()) * 1000);
const units = (m: number) => m / 1000;

/**
 * The day the oldest of the last `left` pieces came: first in, first out, as
 * departures are matched to deliveries (shipment-position.ts).
 */
function sinceDay(rows: { day: string; qty: number }[], left: number) {
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day));
  let gone = sorted.reduce((s, r) => s + r.qty, 0) - left;
  for (const r of sorted) {
    if (r.qty > gone) return r.day;
    gone -= r.qty;
  }
  return sorted.at(-1)?.day;
}

/** Pieces of a line nobody knows the fate of; those paid for are lost already. */
const missingOn = (
  leg: LoadedShipment['shippingLegs'][number],
  itemId: string,
) =>
  (leg.missing ?? [])
    .filter((m) => m.lossId === null && m.purchaseOrderItemId === itemId)
    .reduce((s, m) => s + milli(m.qty), 0);

/** Where one order line's pieces are; `pieces` in thousandths. */
function partsOf(
  { cycle, position }: ShipmentAndPosition,
  itemId: string,
  orderedOn: string,
  toCome: number,
): ComingPart[] {
  const parts: ComingPart[] = [];
  let left = toCome;
  const put = (place: ComingPlace, qty: number, since?: string) => {
    // Never more than is still to come, whatever old records say.
    const pieces = Math.min(qty, left);
    if (pieces <= 0) return;
    left -= pieces;
    parts.push({
      place,
      pieces,
      since: since ?? orderedOn,
      sinceOrdered: since === undefined,
    });
  };
  const dated = (
    rows: {
      day: string;
      lines: { purchaseOrderItemId: string; qty: number }[];
    }[],
  ) =>
    rows.flatMap(({ day, lines }) =>
      lines
        .filter((l) => l.purchaseOrderItemId === itemId)
        .map((l) => ({ day, qty: milli(l.qty) })),
    );
  const cameBy = (leg?: ShipmentPosition['legs'][number]) =>
    dated(
      (leg?.deliveries ?? []).map((d) => ({
        day: d.arrivedOn,
        lines: d.lines,
      })),
    );

  for (let i = position.legs.length - 1; i >= 0; i--) {
    const pos = position.legs[i];
    const at = pos.lines.find((l) => l.purchaseOrderItemId === itemId)!;
    const outOfChina =
      legLeavesFrom(cycle.originType, pos.sequence) === 'CHINA';
    // Missing pieces come off what waits first, then off the way (§1).
    let gone = missingOn(
      cycle.shippingLegs.find((l) => l.id === pos.legId)!,
      itemId,
    );
    const present = (qty: number) => {
      const off = Math.min(gone, milli(qty));
      gone -= off;
      return milli(qty) - off;
    };

    // The last leg recorded may still be the one into the UAE.
    const waiting = present(at.waiting ?? 0);
    put(outOfChina ? 'UAE' : 'EGYPT', waiting, sinceDay(cameBy(pos), waiting));

    const way = present(at.onTheWay);
    const went = dated(
      pos.departures.map((d) => ({ day: d.departedOn, lines: d.lines })),
    );
    put(outOfChina ? 'TO_UAE' : 'TO_EGYPT', way, sinceDay(went, way));

    const still = present(at.atOrigin);
    if (outOfChina) {
      put('CHINA', still);
      continue;
    }
    // A handover names no products, so a line's own pieces are with the
    // forwarder for certain only when everything that waited was handed over.
    const lots = legHandovers(cycle, position, pos.legId);
    const handed = lots?.handovers.find((h) => h.open && h.toCome !== 0);
    if (lots && handed && !lots.stillInUae && !lots.withForwarderUnknown) {
      put('TO_EGYPT', still, handed.handedOverOn);
    } else {
      put(
        handed ? 'UAE_OR_TO_EGYPT' : 'UAE',
        still,
        sinceDay(cameBy(position.legs[i - 1]), still),
      );
    }
  }
  // On no leg yet: still where the cycle starts.
  put(legLeavesFrom(cycle.originType, 1), left);
  return parts;
}

/** Every product's pieces still to come on one cycle. */
function comingOn(shipment: ShipmentAndPosition): Map<string, ComingOrder> {
  const { cycle, position } = shipment;
  const found = new Map<string, ComingOrder>();
  // A draft is not an order yet (§15).
  for (const po of cycle.purchaseOrders.filter((o) => o.status !== 'DRAFT')) {
    const orderedOn = positionDay(po.orderedOn);
    for (const { id, productId } of po.items) {
      const line = position.lines.find((l) => l.purchaseOrderItemId === id)!;
      const missing = cycle.shippingLegs.reduce(
        (s, leg) => s + missingOn(leg, id),
        0,
      );
      const parts = partsOf(
        shipment,
        id,
        orderedOn,
        milli(line.ordered) - milli(line.received) - milli(line.lost) - missing,
      );
      const order = found.get(productId) ?? {
        cycleId: cycle.id,
        cycleCode: cycle.code,
        fromChina: legLeavesFrom(cycle.originType, 1) === 'CHINA',
        orderedOn,
        ordered: 0,
        received: 0,
        missing: 0,
        pieces: 0,
        parts: [],
      };
      found.set(productId, order);
      if (orderedOn < order.orderedOn) order.orderedOn = orderedOn;
      order.ordered += milli(line.ordered);
      order.received += milli(line.received);
      order.missing += missing;
      for (const p of parts) {
        order.pieces += p.pieces;
        const same = order.parts.find((x) => x.place === p.place);
        if (!same) {
          order.parts.push(p);
          continue;
        }
        same.pieces += p.pieces;
        if (p.since < same.since) {
          same.since = p.since;
          same.sinceOrdered = p.sinceOrdered;
        }
      }
    }
  }
  return new Map(
    [...found]
      .filter(([, o]) => o.pieces > 0)
      .map(([productId, o]) => [
        productId,
        {
          ...o,
          ordered: units(o.ordered),
          received: units(o.received),
          missing: units(o.missing),
          pieces: units(o.pieces),
          parts: o.parts
            .map((p) => ({ ...p, pieces: units(p.pieces) }))
            .sort((a, b) => rank(a) - rank(b)),
        },
      ]),
  );
}

const rank = (p: ComingPart) => COMING_PLACES.indexOf(p.place);

/** Each product's orders still to come: the closest first, then the oldest. */
export function comingOrdersOf(
  shipments: readonly ShipmentAndPosition[],
): Map<string, ComingOrder[]> {
  const byProduct = new Map<string, ComingOrder[]>();
  for (const s of shipments) {
    for (const [productId, order] of comingOn(s)) {
      byProduct.set(productId, [...(byProduct.get(productId) ?? []), order]);
    }
  }
  for (const orders of byProduct.values()) {
    orders.sort(
      (a, b) =>
        rank(a.parts[0]) - rank(b.parts[0]) ||
        a.orderedOn.localeCompare(b.orderedOn) ||
        a.cycleCode.localeCompare(b.cycleCode),
    );
  }
  return byProduct;
}

export function firstComing(
  orders: readonly ComingOrder[] | undefined,
): ComingFirst | null {
  const first = orders?.[0]?.parts[0];
  if (!first) return null;
  const all = orders.reduce((s, o) => s + milli(o.pieces), 0);
  return { ...first, more: units(all - milli(first.pieces)) };
}

/** The orders still to come of these products, their cycles read in one query. */
export async function comingOrdersFor(
  db: Pick<Prisma.TransactionClient, 'importCycle'>,
  productIds: readonly string[],
): Promise<Map<string, ComingOrder[]>> {
  if (!productIds.length) return new Map();
  return comingOrdersOf(
    await loadShipments(db, {
      status: { notIn: [...CLOSED_CYCLE_STATUSES] as CycleStatus[] },
      purchaseOrders: {
        some: {
          status: { not: 'DRAFT' },
          items: { some: { productId: { in: [...productIds] } } },
        },
      },
    }),
  );
}
