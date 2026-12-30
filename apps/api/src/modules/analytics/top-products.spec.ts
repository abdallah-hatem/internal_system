// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; the rows here are built by hand
import { Prisma } from '@prisma/client';
import { AnalyticsService } from './analytics.service';
import { AnalyticsController } from './analytics.controller';

/**
 * Top products by revenue or by units (owner 2026-10-18: "how is 21 sold on
 * top of 28?", then "a chart for the top 5 sold products, as in qty"). The
 * same products, two rankings; returns come off both; ties never depend on the
 * database's order.
 */

const D = (v: number) => new Prisma.Decimal(v);

/** A product with its realised sale lines: [qty, lineTotal][] and returned units. */
function product(name: string, lines: [number, number][], returned = 0) {
  return {
    id: name,
    name,
    nameAr: null as string | null,
    sku: `SKU-${name}`,
    saleItems: lines.map(([qty, total], i) => ({
      quantity: D(qty),
      lineTotal: D(total),
      allocations: [{ cogsEgp: D(qty * 10) }],
      priceAdjustments: [] as { amountEgp: ReturnType<typeof D> }[],
      returnItems:
        i === 0 && returned > 0
          ? [
              {
                qty: D(returned),
                unitPrice: D(total / qty),
                cogsReversedEgp: D(returned * 10),
              },
            ]
          : [],
    })),
  };
}

// The owner's own shape: fewer Y30 earned more than more Y20 FM.
const PRODUCTS = [
  product('Y30 Headset', [[21, 25200]]),
  product('Y20 FM', [[28, 25000]]),
  product('Q58 Max', [[17, 20400]]),
  product('Y20 MAX', [[16, 17600]]),
  product('Y12 PRO', []),
];

const service = (products = PRODUCTS) =>
  new AnalyticsService({
    product: { findMany: () => Promise.resolve(products) },
  } as never);

const names = (r: { data: { name: string }[] }) => r.data.map((p) => p.name);

describe('top products, two rankings', () => {
  it('by revenue (the default): Y30 first, as the dashboard showed', async () => {
    expect(names(await service().getTopProducts(5))).toEqual([
      'Y30 Headset',
      'Y20 FM',
      'Q58 Max',
      'Y20 MAX',
      'Y12 PRO',
    ]);
  });

  it('by units: 28 before 21', async () => {
    expect(names(await service().getTopProducts(5, 'units'))).toEqual([
      'Y20 FM',
      'Y30 Headset',
      'Q58 Max',
      'Y20 MAX',
      'Y12 PRO',
    ]);
  });

  it('the limit takes the top of the ranking asked for, not of revenue', async () => {
    expect(names(await service().getTopProducts(1, 'units'))).toEqual([
      'Y20 FM',
    ]);
    expect(names(await service().getTopProducts(1))).toEqual(['Y30 Headset']);
  });

  it('returns come off the units: 30 sold, 10 back, ranks as 20', async () => {
    const r = await service([
      product('Returned', [[30, 3000]], 10),
      product('Kept', [[25, 2500]]),
    ]).getTopProducts(5, 'units');
    expect(r.data.map((p) => [p.name, p.totalQuantitySold])).toEqual([
      ['Kept', 25],
      ['Returned', 20],
    ]);
  });

  it('a tie in units falls to revenue, then the name — never the database order', async () => {
    const tied = [
      product('B', [[10, 1000]]),
      product('A', [[10, 1000]]),
      product('C', [[10, 2000]]),
    ];
    expect(names(await service(tied).getTopProducts(5, 'units'))).toEqual([
      'C',
      'A',
      'B',
    ]);
    expect(
      names(await service([...tied].reverse()).getTopProducts(5, 'units')),
    ).toEqual(['C', 'A', 'B']);
  });
});

