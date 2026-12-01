/**
 * Where a cycle's goods are, in the owner's words (I3, layout A, 2026-10-11):
 * in China, on the way to the UAE, in the UAE, on the way to Egypt, in Egypt,
 * sold — and lost, when anything was.
 *
 * Nothing here is new arithmetic about the shipment. Every figure comes from
 * the server's `shipmentPosition` (per leg and order line: waiting at the
 * origin, on the way, lost, received, waiting to be received) and from the
 * cycle's batches for what was sold; this only decides which place each of
 * those numbers is (`legLinePlaces`). Goods can leave in parts (L8,
 * 2026-10-12): what has not left a leg's origin is still AT that origin — in
 * China for a China cycle's first leg, in the UAE for the leg to Egypt — and
 * only what has left is on the way.
 *
 *   China cycle:  leg 1 China → UAE,  leg 2 UAE → Egypt
 *   UAE direct:   leg 1 UAE → Egypt
 *
 * Every unit ordered is in exactly one place, so the places always add up to
 * what was ordered (lost is its own place). Pure: no clock, no requests.
 *
 * Samples are their own place (owner 2026-12-01, "yes show samples as their
 * own stage"): units out at shops on open samples orders left the shelf like a
 * sale, but nobody bought them. The server counts them per batch
 * (`atShopsQty`, from common/samples-out.ts — the same count Inventory's "At
 * shops" and the settlement gate read) and they move from Sold to At shops.
 *
 * Leftovers moved to another cycle at their cost (§8, L5) are a place of their
 * own on the cycle that gave them — **moved** — so its units still add up to
 * what it ordered. On the cycle that took them they are not part of what it
 * ordered: they are listed apart, per cycle they came from (`fromCycles`).
 *
 * A UAE leg in handovers (§1, owner 2026-11-20: "fix wording"): pieces handed
 * to the forwarder are on the way to Egypt, but a handover names no products,
 * so the position still counts them as waiting in the UAE. The cycle's totals
 * move the server's count of them (`shipment.handedOver.withForwarder`) from
 * In UAE to To Egypt, so the cards agree with the leg card; per product they
 * stay where they are — which products is known only as they arrive — and the
 * table says "In UAE or with the forwarder" (`withForwarder` below).
 */

import { num, type Shipment, type ShipmentLeg, type ShipmentLegLine } from '@/components/shipment/shipment-model';

export interface GoodsBuckets {
  ordered: number;
  /** Ordered, and the leg out of China has not left. */
  inChina: number;
  /** On a China cycle's first leg after it left. */
  toUae: number;
  /** In Dubai: delivered by leg 1 (or ordered, on a UAE-direct cycle) and not yet on a leg that has left. */
  inUae: number;
  /** On the leg to Egypt after it left. */
  toEgypt: number;
  /** Delivered to Egypt and not sold: on the shelf, plus `notCheckedIn`. */
  inEgypt: number;
  /** Part of `inEgypt`: delivered to Egypt, not yet received into stock. */
  notCheckedIn: number;
  /**
   * Units of this cycle's batches out at shops on open samples orders (§4,
   * owner 2026-12-01): off the shelf, not sold.
   */
  atShops: number;
  /** Units of this cycle's batches that have left the shelf through a sale. */
  sold: number;
  lost: number;
  /**
   * Part of `lost`: units of this cycle's batches damaged in storage and
   * written off (§3, 2026-11-28) — received, then lost on the shelf.
   */
  damaged: number;
  /** Leftovers moved to another cycle at their cost (§8, L5), by transfers that stand. */
  moved: number;
}

/** Stock another cycle moved into this one, per cycle it came from (§8, L5). */
export interface FromCycle {
  cycleId: string;
  cycleCode: string;
  /** Units moved in, by transfers that stand. */
  units: number;
  /** Of those, still on this cycle's shelf. */
  onShelf: number;
  /** Of those, sold from here. */
  sold: number;
  /** Of those, moved on again to a third cycle. */
  movedOn: number;
  /**
   * Of those, out at shops as samples — moved while there (§8, owner
   * 2026-12-01) or left at a shop from here since; not sold.
   */
  atShops: number;
}

