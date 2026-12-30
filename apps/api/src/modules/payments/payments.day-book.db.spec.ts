import { randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { AnalyticsService } from '../analytics/analytics.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { PaymentPlansService } from '../payment-plans/payment-plans.service';
import { businessToday } from '../../common/dates';
import { PaymentsService } from './payments.service';

/**
 * The day book's figures (owner 2026-12-22, Payments B): a day's total is the
 * whole day's whatever page it is read on, a reversed payment is in no total,
 * and the cards over the lists say what the lists come to.
 *
 * Runs only against a THROWAWAY database (CLAUDE.md rule 6):
 *
 *   INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/motorcycle_parts_<name> \
 *     npx jest payments.day-book.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

type Day = {
  day: string;
  count: number;
  totals: { currency: string; amount: string }[];
};

suite('the day book (Postgres)', () => {
  let prisma: PrismaClient;
  let payments: PaymentsService;
  let plans: PaymentPlansService;
  let analytics: AnalyticsService;
  const made: string[] = [];

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const bell = {
      create: jest.fn(),
    } as unknown as NotificationsService;
    payments = new PaymentsService(db, audit, bell);
    plans = new PaymentPlansService(db, audit, bell);
    analytics = new AnalyticsService(db);
  });
  afterAll(async () => {
    await prisma.paymentPlan.deleteMany({
      where: { customerId: { in: made } },
    });
    await prisma.payment.deleteMany({ where: { customerId: { in: made } } });
    await prisma.customer.deleteMany({ where: { id: { in: made } } });
    await prisma.$disconnect();
  });

  const shop = async (name = `Day book ${randomUUID().slice(0, 6)}`) => {
    const c = await prisma.customer.create({
      data: { type: 'B2B', displayName: name, verificationStatus: 'VERIFIED' },
    });
    made.push(c.id);
    return c;
  };
  const pay = (
    customerId: string,
    day: string,
    amount: string,
    over: { status?: string; currency?: string } = {},
  ) =>
    prisma.payment.create({
      data: {
        customerId,
        amount,
        currency: 'EGP',
        receivedOn: new Date(`${day}T00:00:00Z`),
        method: 'CASH',
        ...over,
      },
    });
  const page = async (query: Record<string, unknown>) => {
    const res = await payments.findAll(query);
    return { rows: res.data, days: (res.meta as { days?: Day[] }).days };
  };

  it('a day split across pages says the whole day on each of them', async () => {
    const { id: customerId } = await shop();
    await pay(customerId, '2026-09-10', '100.10');
    await pay(customerId, '2026-09-10', '200.20');
    await pay(customerId, '2026-09-10', '300.30');
    await pay(customerId, '2026-09-09', '50.00');

    const first = await page({ customerId, page: 1, pageSize: 2 });
    const second = await page({ customerId, page: 2, pageSize: 2 });
    const tenth = {
      day: '2026-09-10',
      count: 3,
      totals: [{ currency: 'EGP', amount: '600.60' }],
    };
    expect(first.days).toEqual([tenth]);
    expect(second.days).toEqual([
      tenth,
      {
        day: '2026-09-09',
        count: 1,
        totals: [{ currency: 'EGP', amount: '50.00' }],
      },
    ]);
  });

  it('is in order of the day received, not the day entered, so a day is in one piece', async () => {
    const { id: customerId } = await shop();
    await pay(customerId, '2026-09-10', '1');
    // Entered later, received earlier; then one more for the 10th.
    await pay(customerId, '2026-09-01', '2');
    await pay(customerId, '2026-09-10', '3');
    const { rows } = await page({ customerId, page: 1 });
    expect(rows.map((r) => Number(r.amount))).toEqual([3, 1, 2]);
  });

  it('a reversed payment is counted and in no total; currencies are never added together, pounds first', async () => {
    const { id: customerId } = await shop();
    await pay(customerId, '2026-09-10', '1000');
    await pay(customerId, '2026-09-10', '70', { currency: 'AED' });
    await pay(customerId, '2026-09-10', '9999', { status: 'REVERSED' });
    await pay(customerId, '2026-09-08', '5', { status: 'REVERSED' });
    const { days } = await page({ customerId, page: 1 });
    expect(days).toEqual([
      {
        day: '2026-09-10',
        count: 3,
        totals: [
          { currency: 'EGP', amount: '1000.00' },
          { currency: 'AED', amount: '70.00' },
        ],
      },
      { day: '2026-09-08', count: 1, totals: [] },
    ]);
  });

  it('follows the search, the shop and the dates: only what the list is showing is added up', async () => {
    const a = await shop();
    const b = await shop();
    await pay(a.id, '2026-09-10', '10');
    await pay(b.id, '2026-09-10', '20');
    await pay(a.id, '2026-09-11', '40');
    const search = await page({ page: 1, search: a.displayName });
    expect(search.days?.map((d) => [d.day, d.totals[0].amount])).toEqual([
      ['2026-09-11', '40.00'],
      ['2026-09-10', '10.00'],
    ]);
    const dated = await page({
      customerId: a.id,
      page: 1,
      from: '2026-09-10',
      to: '2026-09-10',
    });
    expect(dated.days?.map((d) => d.day)).toEqual(['2026-09-10']);
    // Nothing found, and a page past the end: no days, never an error.
    expect(
      (await page({ page: 1, search: `none ${randomUUID()}` })).days,
    ).toEqual([]);
    expect((await page({ customerId: a.id, page: 99 })).days).toEqual([]);
    // The export and the assistant walk cursors and are not told days.
    expect((await page({ customerId: a.id })).days).toBeUndefined();
  });

  it('this month: what came in is the dashboard’s Collected; reversed is apart; last month is in neither', async () => {
    const now = new Date();
    const today = businessToday(now);
    const before = (await analytics.getPaymentSummary(now)).data.month;
    const collected = async () =>
      (await analytics.getDashboardKPIs(now)).data.month.collected;
    const collectedBefore = await collected();
    const { id } = await shop();
    await pay(id, today, '120.50');
    await pay(id, today, '30', { status: 'REVERSED' });
    const lastMonth = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    lastMonth.setUTCDate(0);
    await pay(id, lastMonth.toISOString().slice(0, 10), '777');
    const after = (await analytics.getPaymentSummary(now)).data.month;
    const egp = (m: typeof after, k: 'received' | 'reversed') =>
      Number(m[k].totals.find((t) => t.currency === 'EGP')?.amount ?? 0);
    expect(egp(after, 'received') - egp(before, 'received')).toBeCloseTo(120.5);
    expect(after.received.count - before.received.count).toBe(1);
    expect(egp(after, 'reversed') - egp(before, 'reversed')).toBeCloseTo(30);
    expect(after.reversed.count - before.reversed.count).toBe(1);
    // Collected is also less cash handed back, which the day book lists as
    // nothing: so what this added, not the totals other suites left behind.
    expect((await collected()) - collectedBefore).toBeCloseTo(
      egp(after, 'received') - egp(before, 'received'),
    );
  });

  describe('the contracts’ cards', () => {
    const inDays = (n: number) => {
      const d = new Date(`${businessToday()}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d;
    };
    const plan = (
      customerId: string,
      lines: [number, number][],
      status: 'ACTIVE' | 'CANCELLED' = 'ACTIVE',
    ) =>
      prisma.paymentPlan.create({
        data: {
          reference: `PLAN-T-${randomUUID().slice(0, 8)}`,
          customerId,
          agreedOn: inDays(-60),
          status,
          totalEgp: lines.reduce((s, [, a]) => s + a, 0),
          instalments: {
            create: lines.map(([due, amount], i) => ({
              sequence: i + 1,
              dueOn: inDays(due),
              amount,
            })),
          },
        },
      });

    it('add up to the list, count a shop behind once, take today and the fourteenth day but not the fifteenth, and leave out a cancelled plan', async () => {
      const before = (await plans.summary()).data;
      const late = await shop();
      const onTime = await shop();
      await plan(late.id, [
        [-10, 100],
        [0, 200],
        [14, 300],
        [15, 400],
      ]);
      await plan(late.id, [[-1, 50]]);
      await plan(onTime.id, [[40, 1000]]);
      await plan(onTime.id, [[-5, 9999]], 'CANCELLED');
      const after = (await plans.summary()).data;
      const grew = (k: Exclude<keyof typeof after, 'dueSoonDays'>) =>
        Number(after[k]) - Number(before[k]);
      expect(grew('contracts')).toBe(3);
      expect(grew('open')).toBe(3);
      expect(grew('remainingEgp')).toBeCloseTo(2050);
      expect(grew('overdueEgp')).toBeCloseTo(150);
      expect(grew('shopsBehind')).toBe(1);
      expect(grew('dueSoonEgp')).toBeCloseTo(500);
      expect(grew('dueSoonInstalments')).toBe(2);

      const list = (await plans.findAll({ limit: 200 })).data;
      const sum = (k: 'remainingEgp' | 'overdueEgp') =>
        list.reduce((s, p) => s + Number(p[k]), 0);
      expect(list.length).toBe(after.contracts);
      expect(sum('remainingEgp')).toBeCloseTo(Number(after.remainingEgp));
      expect(sum('overdueEgp')).toBeCloseTo(Number(after.overdueEgp));
    });

    it('a part-paid instalment falls due for what is left of it; a plan paid off is closed', async () => {
      const { id } = await shop();
      const before = (await plans.summary()).data;
      await plan(id, [
        [5, 100],
        [60, 100],
      ]);
      await pay(id, businessToday(), '30');
      const mid = (await plans.summary()).data;
      expect(Number(mid.dueSoonEgp) - Number(before.dueSoonEgp)).toBeCloseTo(
        70,
      );
      await pay(id, businessToday(), '170');
      const paid = (await plans.summary()).data;
      expect(paid.open).toBe(before.open);
      expect(paid.contracts - before.contracts).toBe(1);
      expect(paid.remainingEgp).toBe(before.remainingEgp);
    });
  });
});
