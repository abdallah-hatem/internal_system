/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- the fake database's rows are untyped records, as Prisma's argument objects are */
import { InventoryService } from './inventory.service';

/**
 * The Inventory list's filters (owner 2026-12-01: "in inventory tab there are
 * no filters at all, need to filter by category, samples, available, low
 * etc"): Category, Stock (available / low / out) and Samples (with). They are
 * applied before paging, so the count follows them, and a value the
 * list does not offer is a 400, never a 500.
 *
 * The fake database applies the one part of `where` the filters write — the
 * category — so a test fails if the service stops sending it.
 */

const CAT_A = '11111111-1111-4111-8111-111111111111';
const CAT_B = '22222222-2222-4222-8222-222222222222';

type P = {
  id: string;
  name: string;
  cat: string;
  min: number | null;
  status?: string;
  remaining: number;
  saleable: number;
  atShops?: number;
  /** Units a live reservation holds on its batch. */
  held?: number;
};

// Brake pads: plenty, in A. Chain: 2 left, minimum 5 -> low, in A.
// Oil: none left, minimum 3 -> low and out, in B. Mirror: a verified batch of
// 4 on the shelf, all 4 held by a live reservation, no minimum -> nothing to
// sell, not low (the state a shop's pending request produces). Lever: 10 on the shelf,
// 2 more out at a shop as samples, in B. Old: inactive with 1 left under its
// minimum -> not low (the one rule), in A.
const PRODUCTS: P[] = [
  {
    id: 'p-pads',
    name: 'Brake pads',
    cat: CAT_A,
    min: 5,
    remaining: 20,
    saleable: 20,
  },
  {
    id: 'p-chain',
    name: 'Chain',
    cat: CAT_A,
    min: 5,
    remaining: 2,
    saleable: 2,
  },
  { id: 'p-oil', name: 'Oil', cat: CAT_B, min: 3, remaining: 0, saleable: 0 },
  {
    id: 'p-mirror',
    name: 'Mirror',
    cat: CAT_B,
    min: null,
    remaining: 4,
    saleable: 4,
    held: 4,
  },
  {
    id: 'p-lever',
    name: 'Lever',
    cat: CAT_B,
    min: 1,
    remaining: 10,
    saleable: 10,
    atShops: 2,
  },
  {
    id: 'p-old',
    name: 'Old',
    cat: CAT_A,
    min: 5,
    status: 'INACTIVE',
    remaining: 1,
    saleable: 1,
  },
];

let lastWhere: any;

