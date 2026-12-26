import { ShopOfficeService } from './shop-office.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ShopOrdersService } from './shop-orders.service';

describe('online order list filters', () => {
  const groupBy = jest
    .fn<Promise<unknown[]>, [{ where: Record<string, unknown> }]>()
    .mockResolvedValue([
      { status: 'PAYMENT_SUBMITTED', _count: { _all: 3 } },
      { status: 'AWAITING_CONFIRMATION', _count: { _all: 5 } },
      { status: 'CONFIRMED', _count: { _all: 2 } },
      { status: 'PAID', _count: { _all: 4 } },
      { status: 'DELIVERED', _count: { _all: 12 } },
      { status: 'SHIPPED', _count: { _all: 7 } },
      { status: 'RETURNED', _count: { _all: 1 } },
    ]);
  const findMany = jest
    .fn<Promise<unknown[]>, [{ where: { AND: unknown[] } }]>()
    .mockResolvedValue([]);
  const service = new ShopOfficeService(
    { shopOrder: { groupBy, findMany } } as unknown as PrismaService,
    { expireLapsed: jest.fn() } as unknown as ShopOrdersService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-12-21T22:30:00Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps all five counts scoped to search, payment and placement date before filtering by status', async () => {
    const { meta } = await service.list(
      {
        search: 'Omar',
        payment: 'COD',
        period: 'today',
        status: 'CONFIRMED,PAID',
      },
      '',
    );
    const shared = groupBy.mock.calls[0][0].where;
    expect(shared).not.toHaveProperty('status');
    expect(shared).toMatchObject({
      paymentMethod: 'COD',
      createdAt: {
        gte: new Date('2026-12-21T22:00Z'),
        lt: new Date('2026-12-22T22:00Z'),
      },
    });
    expect(shared.OR).toContainEqual({
      buyerName: { contains: 'Omar', mode: 'insensitive' },
    });
    expect(findMany.mock.calls[0][0].where.AND[0]).toEqual({
      ...shared,
      status: { in: ['CONFIRMED', 'PAID'] },
    });
    expect(meta).toMatchObject({
      total: 6,
      needsAction: 0,
      // Shipped is what is out with the courier now: neither delivered nor refused at the door.
      counts: { all: 34, toCheck: 3, toConfirm: 5, toShip: 6, shipped: 7 },
    });
  });

  it.each([
    ['yesterday', '2026-12-20T22:00Z', '2026-12-21T22:00Z'],
    ['week', '2026-12-15T22:00Z', '2026-12-22T22:00Z'],
  ])('uses Cairo calendar boundaries for %s', async (period, from, end) => {
    const { meta } = await service.list({ period }, '');
    expect(groupBy.mock.calls[0][0].where.createdAt).toEqual({
      gte: new Date(from),
      lt: new Date(end),
    });
    expect(meta).toMatchObject({ total: 34, needsAction: 8, totalPages: 2 });
  });
  it.each([{ period: 'future' }, { payment: 'cash' }, { status: 'UNKNOWN' }])(
    'rejects an unsupported filter %j',
    async (query) => {
      await expect(service.list(query, '')).rejects.toThrow();
      expect(groupBy).not.toHaveBeenCalled();
    },
  );
});
