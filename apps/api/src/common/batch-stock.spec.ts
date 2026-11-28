import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { BadRequestException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access
import { Prisma } from '@prisma/client';
import {
  freeOnBatch,
  liveHeldByBatch,
  lockBatches,
  lockBatchesOf,
  takeFromBatch,
} from './batch-stock';

/**
 * Stock never goes below zero (BUSINESS_LOGIC §3, owner 2026-11-29).
 *
 * The races themselves are pinned against Postgres in
 * `modules/sales/stock-race.db.spec.ts`. This file keeps the class from coming
 * back: confirming a sale took units with a plain `decrement` on a stale read,
 * and the next writer to do the same would pass every feature test there is.
 */

const SRC = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    // Tests and their fakes may model a decrement; only shipped code counts.
    if (!name.endsWith('.ts') || /spec\.ts$/.test(name)) return [];
    return [path];
  });
}

const files = sources(SRC).map((path) => ({
  path: relative(SRC, path),
  text: readFileSync(path, 'utf8'),
}));

describe('stock is only taken one way (static)', () => {
  it('finds the shipped code (the scan is not looking at nothing)', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.map((f) => f.path)).toContain(
      'modules/sales/sales.service.ts',
    );
  });

  it('no file but common/batch-stock.ts decrements saleableQty or remainingQty', () => {
    const plain = /\b(saleableQty|remainingQty)\s*:\s*\{\s*decrement\b/;
    const offenders = files
      .filter((f) => f.path !== 'common/batch-stock.ts')
      .filter((f) => plain.test(f.text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('no raw SQL updates inventory_batches outside common/batch-stock.ts', () => {
    const raw = /UPDATE\s+"?inventory_batches"?/i;
    const offenders = files
      .filter((f) => f.path !== 'common/batch-stock.ts')
      .filter((f) => raw.test(f.text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('every file that writes a hold locks the batches first', () => {
    const holds = files.filter((f) =>
      /inventoryReservation\.create\(/.test(f.text),
    );
    expect(holds.map((f) => f.path)).toEqual([
      'modules/portal/order-requests.service.ts',
    ]);
    for (const f of holds) {
      const lock = f.text.indexOf('lockBatchesOf(tx');
      const write = f.text.indexOf('inventoryReservation.create(');
      expect(lock).toBeGreaterThan(-1);
      expect(lock).toBeLessThan(write);
    }
  });

  it('every file that calls takeFromBatch also locks the batch rows', () => {
    const takers = files.filter(
      (f) =>
        f.path !== 'common/batch-stock.ts' && /takeFromBatch\(/.test(f.text),
    );
    expect(takers.map((f) => f.path).sort()).toEqual([
      'modules/inventory/stock-damages.service.ts',
      'modules/sales/sales.service.ts',
      'modules/stock-transfers/stock-transfers.service.ts',
    ]);
    for (const f of takers) expect(f.text).toMatch(/lockBatches(Of)?\(/);
  });
});

describe('freeOnBatch — what any writer may take from a batch', () => {
  const D = (v: number) => new Prisma.Decimal(v);
  it('sellable less live holds', () => {
    expect(
      freeOnBatch({
        verificationStatus: 'VERIFIED',
        saleableQty: 10,
        heldQty: 4,
      }).toNumber(),
    ).toBe(6);
  });
  it('an unverified batch has nothing on the shelf', () => {
    expect(
      freeOnBatch({
        verificationStatus: 'PENDING',
        saleableQty: 10,
        heldQty: 0,
      }).toNumber(),
    ).toBe(0);
  });
  it('fully held is zero, and holds beyond the shelf never go negative', () => {
    expect(
      freeOnBatch({
        verificationStatus: 'VERIFIED',
        saleableQty: 5,
        heldQty: 5,
      }).toNumber(),
    ).toBe(0);
    expect(
      freeOnBatch({
        verificationStatus: 'VERIFIED',
        saleableQty: D(2),
        heldQty: D(7),
      }).toNumber(),
    ).toBe(0);
  });
});

describe('takeFromBatch — the one decrement', () => {
  function db(count: number) {
    const updateMany = jest.fn(() => Promise.resolve({ count }));
    return { db: { inventoryBatch: { updateMany } } as never, updateMany };
  }
  const refuse = () => new BadRequestException({ code: 'INSUFFICIENT_STOCK' });

  it('is guarded on both counters, and only decrements by the qty asked', async () => {
    const { db: tx, updateMany } = db(1);
    await takeFromBatch(tx, 'b1', 3, refuse);
    const call = (updateMany.mock.calls as unknown[][])[0][0] as {
      where: {
        id: string;
        saleableQty: { gte: Prisma.Decimal };
        remainingQty: { gte: Prisma.Decimal };
      };
      data: {
        saleableQty: { decrement: Prisma.Decimal };
        remainingQty: { decrement: Prisma.Decimal };
      };
    };
    expect(call.where.id).toBe('b1');
    expect(call.where.saleableQty.gte.toNumber()).toBe(3);
    expect(call.where.remainingQty.gte.toNumber()).toBe(3);
    expect(call.data.saleableQty.decrement.toNumber()).toBe(3);
    expect(call.data.remainingQty.decrement.toNumber()).toBe(3);
  });

  it('refuses with the caller’s coded error when the batch no longer has them', async () => {
    const { db: tx } = db(0);
    await expect(takeFromBatch(tx, 'b1', 3, refuse)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('zero or less takes nothing and writes nothing', async () => {
    const { db: tx, updateMany } = db(0);
    await takeFromBatch(tx, 'b1', 0, refuse);
    await takeFromBatch(tx, 'b1', -2, refuse);
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe('the batch locks', () => {
  it('lock once, in ascending id order, without duplicates', async () => {
    const queryRaw = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    await lockBatches({ $queryRaw: queryRaw } as never, ['c', 'a', 'b', 'a']);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(queryRaw.mock.calls[0][1]).toEqual(['a', 'b', 'c']);
    expect((queryRaw.mock.calls[0][0] as string[]).join('?')).toMatch(
      /ORDER BY id\s+FOR UPDATE/,
    );
  });

  it('nothing to lock asks nothing', async () => {
    const queryRaw = jest.fn(() => Promise.resolve([]));
    await lockBatches({ $queryRaw: queryRaw } as never, []);
    await lockBatchesOf({ $queryRaw: queryRaw } as never, []);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('products: every batch of them, by product id, in id order', async () => {
    const queryRaw = jest.fn((..._args: unknown[]) => Promise.resolve([]));
    await lockBatchesOf({ $queryRaw: queryRaw } as never, ['p2', 'p1']);
    expect(queryRaw.mock.calls[0][1]).toEqual(['p1', 'p2']);
    expect((queryRaw.mock.calls[0][0] as string[]).join('?')).toMatch(
      /product_id = ANY\(\?::uuid\[\]\)\s+ORDER BY id\s+FOR UPDATE/,
    );
  });
});

describe('liveHeldByBatch', () => {
  it('sums live holds per batch, and asks only for live ones', async () => {
    const findMany = jest.fn((..._args: unknown[]) =>
      Promise.resolve([
        { batchId: 'b1', qty: new Prisma.Decimal(2) },
        { batchId: 'b1', qty: new Prisma.Decimal(3) },
        { batchId: 'b2', qty: new Prisma.Decimal(1) },
      ]),
    );
    const held = await liveHeldByBatch(
      { inventoryReservation: { findMany } } as never,
      ['b2', 'b1'],
    );
    expect(held.get('b1')!.toNumber()).toBe(5);
    expect(held.get('b2')!.toNumber()).toBe(1);
    const where = (
      findMany.mock.calls[0][0] as { where: Record<string, unknown> }
    ).where;
    expect(where.status).toBe('ACTIVE');
    const live = where.OR as [{ expiresAt: null }, { expiresAt: { gt: Date } }];
    expect(live[0]).toEqual({ expiresAt: null });
    expect(live[1].expiresAt.gt).toBeInstanceOf(Date);
  });
});
