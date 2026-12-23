import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { CostingService } from '../costing/costing.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { repaidPercent } from '../../common/lender-standing';
import { businessToday } from '../../common/dates';
import { LendersService } from './lenders.service';

/**
 * The Lenders page and one lender's page (§18, 2026-12-24): what is owed in
 * pounds today, how much is repaid, what is late and what comes next. The real
 * reads run over rows, so what is asserted is what the cards are given.
 */

const today = businessToday();
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const on = (days: number) =>
  new Date(at(today).getTime() + days * 86_400_000).toISOString().slice(0, 10);
const HASSAN = '11111111-1111-4111-8111-111111111111';

let n = 0;
type Row = Record<string, unknown>;

/** A friend's payment: 3,000 USD at 49.80 unless told otherwise. */
function loan(
  over: Row = {},
  repayments: Row[] = [],
  plan: [string, string][] | null = null,
) {
  const id = `f-${++n}`;
  return {
    id,
    lender: { id: HASSAN, name: 'Hassan', phone: null },
    purchaseOrder: { id: 'po', reference: 'PO-2026-0005' },
    handover: null,
    cycle: { id: 'c', code: 'CYC-1', status: 'SELLING' },
    currency: 'USD',
    amount: '3000',
    fxRateToEgp: '49.80',
    amountEgp: '149400',
    paidOn: at('2026-07-08'),
    note: null,
    removedAt: null,
    removalReason: null,
    repayments: repayments.map((r) => ({
      id: `r-${++n}`,
      paidOn: at('2026-10-05'),
      rateToEgp: '50.40',
      note: null,
      reversedAt: null,
      reversalReason: null,
      ...r,
    })),
    plans: plan
      ? [
          {
            id: `p-${++n}`,
            agreedOn: at('2026-10-06'),
            note: null,
            instalments: plan.map(([dueOn, amount], i) => ({
              id: `i-${++n}`,
              sequence: i + 1,
              dueOn: at(dueOn),
              amount,
            })),
          },
        ]
      : [],
    ...over,
  };
}

/** 2,000 USD of it, for 100,800 at 50.40: 1,200 lost to the rate. */
const twoThousand = {
  amountEgp: '100800',
  cleared: '2000',
  clearedAtOrderRateEgp: '99600',
  exchangeDiffEgp: '1200',
};

function setup(
  lenders: { name: string; financings: ReturnType<typeof loan>[] }[],
  rates: Record<string, string | null> = { USD: '50.86', AED: '13.85' },
) {
  const currencyRate = {
    findMany: jest.fn(({ where }: { where: { code: { in: string[] } } }) =>
      Promise.resolve(
        Object.entries(rates)
          .filter(([code]) => where.code.in.includes(code))
          .map(([code, rateToEgp]) => ({ code, rateToEgp })),
      ),
    ),
  };
  const rows = lenders.map((l) => ({
    id: HASSAN,
    phone: null,
    notes: null,
    deletedAt: null,
    ...l,
  }));
  const service = new LendersService(
    {
      currencyRate,
      lender: {
        findMany: () => Promise.resolve(rows),
        findUnique: () => Promise.resolve(rows[0]),
      },
    } as unknown as PrismaService,
    {} as AuditService,
    {} as NotificationsService,
    {} as CostingService,
  );
  return { service, currencyRate };
}

const card = async (...financings: ReturnType<typeof loan>[]) =>
  (await setup([{ name: 'Hassan', financings }]).service.list()).data[0];

describe('how much is repaid', () => {
  it.each([
    [3000, 2000, 67],
    [3000, 0, 0],
    [3000, 3000, 100],
    // Never "all of it" while a piastre is owed, nor "none" once some was.
    [3000, 2999.99, 99],
    [100000, 1, 1],
    // Nothing lent is not 100% repaid, and it does not divide by zero.
    [0, 0, 0],
  ])('%s lent, %s repaid: %s%%', (lent, repaid, expected) => {
    expect(repaidPercent(lent, repaid)).toBe(expected);
  });
});

