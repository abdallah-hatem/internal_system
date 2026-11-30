// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access: the draws carry quantities as Prisma reads them
import { Prisma } from '@prisma/client';
import { SAMPLES_OPEN_STATUS } from '../../common/samples';
import { CyclesService } from './cycles.service';

/**
 * GET /cycles/:id names, per batch, the units out at shops on open samples
 * orders (§4, owner 2026-12-01: "yes show samples as their own stage"), so the
 * cycle page's "where the goods are" can move them from Sold to At shops.
 *
 * The count is common/samples-out.ts's — the one Inventory's "At shops" and
 * the settlement gate read — so this pins that the cycle asks it for its own
 * batches, open samples orders only, and hands each batch its own figure.
 */

const CYCLE = '11111111-1111-4111-8111-111111111111';

const batch = (id: string, productId: string) => ({
  id,
  productId,
  cycleId: CYCLE,
  receivedQty: new Prisma.Decimal(40),
  remainingQty: new Prisma.Decimal(25),
  damages: [],
});

const draw = (inventoryBatchId: string, productId: string, qty: number) => ({
  qty: new Prisma.Decimal(qty),
  unitCostEgp: new Prisma.Decimal(100),
  inventoryBatchId,
  inventoryBatch: {
    productId,
    cycleId: CYCLE,
    product: { name: productId, nameAr: null, sku: productId },
  },
  saleItem: {
    saleOrder: {
      id: 'so',
      orderNo: 'SO-1',
      samplesLeftAt: null,
      customer: { displayName: 'Shop' },
      branch: null,
    },
  },
});

function service(cycle: unknown, draws: unknown[]) {
  const findMany = jest.fn().mockResolvedValue(draws);
  const prisma = {
    importCycle: { findUnique: jest.fn().mockResolvedValue(cycle) },
    saleItemAllocation: { findMany },
  };
  return {
    svc: new CyclesService(prisma as never, {} as never, {} as never),
    findMany,
  };
}

const cycleWith = (batches: unknown[]) => ({
  id: CYCLE,
  code: 'CYC-1',
  status: 'SELLING',
  settlements: [],
  inventoryBatches: batches,
});

describe('GET /cycles/:id — units at shops per batch', () => {
  it('each batch carries its own units out at shops; a batch with none says 0', async () => {
    const { svc, findMany } = service(
      cycleWith([
        batch('b-1', 'p-pad'),
        batch('b-2', 'p-pad'),
        batch('b-3', 'p-chain'),
      ]),
      [
        draw('b-1', 'p-pad', 2),
        draw('b-1', 'p-pad', 1),
        draw('b-3', 'p-chain', 0.5),
      ],
    );
    const { data } = await svc.findById(CYCLE);
    const got = Object.fromEntries(
      (data.inventoryBatches as { id: string; atShopsQty: string }[]).map(
        (b) => [b.id, b.atShopsQty],
      ),
    );
    expect(got).toEqual({ 'b-1': '3', 'b-2': '0', 'b-3': '0.5' });
    // Only this cycle's batches, only open samples orders — the shared definition.
    const [[args]] = findMany.mock.calls as [
      [
        {
          where: {
            inventoryBatch: unknown;
            saleItem: { saleOrder: { status: string } };
          };
        },
      ],
    ];
    const where = args.where;
    expect(where.inventoryBatch).toEqual({ cycleId: CYCLE });
    expect(where.saleItem.saleOrder.status).toBe(SAMPLES_OPEN_STATUS);
  });

  it('a draw on another cycle’s batch is not given to any of this cycle’s batches', async () => {
    const { svc } = service(cycleWith([batch('b-1', 'p-pad')]), [
      draw('elsewhere', 'p-pad', 7),
    ]);
    const { data } = await svc.findById(CYCLE);
    expect(
      (data.inventoryBatches as { atShopsQty: string }[])[0].atShopsQty,
    ).toBe('0');
  });

  it('a cycle with no batches does not ask for samples at all', async () => {
    const { svc, findMany } = service(cycleWith([]), []);
    await svc.findById(CYCLE);
    expect(findMany).not.toHaveBeenCalled();
  });
});
