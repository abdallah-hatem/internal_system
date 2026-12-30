// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; quantities and costs must not become floats
import { Prisma } from '@prisma/client';

import {
  assertNoSamplesOut,
  daysAtShop,
  SAMPLES_LONG_DAYS,
  SAMPLES_OPEN_STATUS,
  samplesLongAtShop,
} from './samples';
import type { SampleDrawForMove } from './stock-transfers';

/**
 * Units out at shops as samples, read from the database (BUSINESS_LOGIC §4,
 * "Samples at shops", 2026-10-18).
 *
 * A unit at a shop is off the shelf (its batch's `remainingQty` already fell)
 * and not sold (its order is SAMPLES, which no revenue or COGS reader counts).
 * It is counted here, once: from the allocations of open samples orders.
 * Inventory's "At shops", the cycle's unsold stock, and the settlement gate all
 * read this, so the three cannot disagree about how many are out.
 */

type Db = {
  saleItemAllocation: Pick<
    Prisma.TransactionClient['saleItemAllocation'],
    'findMany'
  >;
};

/**
 * The allocations of open samples orders, optionally one cycle's or one
 * shop's: the one definition of "samples out" every reader below shares.
 */
function openSampleDraws(
  db: Db,
  where: Prisma.InventoryBatchWhereInput,
  order: { customerId?: string } = {},
) {
  return db.saleItemAllocation.findMany({
    where: {
      inventoryBatch: where,
      saleItem: { saleOrder: { ...order, status: SAMPLES_OPEN_STATUS } },
    },
    select: {
      id: true,
      qty: true,
      unitCostEgp: true,
      inventoryBatchId: true,
      inventoryBatch: {
        select: {
          productId: true,
          cycleId: true,
          landedUnitCostEgp: true,
          createdAt: true,
          product: { select: { name: true, nameAr: true, sku: true } },
        },
      },
      saleItem: {
        select: {
          saleOrder: {
            select: {
              id: true,
              orderNo: true,
              samplesLeftAt: true,
              customer: { select: { displayName: true } },
              branch: { select: { id: true, name: true, archivedAt: true } },
            },
          },
        },
      },
    },
  });
}

/** One product a shop holds as samples, on one samples order. */
export interface ShopSampleLine {
  productId: string;
  name: string;
  nameAr: string | null;
  sku: string;
  /** Units at the shop, as a decimal string ("1", "2.5"). */
  units: string;
}

/**
 * The branch a samples order was left at (§7, "Samples by branch", owner
 * 2026-10-27), or null when it is on the owner — no branches, no default, or
 * left before the branches existed. Archived says the branch takes no new
 * orders; its samples are still there.
 */
export interface ShopSamplesBranch {
  id: string;
  name: string;
  archived: boolean;
}

/** One open samples order at a shop, and what is on it. */
export interface ShopSamplesOrder {
  id: string;
  orderNo: string;
  /** When the samples were left; null only for a record that predates the field. */
  leftAt: Date | null;
  /** Where they were left: a branch, or null for the owner. */
  branch: ShopSamplesBranch | null;
  lines: ShopSampleLine[];
}

/**
 * What a shop holds as samples right now (§4, "New Order warns when the shop
 * holds samples", owner 2026-10-25): its open samples orders, oldest first,
 * each with every product on it and its units — read from the same draws as
 * Inventory's "At shops" and the settlement gate, so the hint, the stock and
 * the gate cannot disagree. Returned, written-off and bought samples are no
 * longer SAMPLES and are not here; another shop's are not here either.
 *
 * Each order names its branch (owner 2026-10-27, "Samples by branch"): New
 * Order groups by it and the assistant's note says it. Every branch's samples
 * are here — one owner pays for all, so which to buy is the partner's call.
 */
