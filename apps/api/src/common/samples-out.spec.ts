// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; the rows here are built by hand
import { Prisma } from '@prisma/client';

import { cycleUnitsAtShops, unitsAtShopsValue } from './samples-out';
import { SAMPLES_OPEN_STATUS } from './samples';

/**
 * What the dashboard's Stock tile shows beside its value (owner 2026-12-01):
 * units out at shops as samples, each at the landed unit cost of the batch it
 * was drawn from. The fake applies the same status filter the query sends, so
 * an order that is no longer SAMPLES drops out exactly as it does in the
 * database.
 */

const D = (v: number | string) => new Prisma.Decimal(v);

interface Draw {
  qty: number;
  unitCostEgp: number;
  batch: string;
  cycleId: string;
  status: string;
}

function dbWith(draws: Draw[]) {
  const findMany = jest.fn(
    (args: {
      where: {
        inventoryBatch: { cycleId?: string };
        saleItem: { saleOrder: { status: string } };
      };
    }) =>
      Promise.resolve(
        draws
          .filter(
            (d) =>
              d.status === args.where.saleItem.saleOrder.status &&
              (args.where.inventoryBatch.cycleId === undefined ||
                args.where.inventoryBatch.cycleId === d.cycleId),
          )
          .map((d) => ({
            qty: D(d.qty),
            unitCostEgp: D(d.unitCostEgp),
            inventoryBatchId: d.batch,
          })),
      ),
  );
  return { findMany, db: { saleItemAllocation: { findMany } } as never };
}
const db = (draws: Draw[]) => dbWith(draws).db;

const OPEN = SAMPLES_OPEN_STATUS as string;
const draw = (over: Partial<Draw>): Draw => ({
  qty: 1,
  unitCostEgp: 100,
  batch: 'b1',
  cycleId: 'c1',
  status: OPEN,
  ...over,
});

describe('units at shops, at landed cost', () => {
  it('two units from two batches of different cost: each at its own batch cost', async () => {
    const r = await unitsAtShopsValue(
      db([
        draw({ batch: 'b1', unitCostEgp: 600.25 }),
        draw({ batch: 'b2', unitCostEgp: 984.1667 }),
      ]),
    );
    expect(r.units.toString()).toBe('2');
    // 600.25 + 984.1667, not 2 × either cost and not the average.
    expect(r.value.toString()).toBe('1584.4167');
  });

  it('a draw of several units counts qty × its batch cost', async () => {
    const r = await unitsAtShopsValue(
      db([
        draw({ qty: 3, unitCostEgp: 10.5 }),
        draw({ qty: 1.5, unitCostEgp: 2 }),
      ]),
    );
    expect(r.units.toString()).toBe('4.5');
    expect(r.value.toString()).toBe('34.5');
  });

  it('nothing at shops is zero units and zero value, not an error', async () => {
    const r = await unitsAtShopsValue(db([]));
    expect(r.units.toString()).toBe('0');
    expect(r.value.toString()).toBe('0');
  });

  it.each([
    'SAMPLES_RETURNED',
    'SAMPLES_BOUGHT',
    'SAMPLES_WRITTEN_OFF',
    'CANCELLED',
  ])('a samples order that is now %s no longer counts', async (status) => {
    const r = await unitsAtShopsValue(
      db([
        draw({ status, qty: 5, unitCostEgp: 900 }),
        draw({ unitCostEgp: 50 }),
      ]),
    );
    expect(r.units.toString()).toBe('1');
    expect(r.value.toString()).toBe('50');
  });

  it('asks only for open samples orders', async () => {
    const fake = dbWith([]);
    await unitsAtShopsValue(fake.db);
    expect(fake.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          saleItem: { saleOrder: { status: SAMPLES_OPEN_STATUS } },
        }) as unknown,
      }),
    );
  });

  it("a cycle's own figure is the same reading narrowed to its batches", async () => {
    const d = db([
      draw({ cycleId: 'c1', unitCostEgp: 100 }),
      draw({ cycleId: 'c2', unitCostEgp: 40 }),
    ]);
    expect((await cycleUnitsAtShops(d, 'c2')).value.toString()).toBe('40');
    expect((await unitsAtShopsValue(d)).value.toString()).toBe('140');
  });
});
