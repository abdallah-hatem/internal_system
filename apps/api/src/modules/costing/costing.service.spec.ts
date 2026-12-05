// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { ENTRY_ORDER } from '../../common/entry-order';
import { CostingService } from './costing.service';

/**
 * The order a cycle's lines are allocated in (§2, 2026-12-05). Each leg's
 * freight is spread over the lines and the last takes the rounding residual,
 * so which line is last decides its cost. It is the last one entered, never
 * whichever row the database happens to return last: CYC-2026-0002's lines
 * were read with no ORDER BY, a receipt updating Q08's row moved it to the end,
 * and Q08 computed 873.6774 against the 873.6778 its batch was received at.
 *
 * The fake below returns rows in the order they "lie on disk" unless the query
 * asks for an order, as Postgres does — so a read without `ENTRY_ORDER` comes
 * back shuffled and the test fails. The real thing is in leg-recost.db.spec.
 */

type Row = { id: string; createdAt: Date };
type OrderBy = Record<string, 'asc' | 'desc'>[] | undefined;

/** Postgres's contract, for the part that matters: no ORDER BY, no order. */
function ordered<T extends Row>(rows: T[], orderBy: OrderBy): T[] {
  if (!orderBy) return rows;
  return [...rows].sort((a, b) => {
    for (const key of orderBy) {
      const [field, dir] = Object.entries(key)[0] as [keyof Row, string];
      const x = a[field];
      const y = b[field];
      const c = x < y ? -1 : x > y ? 1 : 0;
      if (c !== 0) return dir === 'desc' ? -c : c;
    }
    return 0;
  });
}

const at = (s: number) => new Date(Date.parse('2026-10-27T15:14:42Z') + s);

/** CYC-2026-0002's order, in the order it was entered. */
const ENTERED = [
  { name: 'SU8', qty: 100, lineTotal: '22734.49' },
  { name: 'Y50', qty: 100, lineTotal: '36943.60' },
  { name: 'Q08', qty: 50, lineTotal: '22734.49' },
  { name: 'Y06', qty: 50, lineTotal: '16624.70' },
  { name: 'Q58', qty: 60, lineTotal: '33249.24' },
  { name: 'Y20', qty: 20, lineTotal: '7559.26' },
  { name: 'Q30 PRO', qty: 20, lineTotal: '9945.82' },
].map((l, i) => ({
  id: `0000000${i}-line`,
  createdAt: at(i * 3),
  productId: `p-${l.name}`,
  product: { name: l.name, unitWeightKg: null },
  orderedQty: new Prisma.Decimal(l.qty),
  lineTotal: new Prisma.Decimal(l.lineTotal),
}));

function costingOver(diskOrder: number[]) {
  const items = diskOrder.map((i) => ENTERED[i]);
  const db = {
    importCycle: {
      findUnique: (args: {
        include: {
          purchaseOrders: {
            orderBy?: OrderBy;
            include: { items: { orderBy?: OrderBy } };
          };
        };
      }) => {
        const po = args.include.purchaseOrders;
        return Promise.resolve({
          id: 'cycle',
          shippingLegs: [
            {
              id: 'leg',
              sequence: 1,
              origin: 'Dubai, UAE',
              destination: 'Cairo, Egypt',
              costBasis: 'FLAT',
              amount: new Prisma.Decimal('167595.18'),
              ratePerUnit: null,
              chargeablePieces: null,
              chargeableWeightKg: null,
              fxRateToEgp: null,
            },
          ],
          purchaseOrders: ordered(
            [
              {
                id: 'po',
                createdAt: at(0),
                fxRateToEgp: new Prisma.Decimal(1),
                items: ordered(items, po.include.items.orderBy),
              },
            ],
            po.orderBy,
          ),
        });
      },
    },
  };
  return new CostingService(db as unknown as PrismaService);
}

const figures = async (diskOrder: number[]) =>
  (await costingOver(diskOrder).computeCycleLandedCosts('cycle')).items.map(
    (i) =>
      `${i.productName} ${i.shippingCostEgp.toFixed(2)} ${i.landedUnitCostEgp.toFixed(4)}`,
  );

describe('a cycle’s lines are costed in the order they were entered', () => {
  const asEntered = [
    'SU8 41898.80 646.3329',
    'Y50 41898.80 788.4240',
    'Q08 20949.40 873.6778',
    'Y06 20949.40 751.4820',
    'Q58 25139.28 973.1420',
    'Y20 8379.76 796.9510',
    'Q30 PRO 8379.74 916.2780',
  ];

  it('As entered → CYC-2026-0002’s stored costs: SU8 646.3329, Q08 873.6778, the residual on Q30 PRO', async () => {
    expect(await figures([0, 1, 2, 3, 4, 5, 6])).toEqual(asEntered);
  });

  it('Q08 read back last (its row updated by a receipt, as in production) → still 873.6778, not 873.6774', async () => {
    expect(await figures([0, 1, 3, 4, 5, 6, 2])).toEqual(asEntered);
  });

  it('Any physical order → the same figures, line for line', async () => {
    for (const disk of [
      [6, 5, 4, 3, 2, 1, 0],
      [2, 0, 6, 1, 5, 3, 4],
      [3, 6, 0, 4, 2, 5, 1],
    ]) {
      expect(await figures(disk)).toEqual(asEntered);
    }
  });

  it('Two lines entered in the same instant → the id decides, the same every time', () => {
    // ENTRY_ORDER's tie-break: same createdAt, the smaller id first.
    expect(ENTRY_ORDER).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
    const tied = ordered(
      [
        { id: 'b', createdAt: at(0) },
        { id: 'a', createdAt: at(0) },
      ],
      ENTRY_ORDER,
    );
    expect(tied.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('The parts still add up to the leg exactly, whatever the order', async () => {
    const result = await costingOver([
      6, 2, 0, 1, 5, 3, 4,
    ]).computeCycleLandedCosts('cycle');
    const shipped = result.items.reduce(
      (s, i) => s.add(i.shippingCostEgp),
      new Prisma.Decimal(0),
    );
    expect(shipped.toFixed(2)).toBe('167595.18');
  });
});