describe("a lender's card", () => {
  it('says what is owed today in pounds, what was repaid and what it cost', async () => {
    const c = await card(
      loan(
        {},
        [twoThousand],
        [
          [on(17), '500'],
          [on(48), '500'],
        ],
      ),
    );
    expect(c.owed).toEqual([{ currency: 'USD', owed: '1000.00' }]);
    expect(c.owedToday.totalEgp).toBe('50860.00');
    expect(c.repaidPercent).toBe(67);
    expect(c.repaid).toEqual([{ currency: 'USD', amount: '2000.00' }]);
    expect(c.repaidEgp).toBe('100800.00');
    expect(c.exchangeDiffEgp).toBe('1200.00');
    expect(c.lastRepaidOn).toBe('2026-10-05');
    expect(c.nextDue).toEqual({
      dueOn: on(17),
      amounts: [{ currency: 'USD', amount: '500.00' }],
    });
    expect(c.overdueAmounts).toEqual([]);
    expect(c.overdueSince).toBeNull();
    expect(c.open.map((f) => f.repaidPercent)).toEqual([67]);
  });

  it('a reversed repayment repaid nothing: not the share, the pounds nor the date', async () => {
    const c = await card(
      loan({}, [{ ...twoThousand, reversedAt: new Date() }]),
    );
    expect(c).toMatchObject({
      repaidPercent: 0,
      repaid: [],
      repaidEgp: '0.00',
      exchangeDiffEgp: '0.00',
      lastRepaidOn: null,
    });
  });

  it('late is what was due before today; due today is not late, it is next', async () => {
    const c = await card(
      loan(
        {},
        [],
        [
          [on(-4), '700'],
          [on(-1), '300'],
          [on(0), '200'],
          [on(9), '100'],
        ],
      ),
    );
    expect(c.overdueAmounts).toEqual([{ currency: 'USD', amount: '1000.00' }]);
    expect(c.overdueSince).toBe(on(-4));
    expect(c.nextDue).toEqual({
      dueOn: on(0),
      amounts: [{ currency: 'USD', amount: '200.00' }],
    });
  });

  it('nothing owed: repaid in full, nothing late and nothing to pay, whatever the old plan says', async () => {
    const c = await card(
      loan(
        {},
        [
          {
            // Dated before the plan, so the plan itself counts none of it.
            amountEgp: '149400',
            cleared: '3000',
            clearedAtOrderRateEgp: '149400',
            exchangeDiffEgp: '0',
          },
        ],
        [[on(-30), '3000']],
      ),
    );
    expect(c).toMatchObject({
      owed: [],
      repaidPercent: 100,
      overdueAmounts: [],
      overdueSince: null,
      nextDue: null,
      open: [],
    });
  });

  it('somebody who never paid for anything has no share, and nothing to repay', async () => {
    const c = await card();
    expect(c).toMatchObject({
      repaidPercent: null,
      open: [],
      owed: [],
      nextDue: null,
    });
    expect(c.owedToday).toMatchObject({ totalEgp: '0.00', missingRate: false });
  });

  it('two loans in one currency share out by that currency, not by their rates', async () => {
    const paidOff = {
      amountEgp: '10000',
      cleared: '1000',
      clearedAtOrderRateEgp: '10000',
      exchangeDiffEgp: '0',
    };
    const c = await card(
      loan({ amount: '1000', fxRateToEgp: '10', amountEgp: '10000' }, [
        paidOff,
      ]),
      loan({ amount: '1000', fxRateToEgp: '50', amountEgp: '50000' }),
    );
    expect(c.repaidPercent).toBe(50);
    expect(c.open).toHaveLength(1);
  });

  it('in two currencies it is the pounds each was worth, never 1 AED for 1 USD', async () => {
    const c = await card(
      loan({ amount: '1000', fxRateToEgp: '50', amountEgp: '50000' }),
      loan(
        {
          currency: 'AED',
          amount: '1000',
          fxRateToEgp: '12.5',
          amountEgp: '12500',
        },
        [
          {
            amountEgp: '12500',
            cleared: '1000',
            clearedAtOrderRateEgp: '12500',
            exchangeDiffEgp: '0',
          },
        ],
      ),
    );
    expect(c.repaidPercent).toBe(20);
    expect(c.repaid).toEqual([{ currency: 'AED', amount: '1000.00' }]);
  });
});

describe("the Lenders page's three figures", () => {
  it('add up every friend, and ask for the rates once', async () => {
    const { service, currencyRate } = setup([
      {
        name: 'Hassan',
        financings: [loan({}, [twoThousand], [[on(17), '500']])],
      },
      {
        name: 'Karim',
        financings: [
          loan(
            { currency: 'AED', amount: '7000', amountEgp: '90000' },
            [],
            [
              [on(-4), '3500'],
              [on(27), '3500'],
            ],
          ),
        ],
      },
      { name: 'Mona', financings: [] },
    ]);
    expect((await service.list()).meta).toEqual({
      owedEgp: '147810.00',
      overdueEgp: '48475.00',
      overdueAmounts: [{ currency: 'AED', amount: '3500.00' }],
      nextDue: {
        dueOn: on(17),
        amounts: [{ currency: 'USD', amount: '500.00' }],
      },
      missingRate: false,
    });
    expect(currencyRate.findMany).toHaveBeenCalledTimes(1);
  });

  it('two friends due the same day are one day, each currency its own', async () => {
    const due = (over: Row, amount: string) =>
      loan(over, [], [[on(3), amount]]);
    const { service } = setup([
      { name: 'Hassan', financings: [due({}, '500'), due({}, '250')] },
      { name: 'Karim', financings: [due({ currency: 'AED' }, '100')] },
    ]);
    expect((await service.list()).meta.nextDue).toEqual({
      dueOn: on(3),
      amounts: [
        { currency: 'AED', amount: '100.00' },
        { currency: 'USD', amount: '750.00' },
      ],
    });
  });

  it('a currency with no rate is said to be missing, never counted as zero', async () => {
    const { service } = setup(
      [{ name: 'Hassan', financings: [loan(), loan({ currency: 'AED' })] }],
      { USD: '50', AED: null },
    );
    const { data, meta } = await service.list();
    expect(meta).toMatchObject({ owedEgp: '150000.00', missingRate: true });
    expect(data[0].owedToday.lines).toEqual([
      expect.objectContaining({ currency: 'AED', owedEgp: null }),
      expect.objectContaining({ currency: 'USD', owedEgp: '150000.00' }),
    ]);
  });
});

describe("one lender's page", () => {
  it('leaves a removed payment out of every figure, and still lists it', async () => {
    const { service } = setup([
      {
        name: 'Hassan',
        financings: [
          loan({}, [twoThousand]),
          loan({ removedAt: new Date(), amount: '9999' }),
        ],
      },
    ]);
    const { data } = await service.findOne(HASSAN);
    expect(data.financings).toHaveLength(2);
    expect(data).toMatchObject({
      repaidPercent: 67,
      repaidEgp: '100800.00',
      exchangeDiffEgp: '1200.00',
    });
    expect(data.owedToday.totalEgp).toBe('50860.00');
  });
});