describe('GET /analytics/top-products?by=', () => {
  const calls: unknown[][] = [];
  const controller = new AnalyticsController({
    getTopProducts: (...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve({ data: [] });
    },
  } as never);
  beforeEach(() => (calls.length = 0));

  it('passes units and revenue through; nothing means revenue', async () => {
    await controller.getTopProducts('5', 'units');
    await controller.getTopProducts('5', 'revenue');
    await controller.getTopProducts('5');
    expect(calls).toEqual([
      [5, 'units'],
      [5, 'revenue'],
      [5, 'revenue'],
    ]);
  });

  it('anything else is a coded refusal, never a silent default', () => {
    for (const by of ['qty', 'UNITS', '']) {
      let code: unknown;
      try {
        void controller.getTopProducts('5', by);
      } catch (e) {
        code = (e as { getResponse: () => { code: string } }).getResponse()
          .code;
      }
      expect(code).toBe('VALIDATION_FAILED');
    }
    expect(calls).toEqual([]);
  });

  it('a limit that is not a positive number is the default 10; a huge one is capped at 100', async () => {
    await controller.getTopProducts('abc');
    await controller.getTopProducts('-3');
    await controller.getTopProducts('100000');
    expect(calls.map((c) => c[0])).toEqual([10, 10, 100]);
  });
});

// UI audit M3 (2026-11-06): the dashboard's card showed the English name on
// /ar. The app picks the name (BUSINESS_LOGIC §3), so the API must send both.
describe('top products carry both names', () => {
  it('the Arabic name comes back beside the English one; none is null, not missing', async () => {
    const named = {
      ...product('SoundRide B35', [[3, 900]]),
      nameAr: 'سماعة ساوند رايد B35',
    };
    const { data } = await service([
      named,
      product('Y20 FM', [[1, 100]]),
    ]).getTopProducts(5);
    expect(data.map((p) => [p.name, p.nameAr])).toEqual([
      ['SoundRide B35', 'سماعة ساوند رايد B35'],
      ['Y20 FM', null],
    ]);
  });
});

// Owner 2026-12-30: "in top product table in dashboard i need to see roi % on
// each product". The profit over what the units sold cost — the same rule a
// cycle's ROI follows (common/return-on-cost).
describe('top products carry their return on cost', () => {
  const sold = (
    name: string,
    revenue: number,
    cost: number,
    back?: { qty: number; unitPrice: number; costBack: number },
    cut = 0,
  ) => {
    const p = product(name, [[10, revenue]]);
    p.saleItems[0].allocations = [{ cogsEgp: D(cost) }];
    if (back)
      p.saleItems[0].returnItems = [
        {
          qty: D(back.qty),
          unitPrice: D(back.unitPrice),
          cogsReversedEgp: D(back.costBack),
        },
      ];
    if (cut) p.saleItems[0].priceAdjustments = [{ amountEgp: D(cut) }];
    return p;
  };
  const roi = async (p: ReturnType<typeof product>) =>
    (await service([p]).getTopProducts(5)).data[0].roiPct;

  it('sold for 1,500 what cost 1,000: 50%, not the 33.3% margin', async () => {
    const { data } = await service([sold('A', 1500, 1000)]).getTopProducts(5);
    expect(data[0]).toMatchObject({ roiPct: 50, marginPct: 33.3 });
  });

  it('one decimal, and more than double the cost is over 100%', async () => {
    expect(await roi(sold('A', 1000, 300))).toBe(233.3);
  });

  it('sold under cost is negative; at cost is zero, not missing', async () => {
    expect(await roi(sold('A', 750, 1000))).toBe(-25);
    expect(await roi(sold('A', 1000, 1000))).toBe(0);
  });

  it('nothing sold, or a cost of zero: no figure, never Infinity or NaN', async () => {
    expect(await roi(product('A', []))).toBeNull();
    expect(await roi(sold('A', 500, 0))).toBeNull();
  });

  it('a return to the shelf takes its revenue and its cost off: 50% stays 50%', async () => {
    expect(
      await roi(
        sold('A', 1500, 1000, { qty: 4, unitPrice: 150, costBack: 400 }),
      ),
    ).toBe(50);
  });

  it('a damaged return gives the money back and keeps the cost: 50% falls to -10%', async () => {
    expect(
      await roi(sold('A', 1500, 1000, { qty: 4, unitPrice: 150, costBack: 0 })),
    ).toBe(-10);
  });

  it('everything came back to the shelf: no cost left, no figure', async () => {
    expect(
      await roi(
        sold('A', 1500, 1000, { qty: 10, unitPrice: 150, costBack: 1000 }),
      ),
    ).toBeNull();
  });

  it('a price lowered after the sale lowers it', async () => {
    expect(await roi(sold('A', 1500, 1000, undefined, 200))).toBe(30);
  });
});
