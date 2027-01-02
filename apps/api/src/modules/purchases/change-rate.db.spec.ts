import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { CostingService } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { PurchasesService } from './purchases.service';

/**
 * The rate of an order still in draft (§15, 2027-01-02), against a real
 * Postgres: the cycle's cost follows it, and every way to change it that the
 * rule does not allow is refused and changes nothing.
 *
 * Runs only when INTEGRATION_DATABASE_URL points at a THROWAWAY database with
 * the migrations applied — never the dev database (CLAUDE.md rule 6).
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;
const ACTOR = randomUUID();

suite('changing the rate of a draft order', () => {
  let prisma: PrismaClient;
  let purchases: PurchasesService;
  let cycles: CyclesService;
  let costing: CostingService;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    await prisma.user.create({
      data: {
        id: ACTOR,
        email: `change-rate-${ACTOR}@example.test`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
      },
    });
    const db = prisma as unknown as PrismaService;
    const notifications = {
      createForMultipleUsers: jest.fn(),
    } as unknown as NotificationsService;
    const audit = new AuditService(db);
    costing = new CostingService(db);
    cycles = new CyclesService(db, audit, notifications);
    purchases = new PurchasesService(db, audit, notifications);
  });
  afterAll(() => prisma.$disconnect());

  /** 10 ordered at 100 AED, at 14.5 to the pound: 14,500 EGP. */
  async function order(over: { currency?: string; rate?: number } = {}) {
    const tag = randomUUID().slice(0, 8);
    const supplier = await prisma.supplier.create({
      data: { name: `Rate supplier ${tag}`, country: 'CN' },
    });
    const product = await prisma.product.create({
      data: { sku: `RATE-${tag}`, name: `Rate part ${tag}` },
    });
    const cycle = await prisma.importCycle.create({
      data: {
        code: `RATE-${tag}`,
        originType: 'CHINA',
        currency: 'EGP',
        status: 'PURCHASING',
      },
    });
    const { data } = await purchases.create(
      cycle.id,
      {
        supplierId: supplier.id,
        currency: over.currency ?? 'AED',
        fxRateToEgp: over.rate ?? 14.5,
        orderedOn: '2026-08-20',
        items: [{ productId: product.id, orderedQty: 10, unitPrice: 100 }],
      },
      ACTOR,
    );
    return { id: data.id, cycleId: cycle.id, supplier };
  }
  const rateOf = async (id: string) =>
    (
      await prisma.purchaseOrder.findUniqueOrThrow({ where: { id } })
    ).fxRateToEgp.toFixed(4);
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return (e.getResponse() as { code: string }).code;
    }
    return 'nothing refused it';
  };

  it('the cycle costs the order at the new rate, up or down, and the change is on record', async () => {
    const po = await order();
    expect((await costing.cycleCost(po.cycleId)).goodsEgp.toFixed(2)).toBe(
      '14500.00',
    );
    await purchases.changeRate(po.id, 14.8123, ACTOR);
    expect((await costing.cycleCost(po.cycleId)).goodsEgp.toFixed(2)).toBe(
      '14812.30',
    );
    await purchases.changeRate(po.id, 14.1, ACTOR);
    expect((await costing.cycleCost(po.cycleId)).goodsEgp.toFixed(2)).toBe(
      '14100.00',
    );
    const log = await prisma.auditLog.findMany({
      where: { entityId: po.id, action: 'UPDATE' },
      orderBy: { occurredAt: 'asc' },
    });
    expect(log.map((l) => [l.beforeJson, l.afterJson])).toEqual([
      [{ fxRateToEgp: '14.5' }, { fxRateToEgp: '14.8123' }],
      [{ fxRateToEgp: '14.8123' }, { fxRateToEgp: '14.1' }],
    ]);
  });

  it.each([
    [0, 'RATE_NOT_POSITIVE'],
    [-14, 'RATE_NOT_POSITIVE'],
    [NaN, 'RATE_NOT_POSITIVE'],
    [undefined, 'RATE_NOT_POSITIVE'],
    ['', 'RATE_NOT_POSITIVE'],
    [14.52421, 'RATE_TOO_PRECISE'],
    [1e15, 'VALIDATION_FAILED'],
  ])('a rate of %p is refused: %s', async (rate, code) => {
    const po = await order();
    expect(await refusal(purchases.changeRate(po.id, rate, ACTOR))).toBe(code);
    expect(await rateOf(po.id)).toBe('14.5000');
  });

  it('an order that does not exist is not found', async () => {
    for (const id of [randomUUID(), 'not-an-id'])
      expect(await refusal(purchases.changeRate(id, 15, ACTOR))).toMatch(
        /NOT_FOUND/,
      );
  });

  it('an order in pounds keeps its rate of 1', async () => {
    const po = await order({ currency: 'EGP', rate: 1 });
    expect(await refusal(purchases.changeRate(po.id, 2, ACTOR))).toBe(
      'BASE_CURRENCY_RATE_FIXED',
    );
  });

  it('once the cycle leaves Purchasing the order is confirmed and its rate is locked', async () => {
    const po = await order();
    await prisma.$transaction((tx) =>
      tx.purchaseOrder.updateMany({
        where: { cycleId: po.cycleId, status: 'DRAFT' },
        data: { status: 'CONFIRMED' },
      }),
    );
    expect(await refusal(purchases.changeRate(po.id, 15, ACTOR))).toBe(
      'PO_RATE_LOCKED',
    );
    expect(await rateOf(po.id)).toBe('14.5000');
  });

  it('a draft stranded on a cycle past buying is refused too', async () => {
    const po = await order();
    await prisma.importCycle.update({
      where: { id: po.cycleId },
      data: { status: 'CANCELLED' },
    });
    expect(await refusal(purchases.changeRate(po.id, 15, ACTOR))).toBe(
      'CYCLE_STATUS_BLOCKS_PO',
    );
  });

  it('it may not fall below what was refunded, and may reach it exactly', async () => {
    const po = await order();
    await purchases.recordRefund(
      po.id,
      { amount: 14000, currency: 'EGP', fxRateToEgp: 1 },
      ACTOR,
    );
    expect(await refusal(purchases.changeRate(po.id, 13.9999, ACTOR))).toBe(
      'PO_RATE_BELOW_REFUNDS',
    );
    await purchases.changeRate(po.id, 14, ACTOR);
    expect(await rateOf(po.id)).toBe('14.0000');
  });

  it('a friend’s standing payment stops a lower rate, never a higher one', async () => {
    const po = await order();
    const lender = await prisma.lender.create({
      data: { name: `Rate friend ${randomUUID().slice(0, 8)}` },
    });
    const paid = await prisma.lenderFinancing.create({
      data: {
        lenderId: lender.id,
        purchaseOrderId: po.id,
        cycleId: po.cycleId,
        amount: 1000,
        currency: 'AED',
        fxRateToEgp: 14.5,
        amountEgp: 14500,
        paidOn: new Date('2026-08-21T00:00:00Z'),
        createdBy: ACTOR,
      },
    });
    expect(await refusal(purchases.changeRate(po.id, 14.4, ACTOR))).toBe(
      'PO_RATE_FRIEND_PAID',
    );
    await purchases.changeRate(po.id, 14.6, ACTOR);
    await prisma.lenderFinancing.update({
      where: { id: paid.id },
      data: { removedAt: new Date() },
    });
    await purchases.changeRate(po.id, 14.4, ACTOR);
    expect(await rateOf(po.id)).toBe('14.4000');
  });

  it('a status change and a rate change at once: confirmed orders keep the rate they were confirmed at', async () => {
    const po = await order();
    const [moved, changed] = await Promise.allSettled([
      cycles.transition(po.cycleId, 'PREPARING', ACTOR),
      purchases.changeRate(po.id, 15, ACTOR),
    ]);
    expect(moved.status).toBe('fulfilled');
    expect(await rateOf(po.id)).toBe(
      changed.status === 'fulfilled' ? '15.0000' : '14.5000',
    );
    expect(await refusal(purchases.changeRate(po.id, 16, ACTOR))).toBe(
      'PO_RATE_LOCKED',
    );
  });
});