export interface ProductLocation extends GoodsBuckets {
  productId: string;
  productName: string;
  productNameAr?: string | null;
}

export interface GoodsLocation {
  /** A UAE-direct cycle has no China or To-UAE place at all. */
  direct: boolean;
  totals: GoodsBuckets;
  products: ProductLocation[];
  /** Leftovers moved in from other cycles — outside `ordered`. */
  fromCycles: FromCycle[];
  /** Pieces with the forwarder, counted in `totals.toEgypt` and per product still in `inUae`. */
  withForwarder: number;
  /** Open handovers with no count: an unknown number more is with the forwarder. */
  withForwarderUnknown: number;
}

/** The batch fields this reads — `GET /cycles/:id` returns them on `inventoryBatches`. */
export interface LocationBatch {
  /** Needed to tell which batch a transfer took units from. */
  id?: string;
  productId: string;
  receivedQty: number | string;
  remainingQty: number | string;
  /** Set on a batch another cycle moved in (§8, L5): not this cycle's own order. */
  transferredFromBatchId?: string | null;
  /** Units of it damaged in storage that stand (§3, 2026-11-28). */
  damagedQty?: number | string;
  /**
   * Units of it out at shops on open samples orders (§4, owner 2026-12-01) —
   * `GET /cycles/:id` counts them with common/samples-out.ts. Absent: none.
   */
  atShopsQty?: number | string;
}

/** The parts of `GET /cycles/:id/transfers` this reads. */
export interface LocationTransfer {
  status: string;
  fromCycle: { id: string; code: string };
  toCycle: { id: string; code: string };
  lines: { sourceBatchId: string; destBatchId: string | null; qty: number | string }[];
  /** The keep-open move into the cycle's own remainder (§8, 2026-12-01). */
  keptOpen?: boolean;
}

const PLACES = ['ordered', 'inChina', 'toUae', 'inUae', 'toEgypt', 'inEgypt', 'notCheckedIn', 'atShops', 'sold', 'lost', 'damaged', 'moved'] as const;

/** Whole thousandths — the precision quantities are stored at — so sums stay exact. */
const milli = (v: unknown) => Math.round(num(v) * 1000);
const fromMilli = (m: number) => m / 1000;
const zero = (): GoodsBuckets => ({
  ordered: 0, inChina: 0, toUae: 0, inUae: 0, toEgypt: 0, inEgypt: 0, notCheckedIn: 0, atShops: 0, sold: 0, lost: 0, damaged: 0, moved: 0,
});

/** The places in milli-units, then the same in units. */
function toUnits(b: GoodsBuckets): GoodsBuckets {
  const out = zero();
  for (const k of PLACES) out[k] = fromMilli(b[k]);
  return out;
}

