import type { AuditService } from '../../modules/audit/audit.service';
import { ProvidersService } from '../../modules/providers/providers.service';
import { SuppliersService } from '../../modules/suppliers/suppliers.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { fakeDb, type Tables } from '../investor-scope-fake-spec';
import type { ScopeViewer } from '../investor-scope';
import type { Bought } from './bought-from-supplier';
import type { Carried } from './carried-by-provider';

/**
 * "Bought so far" on a supplier's card and "Shipping cost" on a shipping
 * provider's (§15 and §2, 2026-12-24): the real list reads over rows, so what
 * is asserted is what the card gets — not the filter that was meant.
 */

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = id(1);
const B = id(2);
const C1 = id(11);
const C2 = id(12);
const DEAD = id(13);
const INVESTOR = id(21);
const day = (d: string) => new Date(`${d}T00:00:00Z`);

let n = 100;
type Row = Record<string, unknown>;

/** An order and its lines. Placed on a live cycle unless told otherwise. */
function order(over: Row, ...lines: string[]) {
  const orderId = id(n++);
  return {
    order: {
      id: orderId,
      supplierId: A,
      cycleId: C1,
      currency: 'USD',
      status: 'CONFIRMED',
      orderedOn: day('2026-07-01'),
      ...over,
    },
    items: lines.map((lineTotal) => ({
      id: id(n++),
      purchaseOrderId: orderId,
      lineTotal,
    })),
  };
}

const leg = (over: Row) => ({
  id: id(n++),
  cycleId: C1,
  providerId: A,
  usesHandovers: false,
  origin: 'Guangzhou',
  destination: 'Dubai',
  status: 'ARRIVED',
  departedOn: day('2026-08-01'),
  costBasis: 'FLAT',
  ratePerUnit: null,
  chargeablePieces: null,
  chargeableWeightKg: null,
  amount: '100.00',
  fxRateToEgp: '1',
  ...over,
});

function setup(tables: Tables) {
  const db = fakeDb({
    importCycle: [
      { id: C1, status: 'SELLING' },
      { id: C2, status: 'IN_TRANSIT' },
      { id: DEAD, status: 'CANCELLED' },
    ],
    cycleParticipant: [{ id: id(31), cycleId: C1, investorUserId: INVESTOR }],
    supplier: [
      { id: A, name: 'Alpha' },
      { id: B, name: 'Beta' },
    ],
    provider: [
      { id: A, name: 'Alpha' },
      { id: B, name: 'Beta' },
    ],
    ...tables,
  }) as Record<string, { findMany: jest.Mock }>;
  const prisma = db as unknown as PrismaService;
  const audit = {} as AuditService;
  return {
    db,
    bought: async (viewer?: ScopeViewer) =>
      byName<Bought>(
        (await new SuppliersService(prisma, audit).findAll({}, viewer)).data,
        'bought',
      ),
    carried: async (viewer?: ScopeViewer) =>
      byName<Carried>(
        (await new ProvidersService(prisma, audit).findAll({}, viewer)).data,
        'carried',
      ),
  };
}

const byName = <T>(rows: unknown, field: string) =>
  Object.fromEntries(
    (rows as { name: string }[]).map((r) => [
      r.name,
      (r as unknown as Record<string, T>)[field],
    ]),
  ) as Record<string, T>;

const orders = (...list: ReturnType<typeof order>[]): Tables => ({
  purchaseOrder: list.map((o) => o.order),
  purchaseOrderItem: list.flatMap((o) => o.items),
});

const NONE = { totals: [], orders: 0, lastOrderedOn: null };

describe('Bought so far', () => {
  it('adds up every line of every placed order, and dates the latest', async () => {
    const { bought } = setup(
      orders(
        order({ orderedOn: day('2026-10-06') }, '2480.10', '2150.20'),
        order({ orderedOn: day('2026-07-06'), status: 'RECEIVED' }, '0.30'),
      ),
    );
    expect((await bought()).Alpha).toEqual({
      totals: [{ currency: 'USD', amount: '4630.60' }],
      orders: 2,
      lastOrderedOn: '2026-10-06',
    });
  });

  it('a draft, a cancelled order and one on a cancelled cycle bought nothing', async () => {
    const { bought } = setup(
      orders(
        order({ status: 'DRAFT', orderedOn: day('2026-12-01') }, '900'),
        order({ status: 'CANCELLED', orderedOn: day('2026-12-02') }, '800'),
        order({ cycleId: DEAD, orderedOn: day('2026-12-03') }, '700'),
      ),
    );
    expect((await bought()).Alpha).toEqual(NONE);
  });

  it('…and none of them moves the figure, the count or the date of a real one', async () => {
    const { bought } = setup(
      orders(
        order({ orderedOn: day('2026-05-01') }, '10'),
        order({ status: 'DRAFT', orderedOn: day('2026-12-01') }, '900'),
        order({ status: 'CANCELLED', orderedOn: day('2026-12-02') }, '800'),
        order({ cycleId: DEAD, orderedOn: day('2026-12-03') }, '700'),
      ),
    );
    expect((await bought()).Alpha).toEqual({
      totals: [{ currency: 'USD', amount: '10.00' }],
      orders: 1,
      lastOrderedOn: '2026-05-01',
    });
  });

  it('two currencies stay two figures, the one ordered in most often first', async () => {
    const { bought } = setup(
      orders(
        order({ currency: 'AED' }, '99999'),
        order({ currency: 'USD' }, '10'),
        order({ currency: 'USD', cycleId: C2 }, '20'),
      ),
    );
    expect((await bought()).Alpha).toEqual({
      totals: [
        { currency: 'USD', amount: '30.00' },
        { currency: 'AED', amount: '99999.00' },
      ],
      orders: 3,
      lastOrderedOn: '2026-07-01',
    });
  });

  it("a supplier with no order is not given another's", async () => {
    const { bought } = setup(orders(order({ supplierId: B }, '55')));
    const cards = await bought();
    expect(cards.Alpha).toEqual(NONE);
    expect(cards.Beta.totals).toEqual([{ currency: 'USD', amount: '55.00' }]);
  });

  it('a free order counts as an order, and shows no figure of zero', async () => {
    const { bought } = setup(orders(order({}, '0')));
    expect((await bought()).Alpha).toMatchObject({ totals: [], orders: 1 });
  });

  it("an investor reads only their own cycle's buying", async () => {
    const tables = orders(
      order({ cycleId: C1, orderedOn: day('2026-05-01') }, '10'),
      order({ cycleId: C2, orderedOn: day('2026-11-01') }, '5000'),
    );
    const investor = { id: INVESTOR, role: 'TEMP_INVESTOR' } as ScopeViewer;
    expect((await setup(tables).bought(investor)).Alpha).toEqual({
      totals: [{ currency: 'USD', amount: '10.00' }],
      orders: 1,
      lastOrderedOn: '2026-05-01',
    });
    expect((await setup(tables).bought()).Alpha.orders).toBe(2);
  });

  it('one query for the whole page of suppliers, never one each', async () => {
    const { db, bought } = setup(
      orders(order({}, '1'), order({ supplierId: B }, '2')),
    );
    await bought();
    expect(db.purchaseOrder.findMany).toHaveBeenCalledTimes(1);
  });
});

