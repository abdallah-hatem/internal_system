import { comingOrdersOf, firstComing } from './coming-orders';
import { positionOf, type LoadedShipment } from './shipment-load';

/** What is on the way, per product (BUSINESS_LOGIC §3, owner 2026-12-30). */

const day = (d: string) => new Date(`${d}T00:00:00Z`);
type Lines = Record<string, number>;
const lines = (of: Lines) =>
  Object.entries(of).map(([id, qty]) => ({
    id: `${id}-line`,
    purchaseOrderItemId: id,
    qty,
  }));

interface Leg {
  left?: [string, Lines][];
  came?: [string, Lines][];
  /** Handed to the forwarder: the day, the count (null: not counted), all arrived. */
  handed?: [string, number | null, boolean?][];
  lost?: Lines;
  missing?: Lines;
  paidFor?: Lines;
}
/** A cycle whose order lines are named after their products: `Y20`, `Y20#2`. */
function cycle(of: {
  code?: string;
  direct?: boolean;
  orders: { on: string; draft?: boolean; items: Lines }[];
  legs?: Leg[];
  received?: Lines;
}) {
  const row = {
    id: of.code ?? 'C1',
    code: of.code ?? 'C1',
    status: 'SELLING',
    originType: of.direct ? 'UAE_DIRECT' : 'CHINA',
    purchaseOrders: of.orders.map((o) => ({
      orderedOn: day(o.on),
      status: o.draft ? 'DRAFT' : 'CONFIRMED',
      items: Object.entries(o.items).map(([id, orderedQty]) => ({
        id,
        orderedQty,
        productId: id.split('#')[0],
        product: { name: id, nameAr: null },
      })),
    })),
    shippingLegs: (of.legs ?? []).map((l, i) => {
      const legId = `L${i + 1}`;
      const pieces = (rows: Lines = {}, more = {}) =>
        lines(rows).map((r) => ({ ...r, legId, departureId: null, ...more }));
      return {
        id: legId,
        sequence: i + 1,
        usesHandovers: Boolean(l.handed),
        departures: [
          ...(l.left ?? []).map(([on, what], n) => ({
            id: `${legId}-d${n}`,
            legId,
            departedOn: day(on),
            createdAt: day(on),
            handover: false,
            pieces: null,
            allArrivedOn: null,
            freightPayments: [],
            lines: lines(what),
          })),
          ...(l.handed ?? []).map(([on, count, all], n) => ({
            id: `${legId}-h${n}`,
            legId,
            departedOn: day(on),
            createdAt: day(on),
            handover: true,
            pieces: count,
            allArrivedOn: all ? day(on) : null,
            freightAmount: 0,
            freightPayments: [],
            // It names the products only as they arrive (§1).
            lines: n
              ? []
              : lines(
                  (l.came ?? []).reduce<Lines>((s, [, what]) => {
                    for (const [k, v] of Object.entries(what)) {
                      s[k] = (s[k] ?? 0) + v;
                    }
                    return s;
                  }, {}),
                ),
          })),
        ],
        deliveries: (l.came ?? []).map(([on, what], n) => ({
          id: `${legId}-a${n}`,
          legId,
          arrivedOn: day(on),
          departureId: l.handed ? `${legId}-h0` : null,
          lines: lines(what),
        })),
        losses: pieces(l.lost),
        missing: [
          ...pieces(l.missing, { lossId: null }),
          ...pieces(l.paidFor, { lossId: 'x' }),
        ],
      };
    }),
    inventoryBatches: lines(of.received ?? {}).map((r) => ({
      sourcePoItemId: r.purchaseOrderItemId,
      sourceDeliveryLineId: null,
      receivedQty: r.qty,
    })),
  } as unknown as LoadedShipment;
  return { cycle: row, position: positionOf(row) };
}

/** "60 TO_EGYPT 2026-11-20" per part, the closest first. */
const said = (
  product: string,
  ...cycles: ReturnType<typeof cycle>[]
): string[] =>
  (comingOrdersOf(cycles).get(product) ?? []).flatMap((o) =>
    o.parts.map(
      (p) =>
        `${p.pieces} ${p.place} ${p.since}${p.sinceOrdered ? ' ordered' : ''}`,
    ),
  );

const order = [{ on: '2026-10-01', items: { A: 50 } }];