export function locateGoods(input: {
  originType: string;
  shipment: (Pick<Shipment, 'lines' | 'legs'> & Partial<Pick<Shipment, 'handedOver'>>) | undefined;
  batches: LocationBatch[];
  /** Transfers out of and into this cycle; only those that stand are counted. */
  transfers?: { out: LocationTransfer[]; in: LocationTransfer[] };
}): GoodsLocation {
  const direct = input.originType === 'UAE_DIRECT';
  const lines = input.shipment?.lines ?? [];
  const legs = [...(input.shipment?.legs ?? [])].sort((a, b) => a.sequence - b.sequence);

  // Per product, in milli-units, with the product's received total kept apart
  // until sold is known.
  const byProduct = new Map<string, { name: string; nameAr?: string | null; b: GoodsBuckets; received: number }>();
  const productOf = new Map<string, string>();
  for (const line of lines) {
    const key = line.productId ?? line.purchaseOrderItemId;
    productOf.set(line.purchaseOrderItemId, key);
    if (!byProduct.has(key)) byProduct.set(key, { name: line.productName ?? '—', nameAr: line.productNameAr ?? null, b: zero(), received: 0 });
    byProduct.get(key)!.b.ordered += milli(line.ordered);
  }

  for (const leg of legs) {
    // Which stretch this leg is: out of China, or into Egypt.
    const outOfChina = !direct && leg.sequence === 1;
    for (const l of leg.lines) {
      const p = byProduct.get(productOf.get(l.purchaseOrderItemId) ?? '');
      if (!p) continue;
      const places = legLinePlaces(leg, l, outOfChina);
      for (const k of Object.keys(places) as (keyof GoodsBuckets)[]) p.b[k] += places[k] ?? 0;
      p.b.lost += milli(l.lost);
      if (leg.isLast) {
        const waiting = milli(l.waiting ?? 0);
        if (outOfChina) {
          // A China cycle whose second leg is not recorded yet: what leg 1
          // delivered is sitting in Dubai, not waiting in Egypt.
          p.b.inUae += waiting;
        } else {
          p.b.notCheckedIn += waiting;
        }
        p.received += milli(l.received ?? 0);
      }
    }
  }

  // Moved out, per source batch, by transfers that stand (§8, L5).
  const standing = (ts: LocationTransfer[] | undefined) => (ts ?? []).filter((t) => t.status === 'ACTIVE');
  const movedOutOf = new Map<string, number>();
  for (const t of standing(input.transfers?.out)) {
    for (const l of t.lines) movedOutOf.set(l.sourceBatchId, (movedOutOf.get(l.sourceBatchId) ?? 0) + milli(l.qty));
  }

  // Sold: what left this cycle's shelves through a sale, per product. A sale
  // takes units off `remainingQty`; a cancelled sale or a return to stock puts
  // them back; a move to another cycle takes them off too, and is `moved`.
  // Batches moved in from another cycle are not this cycle's order.
  // Damaged in storage takes units off `remainingQty` too, and is not a sale.
  // Nor are samples out at shops (owner 2026-12-01): they are At shops.
  const soldByProduct = new Map<string, number>();
  const atShopsByProduct = new Map<string, number>();
  const movedByProduct = new Map<string, number>();
  const damagedByProduct = new Map<string, number>();
  for (const batch of input.batches) {
    if (batch.transferredFromBatchId) continue;
    const moved = batch.id ? (movedOutOf.get(batch.id) ?? 0) : 0;
    const damaged = milli(batch.damagedQty ?? 0);
    const off = Math.max(0, milli(batch.receivedQty) - milli(batch.remainingQty) - moved - damaged);
    const atShops = Math.min(off, Math.max(0, milli(batch.atShopsQty ?? 0)));
    soldByProduct.set(batch.productId, (soldByProduct.get(batch.productId) ?? 0) + off - atShops);
    atShopsByProduct.set(batch.productId, (atShopsByProduct.get(batch.productId) ?? 0) + atShops);
    movedByProduct.set(batch.productId, (movedByProduct.get(batch.productId) ?? 0) + moved);
    damagedByProduct.set(batch.productId, (damagedByProduct.get(batch.productId) ?? 0) + damaged);
  }

  const products: ProductLocation[] = [];
  const totals = zero();
  for (const [productId, p] of byProduct) {
    const moved = Math.min(p.received, movedByProduct.get(productId) ?? 0);
    const damaged = Math.min(p.received - moved, damagedByProduct.get(productId) ?? 0);
    const atShops = Math.min(p.received - moved - damaged, atShopsByProduct.get(productId) ?? 0);
    const sold = Math.min(p.received - moved - damaged - atShops, soldByProduct.get(productId) ?? 0);
    p.b.atShops = atShops;
    p.b.sold = sold;
    p.b.moved = moved;
    p.b.damaged = damaged;
    p.b.lost += damaged;
    p.b.inEgypt = p.received - atShops - sold - moved - damaged + p.b.notCheckedIn;

    // Whatever no leg accounts for has not been put on one: it is still where
    // the cycle starts. With every leg recorded this is zero.
    const placed = p.b.inChina + p.b.toUae + p.b.inUae + p.b.toEgypt + p.b.inEgypt + p.b.atShops + p.b.sold + p.b.lost + p.b.moved;
    const unplaced = p.b.ordered - placed;
    if (unplaced > 0) {
      if (direct) p.b.inUae += unplaced;
      else p.b.inChina += unplaced;
    }

    for (const k of PLACES) totals[k] += p.b[k];
    products.push({ productId, productName: p.name, productNameAr: p.nameAr ?? null, ...toUnits(p.b) });
  }

  // Moved in from other cycles: per cycle it came from, what is still here,
  // what sold, what was moved on again.
  const batchById = new Map(input.batches.filter((b) => b.id).map((b) => [b.id!, b]));
  const from = new Map<string, FromCycle>();
  for (const t of standing(input.transfers?.in)) {
    const f = from.get(t.fromCycle.id) ?? {
      cycleId: t.fromCycle.id, cycleCode: t.fromCycle.code, units: 0, onShelf: 0, sold: 0, movedOn: 0, atShops: 0,
    };
    for (const l of t.lines) {
      const units = milli(l.qty);
      const dest = l.destBatchId ? batchById.get(l.destBatchId) : undefined;
      const onShelf = dest ? Math.min(units, milli(dest.remainingQty)) : 0;
      const movedOn = dest?.id ? Math.min(units - onShelf, movedOutOf.get(dest.id) ?? 0) : 0;
      // Damaged here in storage is not sold here (§3, 2026-11-28).
      const damaged = dest ? Math.min(units - onShelf - movedOn, milli(dest.damagedQty ?? 0)) : 0;
      // At a shop as samples is not sold here either (§8, 2026-12-01).
      const atShops = dest ? Math.min(units - onShelf - movedOn - damaged, Math.max(0, milli(dest.atShopsQty ?? 0))) : 0;
      f.units += units;
      f.onShelf += onShelf;
      f.movedOn += movedOn;
      f.atShops += atShops;
      f.sold += Math.max(0, units - onShelf - movedOn - damaged - atShops);
    }
    from.set(t.fromCycle.id, f);
  }
  const fromCycles = [...from.values()].map((f) => ({
    ...f,
    units: fromMilli(f.units),
    onShelf: fromMilli(f.onShelf),
    sold: fromMilli(f.sold),
    movedOn: fromMilli(f.movedOn),
    atShops: fromMilli(f.atShops),
  }));

  // With the forwarder: on the way to Egypt in the cycle's totals (the
  // server's figure, never more than what waits in the UAE).
  const handed = input.shipment?.handedOver;
  const withForwarder = Math.min(milli(handed?.withForwarder ?? 0), totals.inUae);
  totals.inUae -= withForwarder;
  totals.toEgypt += withForwarder;

  return {
    direct,
    totals: toUnits(totals),
    products,
    fromCycles,
    withForwarder: fromMilli(withForwarder),
    withForwarderUnknown: handed?.withForwarderUnknown ?? 0,
  };
}