function service() {
  const prisma = {
    inventoryBatch: {
      groupBy: ({ where }: any) =>
        Promise.resolve(
          PRODUCTS.filter((p) => where.productId.in.includes(p.id)).map(
            (p) => ({
              productId: p.id,
              _sum: { saleableQty: String(p.saleable) },
            }),
          ),
        ),
      findMany: ({ where }: any) => {
        lastWhere = where;
        const wanted = (where.product?.AND ?? []).find(
          (c: any) => c.categoryId,
        )?.categoryId;
        return Promise.resolve(
          PRODUCTS.filter((p) => !wanted || p.cat === wanted).map((p, i) => ({
            id: `b-${p.id}`,
            productId: p.id,
            cycleId: 'c1',
            remainingQty: String(p.remaining),
            reservedQty: String(0),
            saleableQty: String(p.saleable),
            verificationStatus: 'VERIFIED',
            landedUnitCostEgp: String(10),
            arrivedOn: null,
            createdAt: new Date(2026, 9, 1 + i),
            product: {
              name: p.name,
              nameAr: null,
              status: p.status ?? 'ACTIVE',
              minStock: p.min === null ? null : String(p.min),
            },
            cycle: { shippingLegs: [] },
          })),
        );
      },
    },
    // What `availableByProduct` reads: verified batches' saleable units, and
    // the live reservations on them.
    inventoryReservation: {
      findMany: () =>
        Promise.resolve(
          PRODUCTS.filter((p) => p.held).map((p) => ({
            qty: String(p.held!),
            batch: { productId: p.id },
          })),
        ),
    },
    saleItemAllocation: {
      findMany: () =>
        Promise.resolve(
          PRODUCTS.filter((p) => p.atShops).map((p) => ({
            qty: String(p.atShops!),
            inventoryBatchId: `b-${p.id}`,
            inventoryBatch: { productId: p.id },
          })),
        ),
    },
  } as any;
  return new InventoryService(
    prisma,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
}

const names = async (q: Record<string, unknown>) =>
  ((await service().getStock(q)) as any).data.map((r: any) => r.productName);

describe('Inventory filters', () => {
  it('no filter lists every product, with a count', async () => {
    const res: any = await service().getStock({
      page: '1',
      pageSize: '20',
    });
    expect(res.data).toHaveLength(6);
    expect(res.meta.total).toBe(6);
  });

  it('Category narrows to that category and sends it in the query', async () => {
    expect(await names({ categoryId: CAT_A })).toEqual([
      'Brake pads',
      'Chain',
      'Old',
    ]);
    expect(await names({ categoryId: CAT_B })).toEqual([
      'Oil',
      'Mirror',
      'Lever',
    ]);
    expect(lastWhere.product.AND).toContainEqual({ categoryId: CAT_B });
  });

  it('a category with nothing in it is an empty list, not an error', async () => {
    expect(
      await names({ categoryId: '33333333-3333-4333-8333-333333333333' }),
    ).toEqual([]);
  });

  it('Category is kept beside the search, not replaced by it', async () => {
    await names({ categoryId: CAT_A, search: 'chain' });
    expect(lastWhere.product.AND).toHaveLength(2);
    expect(lastWhere.product.AND).toContainEqual({ categoryId: CAT_A });
  });

  it('Available to sell is products with units a sale can draw (sellable less live holds)', async () => {
    expect(await names({ stock: 'available' })).toEqual([
      'Brake pads',
      'Chain',
      'Lever',
      'Old',
    ]);
  });

  it('None available to sell lists a product whose 4 shelf units are all held by a live reservation', async () => {
    expect(await names({ stock: 'out' })).toEqual(['Oil', 'Mirror']);
  });

  it('Low is the one low-stock rule: active, a minimum, below it — an inactive product is not low', async () => {
    expect(await names({ stock: 'low' })).toEqual(['Chain', 'Oil']);
  });

  it('Samples: with is the products that have units out at shops', async () => {
    expect(await names({ samples: 'with' })).toEqual(['Lever']);
  });

  it('filters combine: Category, Stock and Samples all have to hold', async () => {
    expect(await names({ categoryId: CAT_A, stock: 'low' })).toEqual(['Chain']);
    expect(
      await names({ categoryId: CAT_B, stock: 'available', samples: 'with' }),
    ).toEqual(['Lever']);
    expect(await names({ categoryId: CAT_A, samples: 'with' })).toEqual([]);
    expect(await names({ stock: 'out', categoryId: CAT_B })).toEqual([
      'Oil',
      'Mirror',
    ]);
  });

  it('the count and the pages follow the filter', async () => {
    const res: any = await service().getStock({
      stock: 'available',
      page: '2',
      pageSize: '3',
    });
    expect(res.meta.total).toBe(4);
    expect(res.meta.totalPages).toBe(2);
    expect(res.data.map((r: any) => r.productName)).toEqual(['Old']);
  });

  it.each([
    [{ stock: 'plenty' }, 'LIST_FILTER_INVALID'],
    [{ stock: 'LOW' }, 'LIST_FILTER_INVALID'],
    [{ samples: 'none' }, 'LIST_FILTER_INVALID'],
    [{ samples: ['with', 'with'] }, 'LIST_FILTER_INVALID'],
    [{ categoryId: 'not-an-id' }, 'VALIDATION_FAILED'],
    [{ categoryId: "' OR 1=1" }, 'VALIDATION_FAILED'],
  ])('a bad value %j is a 400 (%s), never a 500', async (q, code) => {
    const err: any = await service()
      .getStock(q as any)
      .catch((e: unknown) => e);
    expect(err.getStatus()).toBe(400);
    expect(JSON.stringify(err.getResponse())).toContain(code);
  });

  it('an empty value is no filter', async () => {
    expect(
      await names({ stock: '', samples: '', categoryId: '' }),
    ).toHaveLength(6);
  });
});