export async function samplesAtShop(
  db: Db,
  customerId: string,
): Promise<ShopSamplesOrder[]> {
  const draws = await openSampleDraws(db, {}, { customerId });
  const orders = new Map<
    string,
    ShopSamplesOrder & { units: Map<string, ShopSampleLine> }
  >();
  for (const d of draws) {
    const o = d.saleItem.saleOrder;
    let entry = orders.get(o.id);
    if (!entry) {
      entry = {
        id: o.id,
        orderNo: o.orderNo,
        leftAt: o.samplesLeftAt,
        branch: o.branch
          ? {
              id: o.branch.id,
              name: o.branch.name,
              archived: o.branch.archivedAt !== null,
            }
          : null,
        lines: [],
        units: new Map(),
      };
      orders.set(o.id, entry);
    }
    const { productId, product } = d.inventoryBatch;
    const line = entry.units.get(productId);
    entry.units.set(productId, {
      productId,
      name: product.name,
      nameAr: product.nameAr,
      sku: product.sku,
      units: new Prisma.Decimal(line?.units ?? 0).add(d.qty).toString(),
    });
  }
  return [...orders.values()]
    .map(({ units, ...o }) => ({
      ...o,
      lines: [...units.values()].sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort(
      (a, b) =>
        (a.leftAt?.getTime() ?? 0) - (b.leftAt?.getTime() ?? 0) ||
        a.orderNo.localeCompare(b.orderNo),
    );
}

/**
 * Units at shops and what they cost, each unit at the landed unit cost of the
 * batch it was drawn from (the allocation's `unitCostEgp`, frozen when the
 * samples were left). Optionally one cycle's or one product's batches.
 */
export async function unitsAtShopsValue(
  db: Db,
  where: Prisma.InventoryBatchWhereInput = {},
) {
  return valueOf(await openSampleDraws(db, where));
}

function valueOf(draws: Awaited<ReturnType<typeof openSampleDraws>>) {
  return {
    units: draws.reduce((s, d) => s.add(d.qty), new Prisma.Decimal(0)),
    value: draws.reduce(
      (s, d) => s.add(new Prisma.Decimal(d.qty).mul(d.unitCostEgp)),
      new Prisma.Decimal(0),
    ),
  };
}

/**
 * Samples at shops too long (`samplesLongAtShop`), for the dashboard's Needs
 * attention (§12, owner 2026-12-30): how many units on how many orders, and
 * the order that has been out longest.
 */
export async function samplesTooLongAtShops(db: Db, now = new Date()) {
  const late = (await openSampleDraws(db, {})).filter((d) => {
    const { samplesLeftAt } = d.saleItem.saleOrder;
    return samplesLeftAt !== null && samplesLongAtShop(samplesLeftAt, now);
  });
  const orders = [
    ...new Map(
      late.map((d) => [d.saleItem.saleOrder.id, d.saleItem.saleOrder]),
    ).values(),
  ].sort(
    (a, b) =>
      a.samplesLeftAt!.getTime() - b.samplesLeftAt!.getTime() ||
      a.orderNo.localeCompare(b.orderNo),
  );
  return {
    units: Number(valueOf(late).units),
    orders: orders.length,
    /** The limit they are over, so the screen says the server's number. */
    moreThanDays: SAMPLES_LONG_DAYS,
    first: orders[0]
      ? {
          orderId: orders[0].id,
          shop: orders[0].customer.displayName,
          days: daysAtShop(orders[0].samplesLeftAt!, now),
        }
      : null,
  };
}

/** What one customer holds as samples: goods with him and no price yet (§7c). */
export async function samplesValueAt(db: Db, customerId: string) {
  return valueOf(await openSampleDraws(db, {}, { customerId }));
}

/** Units of a cycle at shops, and what they cost: unsold stock away from the shelf. */
export function cycleUnitsAtShops(db: Db, cycleId: string) {
  return unitsAtShopsValue(db, { cycleId });
}

/** Units at shops per product and per batch, for the inventory page. */
export async function unitsAtShopsByProduct(
  db: Db,
  where: Prisma.InventoryBatchWhereInput = {},
) {
  const draws = await openSampleDraws(db, where);
  const byProduct = new Map<string, Prisma.Decimal>();
  const byBatch = new Map<string, Prisma.Decimal>();
  for (const d of draws) {
    const p = d.inventoryBatch.productId;
    byProduct.set(p, (byProduct.get(p) ?? new Prisma.Decimal(0)).add(d.qty));
    byBatch.set(
      d.inventoryBatchId,
      (byBatch.get(d.inventoryBatchId) ?? new Prisma.Decimal(0)).add(d.qty),
    );
  }
  return { byProduct, byBatch };
}

/**
 * Units of a cycle's batches that left as samples WRITTEN OFF (§4): off the
 * shelf, never sold, their cost a loss of the cycle. Per batch, so "where the
 * goods are" counts them as lost, not sold.
 */
export async function unitsWrittenOffByBatch(
  db: Db,
  where: Prisma.InventoryBatchWhereInput,
) {
  const draws = await db.saleItemAllocation.findMany({
    where: {
      inventoryBatch: where,
      saleItem: { saleOrder: { status: 'SAMPLES_WRITTEN_OFF' } },
    },
    select: { qty: true, inventoryBatchId: true },
  });
  const byBatch = new Map<string, Prisma.Decimal>();
  for (const d of draws) {
    byBatch.set(
      d.inventoryBatchId,
      (byBatch.get(d.inventoryBatchId) ?? new Prisma.Decimal(0)).add(d.qty),
    );
  }
  return byBatch;
}

/**
 * Refuse to settle a cycle while any of its units are out as samples
 * (DECIDED, owner 2026-10-18): calculate, approve, pay, and the plain move to
 * Settlement all ask this. Names how many units at which shops.
 */
export async function assertCycleHasNoSamplesOut(
  db: Db,
  cycleId: string,
  cycleCode: string,
) {
  const draws = await openSampleDraws(db, { cycleId });
  const byShop = new Map<string, Prisma.Decimal>();
  for (const d of draws) {
    const shop = d.saleItem.saleOrder.customer.displayName;
    byShop.set(shop, (byShop.get(shop) ?? new Prisma.Decimal(0)).add(d.qty));
  }
  assertNoSamplesOut(
    cycleCode,
    [...byShop.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([shop, units]) => ({ shop, units })),
  );
}

/**
 * A cycle's units out at shops, draw by draw, for moving them with its
 * leftovers (§8, owner 2026-12-01): the same open-samples draws every reader
 * above counts, so what the move offers is what the gate and Inventory see.
 */
export async function cycleSampleDraws(
  db: Db,
  cycleId: string,
): Promise<SampleDrawForMove[]> {
  const draws = await openSampleDraws(db, { cycleId });
  return draws
    .filter((d) => new Prisma.Decimal(d.qty).gt(0))
    .map((d) => ({
      allocationId: d.id,
      orderId: d.saleItem.saleOrder.id,
      orderNo: d.saleItem.saleOrder.orderNo,
      shop: d.saleItem.saleOrder.customer.displayName,
      branch: d.saleItem.saleOrder.branch?.name ?? null,
      productId: d.inventoryBatch.productId,
      productName: d.inventoryBatch.product.name,
      sku: d.inventoryBatch.product.sku,
      batchId: d.inventoryBatchId,
      qty: d.qty,
      landedUnitCostEgp: d.inventoryBatch.landedUnitCostEgp,
      batchCreatedAt: d.inventoryBatch.createdAt,
    }));
}