/**
 * Where one leg line's goods that have not arrived are, in milli-units (L8):
 * what waits at the leg's origin is at that place (in China out of China, in
 * the UAE on the leg to Egypt); what has left is on the way to the leg's end.
 *
 * A server from before L8 sends no `atOrigin`: a leg that had left then read as
 * everything on the way, and one that had not as everything still at origin.
 */
export function legLinePlaces(
  leg: Pick<ShipmentLeg, 'departedOn' | 'status'>,
  line: Pick<ShipmentLegLine, 'onTheWay' | 'atOrigin'>,
  outOfChina: boolean,
): Partial<GoodsBuckets> {
  let atOrigin = milli(line.atOrigin);
  let onTheWay = milli(line.onTheWay);
  if (line.atOrigin === undefined) {
    const departed = !!leg.departedOn || leg.status !== 'PENDING';
    atOrigin = departed ? 0 : onTheWay;
    onTheWay = departed ? onTheWay : 0;
  }
  return outOfChina ? { inChina: atOrigin, toUae: onTheWay } : { inUae: atOrigin, toEgypt: onTheWay };
}

/** The places that add up to `ordered` — `notCheckedIn` is inside `inEgypt`, so it is not one. */
export const LOCATION_PLACES = ['inChina', 'toUae', 'inUae', 'toEgypt', 'inEgypt', 'atShops', 'sold', 'lost', 'moved'] as const;
