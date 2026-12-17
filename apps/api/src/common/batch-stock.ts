// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; quantities must not become floats
import { Prisma } from '@prisma/client';
import type { HttpException } from '@nestjs/common';

/**
 * Taking units off a batch, the one way it is done (BUSINESS_LOGIC §3, owner
 * 2026-11-29: stock never goes below zero).
 *
 * Confirming a sale read the batches, then took the units with a plain
 * `update … decrement` — no lock between the read and the write. Two sales at
 * once, or a sale and a damage, could both read 5 and both take 5: the batch
 * ended at -5. A shop's request held stock the same way, so holds could exceed
 * the shelf.
 *
 * Every writer that lowers `saleable_qty`/`remaining_qty` or adds a hold now:
 *
 * 1. locks the batch rows it may touch first — `lockBatches` /
 *    `lockBatchesOf`, `SELECT … FOR UPDATE` in ascending id order, so two
 *    writers meeting on the same batches queue rather than deadlock;
 * 2. reads the shelf and the live holds AFTER the lock (each statement in
 *    READ COMMITTED sees what was committed before it began, and whoever held
 *    the lock has committed by then);
 * 3. takes the units through `takeFromBatch`, a guarded `updateMany` that only
 *    matches while the batch still has them, refusing with the caller's coded
 *    error when it does not.
 *
 * The database has the last word: CHECK constraints keep both counters at or
 * above zero (migration 20261129100000_stock_never_negative). A static spec
 * (`batch-stock.spec.ts`) fails if a plain decrement of either field appears
 * anywhere else.
 *
 * Lock order: a writer that also takes a cycle's lock (`lockCycle`) takes it
 * BEFORE any batch lock. Nothing takes a batch lock and then a cycle's.
 */

type Db = Pick<
  Prisma.TransactionClient,
  '$queryRaw' | 'inventoryBatch' | 'inventoryReservation'
>;

const uniqueSorted = (ids: readonly string[]) =>
  [...new Set(ids.filter(Boolean))].sort();

/** Lock these batches for the rest of the transaction, in id order. */
export async function lockBatches(
  db: Pick<Db, '$queryRaw'>,
  batchIds: readonly string[],
): Promise<void> {
  const ids = uniqueSorted(batchIds);
  if (ids.length === 0) return;
  await db.$queryRaw`
    SELECT id FROM inventory_batches
     WHERE id = ANY(${ids}::uuid[])
     ORDER BY id
       FOR UPDATE`;
}

/**
 * Lock every batch of these products, in id order — for a writer that does
 * not yet know which batches FIFO will pick (a sale, a hold, a transfer).
 */
export async function lockBatchesOf(
  db: Pick<Db, '$queryRaw'>,
  productIds: readonly string[],
): Promise<void> {
  const ids = uniqueSorted(productIds);
  if (ids.length === 0) return;
  await db.$queryRaw`
    SELECT id FROM inventory_batches
     WHERE product_id = ANY(${ids}::uuid[])
     ORDER BY id
       FOR UPDATE`;
}

/**
 * Units held on each batch by live requests right now. A hold past its
 * deadline is not live, swept or not (as `availableByProduct` reads it).
 *
 * `exceptOrderRequestId` leaves one request's own holds out — what costing
 * that request's approval needs, since approving releases them before its
 * sale draws (`order-request-decisions.service.ts`).
 */
export async function liveHeldByBatch(
  db: Pick<Db, 'inventoryReservation'>,
  batchIds: readonly string[],
  exceptOrderRequestId?: string,
): Promise<Map<string, Prisma.Decimal>> {
  const held = new Map<string, Prisma.Decimal>();
  const ids = uniqueSorted(batchIds);
  if (ids.length === 0) return held;
  const rows = await db.inventoryReservation.findMany({
    where: {
      batchId: { in: ids },
      status: 'ACTIVE',
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      // A hold with no request is not that request's; `not` alone would
      // drop it with the NULLs.
      ...(exceptOrderRequestId
        ? {
            AND: [
              {
                OR: [
                  { orderRequestId: null },
                  { orderRequestId: { not: exceptOrderRequestId } },
                ],
              },
            ],
          }
        : {}),
    },
    select: { batchId: true, qty: true },
  });
  for (const r of rows) {
    held.set(
      r.batchId,
      (held.get(r.batchId) ?? new Prisma.Decimal(0)).add(r.qty),
    );
  }
  return held;
}

