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
    // Holds are written in one place, `holdUnits` (FIFO over the free units);
    // a portal request and a public shop order (§24) both call it. Each caller
    // must lock the batches before it, in the same file.
    const holds = files.filter((f) =>
      /inventoryReservation\.create\(/.test(f.text),
    );
    expect(holds.map((f) => f.path)).toEqual(['common/batch-stock.ts']);
    const callers = files.filter(
      (f) => f.path !== 'common/batch-stock.ts' && /holdUnits\(/.test(f.text),
    );
    expect(callers.map((f) => f.path).sort()).toEqual([
      'modules/portal/order-requests.service.ts',
      'modules/shop/shop-orders.service.ts',
    ]);
    for (const f of callers) {
      const lock = f.text.indexOf('lockBatchesOf(tx');
      const write = f.text.indexOf('holdUnits(');
      expect(lock).toBeGreaterThan(-1);
      expect(lock).toBeLessThan(write);
    }
  });

  /**
   * The whole class, not the instances found so far (review of PR #15): a
   * write to a batch row — taking, putting back, re-costing, deleting — in a
   * function that has not locked the batches first meets a sale holding them
   * in id order, and Postgres breaks the deadlock by failing one. Each write
   * site must sit in a function that calls `lockBatches`/`lockBatchesOf`
   * before it, or in a helper whose every caller in the file does, before
   * calling it.
   */
  it('every write to inventory_batches comes after a batch lock in its function (or every caller’s)', () => {
    const sites = writeSites();
    // The scan sees the writes it is meant to (not a vacuous pass).
    expect(sites.map((s) => s.where)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^modules\/sales\/sales\.service\.ts#drawFifo/),
        expect.stringMatching(/^modules\/sales\/sales\.service\.ts#sampleBack/),
        expect.stringMatching(
          /^modules\/sales\/sales\.service\.ts#cancelOrder/,
        ),
        expect.stringMatching(/^modules\/costing\/leg-recost\.ts#recost/),
        expect.stringMatching(
          /^modules\/stock-transfers\/stock-transfers\.service\.ts#undo/,
        ),
        expect.stringMatching(
          /^modules\/stock-transfers\/stock-transfers\.service\.ts#create/,
        ),
        expect.stringMatching(
          /^modules\/inventory\/stock-damages\.service\.ts#mark/,
        ),
        expect.stringMatching(
          /^modules\/inventory\/stock-damages\.service\.ts#undo/,
        ),
        expect.stringMatching(/^modules\/returns\/returns\.service\.ts#create/),
      ]),
    );
    expect(sites.filter((s) => !s.locked).map((s) => s.where)).toEqual([]);
  });

  it('the lock check itself: a helper is fine only when every caller locks before calling it', () => {
    const text = [
      'export class S {',
      '  async good(tx) {',
      '    await lockBatches(tx, ids);',
      '    await this.back(tx);',
      '  }',
      '  async bad(tx) {',
      '    await this.back(tx);',
      '  }',
      '  private async back(tx) {',
      '    await tx.inventoryBatch.update({});',
      '  }',
      '}',
    ].join('\n');
    expect(
      writeSites([{ path: 'x.ts', text }]).map((s) => [s.where, s.locked]),
    ).toEqual([['x.ts#back:10', false]]);
    const fixed = text.replace(
      '  async bad(tx) {\n',
      '  async bad(tx) {\n    await lockBatchesOf(tx, ids);\n',
    );
    expect(writeSites([{ path: 'x.ts', text: fixed }])[0].locked).toBe(true);
  });
});

/** Every write to a batch row in shipped code, and whether it is locked first. */
function writeSites(scan = files) {
  const WRITE =
    /\binventoryBatch\.(?:update|updateMany|delete|deleteMany|upsert)\(|\btakeFromBatch\(/g;
  const LOCK = /\block(?:Batches|BatchesOf)\(/;
  const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return']);
  const out: { where: string; locked: boolean }[] = [];
  for (const f of scan) {
    if (f.path === 'common/batch-stock.ts') continue;
    const headers = [
      ...f.text.matchAll(
        /^ {2}(?:(?:private|public|protected|static|async)\s+)*(\w+)\s*\(/gm,
      ),
      ...f.text.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/gm),
    ]
      .filter((m) => !KEYWORDS.has(m[1]))
      .map((m) => ({ name: m[1], at: m.index }))
      .sort((a, b) => a.at - b.at);
    const enclosing = (at: number) => headers.filter((h) => h.at < at).pop();
    const lockedAt = (
      at: number,
      seen: Set<string>,
      depth: number,
    ): boolean => {
      const fn = enclosing(at);
      if (!fn) return false;
      if (LOCK.test(f.text.slice(fn.at, at))) return true;
      if (depth > 4 || seen.has(fn.name)) return false;
      seen.add(fn.name);
      const calls = [
        ...f.text.matchAll(new RegExp(`(?:this\\.|\\b)${fn.name}\\(`, 'g')),
      ].filter((c) => c.index !== fn.at && enclosing(c.index)?.at !== fn.at);
      return (
        calls.length > 0 &&
        calls.every((c) => lockedAt(c.index, new Set(seen), depth + 1))
      );
    };
    for (const m of f.text.matchAll(WRITE)) {
      const fn = enclosing(m.index);
      const line = f.text.slice(0, m.index).split('\n').length;
      out.push({
        where: `${f.path}#${fn?.name ?? '?'}:${line}`,
        locked: lockedAt(m.index, new Set(), 0),
      });
    }
  }
  return out;
}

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