describe('where pieces still to come are', () => {
  it.each<[string, Leg[] | undefined, string[]]>([
    ['no leg yet', undefined, ['50 CHINA 2026-10-01 ordered']],
    ['a leg nothing left on', [{}], ['50 CHINA 2026-10-01 ordered']],
    [
      'left China',
      [{ left: [['2026-10-10', { A: 50 }]] }],
      ['50 TO_UAE 2026-10-10'],
    ],
    [
      // CYC-2026-0003's shape: the last leg recorded is the one into the UAE,
      // so what it brought is waiting in the UAE, not in Egypt.
      'reached the UAE, no second leg',
      [
        {
          left: [['2026-10-10', { A: 50 }]],
          came: [['2026-10-20', { A: 50 }]],
        },
      ],
      ['50 UAE 2026-10-20'],
    ],
    [
      'left the UAE',
      [
        {
          left: [['2026-10-10', { A: 50 }]],
          came: [['2026-10-20', { A: 50 }]],
        },
        { left: [['2026-11-01', { A: 50 }]] },
      ],
      ['50 TO_EGYPT 2026-11-01'],
    ],
    [
      'in Egypt, not counted in',
      [
        {
          left: [['2026-10-10', { A: 50 }]],
          came: [['2026-10-20', { A: 50 }]],
        },
        {
          left: [['2026-11-01', { A: 50 }]],
          came: [['2026-11-20', { A: 50 }]],
        },
      ],
      ['50 EGYPT 2026-11-20'],
    ],
  ])('%s', (_, legs, expected) => {
    expect(said('A', cycle({ orders: order, legs }))).toEqual(expected);
  });

  it('a load in parts says where each part is, the closest first, and adds up', () => {
    const c = cycle({
      orders: order,
      legs: [
        {
          left: [
            ['2026-10-10', { A: 30 }],
            ['2026-10-15', { A: 10 }],
          ],
          came: [['2026-10-20', { A: 30 }]],
        },
        {
          left: [['2026-11-01', { A: 20 }]],
          came: [['2026-11-20', { A: 12 }]],
        },
      ],
      received: { A: 5 },
    });
    expect(said('A', c)).toEqual([
      '7 EGYPT 2026-11-20',
      '8 TO_EGYPT 2026-11-01',
      '10 UAE 2026-10-20',
      '10 TO_UAE 2026-10-15',
      '10 CHINA 2026-10-01 ordered',
    ]);
    const [o] = comingOrdersOf([c]).get('A')!;
    expect(o).toMatchObject({ ordered: 50, received: 5, pieces: 45 });
    expect(firstComing([o])).toMatchObject({ pieces: 7, more: 38 });
  });

  it('the day is the oldest of the pieces still there: the first in are the first out', () => {
    const c = (received: number) =>
      cycle({
        direct: true,
        orders: order,
        legs: [
          {
            left: [['2026-10-05', { A: 50 }]],
            came: [
              ['2026-10-20', { A: 20 }],
              ['2026-10-30', { A: 30 }],
            ],
          },
        ],
        received: { A: received },
      });
    expect(said('A', c(19))).toEqual(['31 EGYPT 2026-10-20']);
    expect(said('A', c(20))).toEqual(['30 EGYPT 2026-10-30']);
    expect(said('A', c(50))).toEqual([]);
  });

  it('bought in the UAE: it waits there from the day it was ordered', () => {
    const c = cycle({ direct: true, orders: order });
    expect(said('A', c)).toEqual(['50 UAE 2026-10-01 ordered']);
    expect(comingOrdersOf([c]).get('A')![0].fromChina).toBe(false);
  });
});

describe('with the forwarder, whose lots name no products (§1)', () => {
  const inUae: Leg = {
    left: [['2026-10-10', { A: 50, B: 50 }]],
    came: [['2026-10-20', { A: 50, B: 50 }]],
  };
  const two = [{ on: '2026-10-01', items: { A: 50, B: 50 } }];
  const with_ = (leg: Leg, received?: Lines) =>
    cycle({ orders: two, legs: [inUae, leg], received });

  it.each<[string, Leg, string[]]>([
    ['nothing handed over', { handed: [] }, ['50 UAE 2026-10-20']],
    [
      'everything handed over',
      { handed: [['2026-11-20', 100]] },
      ['50 TO_EGYPT 2026-11-20'],
    ],
    [
      'only part of it: nobody knows which',
      { handed: [['2026-11-20', 60]] },
      ['50 UAE_OR_TO_EGYPT 2026-10-20'],
    ],
    [
      'a lot nobody counted',
      { handed: [['2026-11-20', null]] },
      ['50 UAE_OR_TO_EGYPT 2026-10-20'],
    ],
  ])('%s', (_, leg, expected) => {
    expect(said('A', with_(leg))).toEqual(expected);
  });

  it('CYC-2026-0002: all of it handed over, some arrived, one missing', () => {
    const c = with_(
      {
        handed: [['2026-11-20', 100]],
        came: [['2026-12-02', { A: 30, B: 49 }]],
        missing: { B: 1 },
      },
      { A: 30, B: 49 },
    );
    expect(said('A', c)).toEqual(['20 TO_EGYPT 2026-11-20']);
    // Its last piece is missing, not coming.
    expect(said('B', c)).toEqual([]);
  });

  it('a lot that has all arrived is not the one still on the way', () => {
    const c = with_({
      handed: [
        ['2026-11-20', 40, true],
        ['2026-12-05', 60],
      ],
      came: [['2026-12-02', { B: 40 }]],
    });
    expect(said('A', c)).toEqual(['50 TO_EGYPT 2026-12-05']);
  });
});