/**
 * What a writer may take from a batch: what is on its shelf less what is held
 * for a shop's request — a hold is a promise. A batch not yet checked has
 * nothing on the shelf. Never negative.
 */
export function freeOnBatch(b: {
  verificationStatus: string;
  saleableQty: Prisma.Decimal.Value;
  heldQty: Prisma.Decimal.Value;
}): Prisma.Decimal {
  if (b.verificationStatus !== 'VERIFIED') return new Prisma.Decimal(0);
  const free = new Prisma.Decimal(b.saleableQty).sub(b.heldQty);
  return free.isNegative() ? new Prisma.Decimal(0) : free;
}

/**
 * Take `qty` off a batch's shelf — sellable and in the room — or refuse.
 *
 * The only place either counter is decremented. Guarded: it matches only
 * while the batch still has the units, so even a caller that skipped the lock
 * cannot take a batch below zero; it gets `refusal()` instead.
 */
export async function takeFromBatch(
  db: Pick<Db, 'inventoryBatch'>,
  batchId: string,
  qty: Prisma.Decimal.Value,
  refusal: () => HttpException,
): Promise<void> {
  const n = new Prisma.Decimal(qty);
  if (n.lte(0)) return;
  const taken = await db.inventoryBatch.updateMany({
    where: {
      id: batchId,
      saleableQty: { gte: n },
      remainingQty: { gte: n },
    },
    data: {
      saleableQty: { decrement: n },
      remainingQty: { decrement: n },
      version: { increment: 1 },
    },
  });
  if (taken.count !== 1) throw refusal();
}

/**
 * Set `wanted` units of each product aside, oldest batch first — a shop's
 * request (portal) or a rider's shop order (§24). The one definition of taking
 * a hold: FIFO, as a sale allocates, so a hold sits on the units the order
 * would have taken; and only what is free on each batch, since an earlier hold
 * may already be on part of it.
 *
 * The caller has locked the products' batches (`lockBatchesOf`) and checked
 * availability in the same transaction. If the batches still cannot cover it,
 * something changed under us and `refusal()` is thrown rather than holding
 * less than was asked for.
 */
export async function holdUnits(
  db: Pick<Db, 'inventoryBatch' | 'inventoryReservation'>,
  owner: { orderRequestId: string } | { shopOrderId: string },
  wanted: Map<string, Prisma.Decimal>,
  expiresAt: Date | null,
  refusal: () => HttpException,
): Promise<void> {
  for (const [productId, qty] of wanted) {
    let remaining = new Prisma.Decimal(qty);
    const batches = await db.inventoryBatch.findMany({
      where: {
        productId,
        verificationStatus: 'VERIFIED',
        saleableQty: { gt: 0 },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const held = await liveHeldByBatch(
      db,
      batches.map((b) => b.id),
    );
    for (const batch of batches) {
      if (remaining.lte(0)) break;
      const free = freeOnBatch({
        verificationStatus: batch.verificationStatus,
        saleableQty: batch.saleableQty,
        heldQty: held.get(batch.id) ?? 0,
      });
      if (free.lte(0)) continue;
      const take = Prisma.Decimal.min(free, remaining);
      await db.inventoryReservation.create({
        data: {
          batchId: batch.id,
          ...owner,
          qty: take,
          expiresAt,
          status: 'ACTIVE',
        },
      });
      remaining = remaining.sub(take);
    }
    if (remaining.gt(0)) throw refusal();
  }
}