const NOT_CARRIED = {
  amountEgp: '0.00',
  legs: 0,
  lastDepartedOn: null,
  lastRoute: null,
};

describe('Shipping cost', () => {
  it("adds up each leg's cost as the costing reads it, whatever it is charged by", async () => {
    const { carried } = setup({
      shippingLeg: [
        leg({ amount: '100', fxRateToEgp: '13.85' }),
        leg({
          costBasis: 'PER_PIECE',
          amount: null,
          ratePerUnit: '2.5',
          chargeablePieces: '120',
          fxRateToEgp: '50',
          origin: 'Dubai',
          destination: 'Cairo',
          departedOn: day('2026-10-09'),
        }),
        leg({
          costBasis: 'PER_WEIGHT',
          amount: null,
          ratePerUnit: '3',
          chargeableWeightKg: '10.5',
        }),
      ],
    });
    // 1,385 + 15,000 + 31.50
    expect((await carried()).Alpha).toEqual({
      amountEgp: '16416.50',
      legs: 3,
      lastDepartedOn: '2026-10-09',
      lastRoute: { origin: 'Dubai', destination: 'Cairo' },
    });
  });

  it('a leg that has not left, or on a cancelled cycle, cost nothing yet', async () => {
    const { carried } = setup({
      shippingLeg: [
        leg({ status: 'PENDING', departedOn: null, amount: '900' }),
        leg({ cycleId: DEAD, amount: '800' }),
      ],
    });
    expect((await carried()).Alpha).toEqual(NOT_CARRIED);
  });

  it('a leg with no cost entered is a trip, and adds nothing', async () => {
    const { carried } = setup({
      shippingLeg: [leg({ amount: null }), leg({ amount: '40' })],
    });
    expect((await carried()).Alpha).toMatchObject({
      amountEgp: '40.00',
      legs: 2,
    });
  });

  it("each handover's freight goes to whoever carried it, never twice", async () => {
    const shared = leg({
      usesHandovers: true,
      amount: '700',
      origin: 'Dubai',
      destination: 'Cairo',
    });
    const handover = (over: Row) => ({
      id: id(n++),
      legId: shared.id,
      handover: true,
      providerId: null,
      departedOn: day('2026-09-01'),
      freightAmountEgp: '100.00',
      ...over,
    });
    const { carried } = setup({
      shippingLeg: [shared],
      shipmentDeparture: [
        handover({}), // nobody named: the leg's own company
        handover({ providerId: A, freightAmountEgp: '200.25' }),
        handover({
          providerId: B,
          freightAmountEgp: '400',
          departedOn: day('2026-09-20'),
        }),
        // Freight not known yet: a trip, and no figure invented for it.
        handover({ providerId: B, freightAmountEgp: null }),
      ],
    });
    const cards = await carried();
    expect(cards.Alpha).toMatchObject({
      amountEgp: '300.25',
      legs: 1,
      lastDepartedOn: '2026-09-01',
    });
    expect(cards.Beta).toMatchObject({
      amountEgp: '400.00',
      legs: 1,
      lastDepartedOn: '2026-09-20',
    });
  });

  it('a leg nobody was named for is nobody’s', async () => {
    const { carried } = setup({ shippingLeg: [leg({ providerId: null })] });
    expect(await carried()).toEqual({ Alpha: NOT_CARRIED, Beta: NOT_CARRIED });
  });

  it("an investor reads only their own cycle's shipping", async () => {
    const tables = {
      shippingLeg: [
        leg({ amount: '10' }),
        leg({ cycleId: C2, amount: '5000', departedOn: day('2026-11-01') }),
      ],
    };
    const investor = { id: INVESTOR, role: 'TEMP_INVESTOR' } as ScopeViewer;
    expect((await setup(tables).carried(investor)).Alpha).toMatchObject({
      amountEgp: '10.00',
      legs: 1,
      lastDepartedOn: '2026-08-01',
    });
    expect((await setup(tables).carried()).Alpha.legs).toBe(2);
  });

  it('one query for all of them, never one each', async () => {
    const { db, carried } = setup({
      shippingLeg: [leg({}), leg({ providerId: B })],
    });
    await carried();
    expect(db.shippingLeg.findMany).toHaveBeenCalledTimes(1);
  });
});