describe('what is not coming', () => {
  it.each<[string, Partial<Leg>, string[]]>([
    ['lost', { lost: { A: 10 } }, ['40 TO_UAE 2026-10-10']],
    ['missing', { missing: { A: 10 } }, ['40 TO_UAE 2026-10-10']],
    ['all missing', { missing: { A: 50 } }, []],
    // Paid for is lost already; taking it off twice would hide ten real pieces.
    [
      'missing and paid for',
      { lost: { A: 10 }, paidFor: { A: 10 } },
      ['40 TO_UAE 2026-10-10'],
    ],
  ])('%s pieces', (_, what, expected) => {
    const legs = [{ left: [['2026-10-10', { A: 50 }]], ...what } as Leg];
    expect(said('A', cycle({ orders: order, legs }))).toEqual(expected);
  });

  it('a missing piece is said beside the order, not counted in it', () => {
    const legs: Leg[] = [
      { left: [['2026-10-10', { A: 50 }]], missing: { A: 3 } },
    ];
    expect(
      comingOrdersOf([cycle({ orders: order, legs })]).get('A')![0],
    ).toMatchObject({ ordered: 50, pieces: 47, missing: 3 });
  });

  it('a draft is not an order, even beside a confirmed one', () => {
    const c = cycle({
      orders: [
        { on: '2026-09-01', draft: true, items: { A: 500 } },
        { on: '2026-10-01', items: { 'A#2': 50 } },
      ],
    });
    expect(said('A', c)).toEqual(['50 CHINA 2026-10-01 ordered']);
    expect(comingOrdersOf([c]).get('A')![0].ordered).toBe(50);
  });

  it('old records that received more than they shipped never show pieces below or above what is owed', () => {
    const legs: Leg[] = [{}];
    const got = (n: number) =>
      said('A', cycle({ orders: order, legs, received: { A: n } }));
    expect(got(45)).toEqual(['5 CHINA 2026-10-01 ordered']);
    expect(got(60)).toEqual([]);
  });
});

describe('which order comes first', () => {
  const china = (code: string, on: string) =>
    cycle({ code, orders: [{ on, items: { A: 10 } }] });
  const inUae = (code: string, on: string) =>
    cycle({
      code,
      orders: [{ on, items: { A: 7 } }],
      legs: [{ left: [[on, { A: 7 }]], came: [[on, { A: 7 }]] }],
    });
  const codes = (...c: ReturnType<typeof cycle>[]) =>
    comingOrdersOf(c)
      .get('A')!
      .map((o) => o.cycleCode);

  it('the closest, even when it was ordered later', () => {
    const c = [china('OLD', '2026-09-01'), inUae('NEW', '2026-11-01')];
    expect(codes(...c)).toEqual(['NEW', 'OLD']);
    expect(firstComing(comingOrdersOf(c).get('A'))).toMatchObject({
      place: 'UAE',
      pieces: 7,
      more: 10,
    });
  });

  it('in the same place, the older; the same day, always the same one', () => {
    expect(
      codes(
        china('C', '2026-10-02'),
        china('B', '2026-10-01'),
        china('A', '2026-10-01'),
      ),
    ).toEqual(['A', 'B', 'C']);
  });

  it('one product bought twice on a cycle is one order, from its first day', () => {
    const c = cycle({
      orders: [
        { on: '2026-10-08', items: { A: 10 } },
        { on: '2026-10-01', items: { 'A#2': 5 } },
      ],
    });
    expect(comingOrdersOf([c]).get('A')).toEqual([
      expect.objectContaining({
        orderedOn: '2026-10-01',
        ordered: 15,
        pieces: 15,
        parts: [
          {
            place: 'CHINA',
            pieces: 15,
            since: '2026-10-01',
            sinceOrdered: true,
          },
        ],
      }),
    ]);
  });

  it('nothing coming is null, not an order of 0', () => {
    expect(firstComing(undefined)).toBeNull();
    expect(firstComing([])).toBeNull();
  });
});
