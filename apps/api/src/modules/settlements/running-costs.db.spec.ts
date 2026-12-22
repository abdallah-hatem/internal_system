import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { Prisma, PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { CostingService } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { DeliveriesService } from '../shipping/deliveries.service';
import { InventoryService } from '../inventory/inventory.service';
import { PaymentsService } from '../payments/payments.service';
import { SalesService } from '../sales/sales.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { LedgerService } from '../ledger/ledger.service';
import { ProfitDrawsService } from '../profit-draws/profit-draws.service';
import { SettlementsService } from './settlements.service';
import { lockRunningCosts } from '../../common/running-costs';
import { quietRunningCosts } from '../../common/running-costs-quiet-spec';
import { cashPosition } from '../../common/cash-position';
import type { SessionTokensService } from '../auth/session-tokens.service';
import { UsersService } from '../users/users.service';

/**
 * Costs with no cycle are the core partners' (BUSINESS_LOGIC §8, owner
 * 2026-12-22: "expenses un assigned to cycles should be taken from business
 * money like from the 4 partners shares … not recorded against all cycles"),
 * against a real Postgres.
 *
 * They never enter a cycle's figures; each core partner's equal share comes
 * out of his next payout, once. What a settlement took while they were shared
 * to cycles (2026-11-08 to 2026-12-22) stays with it. Built the way the
 * business builds a cycle (CLAUDE.md §4).
 *
 *   INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/motorcycle_parts_<name> \
 *     npx jest running-costs.db --runInBand
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

suite('costs with no cycle are the core partners’ (Postgres)', () => {
  jest.setTimeout(60_000);

  let prisma: PrismaClient;
  let deliveries: DeliveriesService;
  let inventory: InventoryService;
  let sales: SalesService;
  let payments: PaymentsService;
  let settlements: SettlementsService;
  let analytics: AnalyticsService;
  let ledger: LedgerService;
  let draws: ProfitDrawsService;
  let cyclesService: CyclesService;
  let users: UsersService;
  let actor: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const notifications = {
      createForMultipleUsers: jest.fn(),
      create: jest.fn(),
    } as unknown as NotificationsService;
    const costing = new CostingService(db);
    const cycles = new CyclesService(db, audit, notifications);
    cyclesService = cycles;
    deliveries = new DeliveriesService(
      db,
      audit,
      notifications,
      costing,
      cycles,
    );
    inventory = new InventoryService(db, audit, notifications, costing, cycles);
    payments = new PaymentsService(db, audit);
    sales = new SalesService(db, audit, payments, {
      createForMultipleUsers: () => Promise.resolve({ count: 0 }),
    });
    settlements = new SettlementsService(db, audit, costing);
    analytics = new AnalyticsService(db);
    ledger = new LedgerService(db, audit);
    draws = new ProfitDrawsService(db, audit, settlements, costing);
    users = new UsersService(db, settlements, {
      revokeAllForUser: jest.fn(),
    } as unknown as SessionTokensService);
    actor = (await partner('Actor')).id;
  });
  afterAll(async () => {
    // What these tests left waiting must not come off the next suite's payouts.
    await quietRunningCosts(prisma);
    await prisma.$disconnect();
  });

  // Only the partners a test makes share its costs, and nothing another test
  // left waiting comes off its payouts.
  beforeEach(async () => {
    await quietRunningCosts(prisma, { closeSelling: true });
    await prisma.partner.updateMany({ data: { active: false } });
  });

  // ─── Fixtures ───────────────────────────────────────────────────────

  /** A core partner who joined `joined` days ago; later calls join later that day. */
  let nth = 0;
  async function partner(name: string, joined = 60) {
    const tag = randomUUID().slice(0, 8);
    return prisma.user.create({
      data: {
        email: `rc-${name.toLowerCase()}-${tag}@example.test`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
        partner: {
          create: {
            displayName: `${name} ${tag}`,
            createdAt: new Date(Date.now() - joined * 86_400_000 + nth++ * 10),
          },
        },
      },
    });
  }

  /**
   * A cycle with core partners (1,000 each; two new ones unless given) and a
   * temporary investor (2,000): 40 ordered at 100, a 400 leg, all delivered
   * (110 a unit landed). `sell()` checks the stock in — the cycle walks to
   * Selling — and sells 10 at 200 (profit 900), paid in full.
   */
  type Person = Awaited<ReturnType<typeof partner>>;
  async function cycle(given?: Person[]) {
    const tag = randomUUID().slice(0, 8);
    const cores = given ?? [await partner('A'), await partner('B')];
    const investor = await prisma.user.create({
      data: {
        email: `rc-inv-${tag}@example.test`,
        passwordHash: 'x',
        role: 'TEMP_INVESTOR',
        // An investor may have a partner record too: his role decides.
        partner: {
          create: {
            displayName: `Investor ${tag}`,
            createdAt: new Date(Date.now() - 60 * 86_400_000),
          },
        },
      },
    });
    const c = await prisma.importCycle.create({
      data: {
        code: `RC-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: 'ARRIVED_EGYPT',
      },
    });
    const joined = Date.now() - 60_000;
    const rows = [
      ...cores.map((c) => ({
        participantType: 'CORE_PARTNER',
        partnerUserId: c.id,
        investorUserId: null,
        amount: 1000,
      })),
      {
        participantType: 'TEMP_INVESTOR',
        partnerUserId: null,
        investorUserId: investor.id,
        amount: 2000,
      },
    ];
    const participants = [];
    for (const [i, r] of rows.entries()) {
      participants.push(
        await prisma.cycleParticipant.create({
          data: {
            cycleId: c.id,
            participantType: r.participantType as never,
            partnerUserId: r.partnerUserId,
            investorUserId: r.investorUserId,
            contributionAmount: r.amount,
            createdAt: new Date(joined + i * 1000),
            updatedAt: new Date(joined + i * 1000),
          },
        }),
      );
    }
    const supplier = await prisma.supplier.create({
      data: { name: `RC ${tag}`, country: 'AE' },
    });
    const product = await prisma.product.create({
      data: { sku: `RC-${tag}`, name: `RC part ${tag}` },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        cycleId: c.id,
        supplierId: supplier.id,
        reference: `PO-${tag}`,
        currency: 'EGP',
        fxRateToEgp: 1,
        orderedOn: new Date(`${daysAgo(30)}T00:00:00Z`),
        status: 'CONFIRMED',
      },
    });
    const item = await prisma.purchaseOrderItem.create({
      data: {
        purchaseOrderId: po.id,
        productId: product.id,
        orderedQty: 40,
        unitPrice: 100,
        lineTotal: 4000,
      },
    });
    const leg = await prisma.shippingLeg.create({
      data: {
        cycleId: c.id,
        sequence: 1,
        origin: 'Dubai, UAE',
        destination: 'Cairo, Egypt',
        departedOn: new Date(`${daysAgo(20)}T00:00:00Z`),
        status: 'IN_TRANSIT',
        costBasis: 'FLAT',
        amount: 400,
        amountEgp: 400,
      },
    });
    await prisma.shipmentDeparture.create({
      data: {
        legId: leg.id,
        departedOn: new Date(`${daysAgo(20)}T00:00:00Z`),
        lines: { create: [{ purchaseOrderItemId: item.id, qty: 40 }] },
      },
    });
    const { data: delivery } = await deliveries.recordDelivery(
      leg.id,
      {
        arrivedOn: daysAgo(5),
        lines: [{ purchaseOrderItemId: item.id, qty: 40 }],
      },
      actor,
    );
    const d = delivery as unknown as { id: string; lines: { id: string }[] };
    const sell = async () => {
      await inventory.verifyStock(
        c.id,
        {
          deliveryId: d.id,
          items: [{ deliveryLineId: d.lines[0].id, receivedQty: 40 }],
        },
        actor,
      );
      const shop = await prisma.customer.create({
        data: {
          type: 'B2B',
          displayName: `RC shop ${tag}`,
          verificationStatus: 'VERIFIED',
        },
      });
      await sales.create(
        {
          customerId: shop.id,
          channel: 'B2B',
          currency: 'EGP',
          items: [{ productId: product.id, quantity: 10, unitPrice: 200 }],
          confirm: true,
        },
        actor,
      );
      const order = await prisma.saleOrder.findFirstOrThrow({
        where: { customerId: shop.id },
      });
      await payments.create(
        {
          customerId: shop.id,
          amount: 2000,
          currency: 'EGP',
          orderId: order.id,
        },
        actor,
      );
    };
    return { cycle: c, cores, investor, participants, sell };
  }

  async function sellingCycle(given?: Person[]) {
    const made = await cycle(given);
    await made.sell();
    return made;
  }

  const spend = (amount: number, extra: Record<string, unknown> = {}) =>
    ledger.create(
      {
        kind: 'EXPENSE',
        category: 'rent',
        amount,
        currency: 'EGP',
        ...extra,
      },
      actor,
    );

  /** A cost's shares, stored, in the order the partners joined. */
  const sharesOf = async (costEntryId: string) =>
    (
      await prisma.runningCostShare.findMany({
        where: { costEntryId },
        orderBy: { partner: { partner: { createdAt: 'asc' } } },
      })
    ).map((s) => s.amount.toFixed(2));

  /** What stands against a cost, by partner. */
  const chargesOf = async (costEntryId: string) =>
    new Map(
      (
        await prisma.runningCostCharge.findMany({
          where: { costEntryId, releasedAt: null },
        })
      ).map((c) => [c.partnerUserId, c.amount.toFixed(2)]),
    );

  /** As the rule of 2026-11-08 left a cost: a part on each cycle, no shares. */
  async function sharedOldWay(
    costEntryId: string,
    parts: [cycleId: string, amount: number][],
  ) {
    await prisma.runningCostShare.deleteMany({ where: { costEntryId } });
    await prisma.runningCostAllocation.createMany({
      data: parts.map(([cycleId, amountEgp]) => ({
        costEntryId,
        cycleId,
        amountEgp,
      })),
    });
  }
  const partsLeft = (costEntryId: string) =>
    prisma.runningCostAllocation.count({ where: { costEntryId } });

  /** Every figure of a cycle a cost could move. */
  async function figures(cycleId: string) {
    const { data: p } = await settlements.preview(cycleId);
    const row = (await analytics.getCycleProfitability()).data.find(
      (x) => x.cycleId === cycleId,
    );
    const room = (await draws.forCycle(cycleId)).data;
    return {
      preview: p,
      analytics: row,
      profit: room.profitEgp,
      collected: room.collectedProfitEgp,
      shares: room.partners.map((x) => x.shareOfCollectedEgp),
    };
  }

  async function approved(cycleId: string) {
    const id = (await settlements.calculate(cycleId, actor)).data!.id;
    await settlements.approve(id, actor);
    return id;
  }
  const payIt = (id: string) =>
    settlements.markPaid(id, actor, { acceptRemainingStock: true });
  const pay = async (cycleId: string) => {
    const id = await approved(cycleId);
    await payIt(id);
    return id;
  };

  /** What a settlement handed each participant, by the ledger (cash). */
  const handed = async (settlementId: string) =>
    (
      await prisma.financialTransaction.findMany({
        where: { relatedId: settlementId, type: 'SETTLEMENT_PAYOUT' },
      })
    )
      .map((r) => Number(r.amount))
      .sort((x, y) => x - y);

  const summary = async () =>
    (
      await settlements.runningCosts({
        from: daysAgo(400),
        to: daysAgo(-1),
      })
    ).data;

  const profitOf = async (cycleId: string) =>
    (await settlements.project(cycleId))!.pnl.grossProfit.toFixed(2);

  async function refusal(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      const body = e.getResponse() as {
        code: string;
        params?: Record<string, unknown>;
      };
      return { status: e.getStatus(), code: body.code, params: body.params };
    }
    throw new Error('expected a refusal');
  }

  // ─── No cycle's figures ─────────────────────────────────────────────

  it('a cost with no cycle moves no cycle figure: preview, cost lines, Analytics, profit collected', async () => {
    const one = await sellingCycle();
    const two = await sellingCycle();
    const before = [await figures(one.cycle.id), await figures(two.cycle.id)];
    expect(before[0].preview.grossProfitEgp).toBe('900.00');
    await spend(645);
    await spend(215, { occurredOn: daysAgo(4) });
    expect([await figures(one.cycle.id), await figures(two.cycle.id)]).toEqual(
      before,
    );
    const draft = (await settlements.calculate(one.cycle.id, actor)).data!;
    expect(draft.grossProfitEgp!.toFixed(2)).toBe('900.00');
    expect(draft.costBreakdown).toEqual({ costs: [] });
  });

  it('a cycle with nothing sold and nothing charged to it shows no loss', async () => {
    const { cycle: c } = await cycle();
    await spend(860);
    const { data } = await settlements.preview(c.id);
    expect([data.grossProfitEgp, data.expensesEgp]).toEqual(['0.00', '0.00']);
    expect((await settlements.cyclesWithProfitActivity([c.id])).size).toBe(0);
  });

  it('a cost recorded on a cycle is still that cycle’s, investors included, and never the partners’', async () => {
    const { cycle: c } = await sellingCycle();
    const { data } = await spend(300, { category: 'fuel', cycleId: c.id });
    expect(await profitOf(c.id)).toBe('600.00');
    expect(await sharesOf(data.id)).toEqual([]);
    expect((await summary()).spentEgp).toBe('0.00');
  });

  it('the business’s net profit counts it once — recorded, then taken from payouts, then put back', async () => {
    const { cycle: c } = await sellingCycle();
    const read = async () => {
      const { data: k } = await analytics.getDashboardKPIs();
      const { data: p } = await analytics.getProfitAndLoss();
      return [k.netProfit, k.totalExpenses, p.expensesEgp];
    };
    const [net, spent, pnl] = await read();
    const cash = (await cashPosition(prisma)).cashOnHand;
    await spend(400);
    const once = [net - 400, spent + 400, pnl + 400];
    expect(await read()).toEqual(once);
    const id = await pay(c.id);
    expect(await read()).toEqual(once);
    // Cash: the cost, and 4,900 of payouts less the 400 kept back.
    expect(cash.sub((await cashPosition(prisma)).cashOnHand).toFixed(2)).toBe(
      '4900.00',
    );
    await settlements.reverse(id, 'recount', actor);
    expect(await read()).toEqual(once);
    expect(cash.sub((await cashPosition(prisma)).cashOnHand).toFixed(2)).toBe(
      '400.00',
    );
  });

  // ─── Whose it is ────────────────────────────────────────────────────

  it('100 over three and over four partners adds up to the piastre, the odd one on the last to join', async () => {
    const three = [await partner('A'), await partner('B'), await partner('C')];
    const first = await spend(100);
    expect(await sharesOf(first.data.id)).toEqual(['33.33', '33.33', '33.34']);
    await partner('D');
    const second = await spend(100);
    expect(await sharesOf(second.data.id)).toEqual([
      '25.00',
      '25.00',
      '25.00',
      '25.00',
    ]);
    const third = await spend(0.03);
    expect(await sharesOf(third.data.id)).toEqual([
      '0.00',
      '0.00',
      '0.00',
      '0.03',
    ]);
    // Three on one payout: their parts and D's waiting are the cost.
    const { cycle: c } = await sellingCycle(three);
    await pay(c.id);
    const s = await summary();
    expect([s.spentEgp, s.chargedEgp, s.waitingEgp]).toEqual([
      '200.03',
      '175.00',
      '25.03',
    ]);
  });

  it('the partners pay it from their payouts, on a line of its own; the investor pays nothing of it', async () => {
    const w = await sellingCycle();
    const { data: cost } = await spend(400);
    const id = await approved(w.cycle.id);
    // The screen, before paying: exactly what paying takes.
    const shown = (await settlements.findOne(id)).data.breakdown!.participants;
    expect(
      shown.map((p) => [p.runningCostsEgp, p.runningCostsStatus, p.paidEgp]),
    ).toEqual([
      ['-200.00', 'projected', '1025.00'],
      ['-200.00', 'projected', '1025.00'],
      ['0.00', 'none', '2450.00'],
    ]);
    await payIt(id);
    const paid = (await settlements.findOne(id)).data;
    expect(
      paid.breakdown!.participants.map((p) => [
        p.runningCostsStatus,
        p.paidEgp,
      ]),
    ).toEqual([
      ['charged', '1025.00'],
      ['charged', '1025.00'],
      ['none', '2450.00'],
    ]);
    expect(await handed(id)).toEqual([1025, 1025, 2450]);
    expect(paid.grossProfitEgp!.toFixed(2)).toBe('900.00');
    expect(await chargesOf(cost.id)).toEqual(
      new Map(w.cores.map((c) => [c.id, '200.00'])),
    );
    const lines = paid.lines.filter((l) => l.component === 'RUNNING_COSTS');
    expect(lines.map((l) => l.participantId).sort()).toEqual(
      w.participants
        .slice(0, 2)
        .map((p) => p.id)
        .sort(),
    );
  });

  it('a partner who joined after the cost’s day owes nothing of it; one who leaves keeps his share waiting', async () => {
    const [a, b] = [await partner('A'), await partner('B')];
    const late = await partner('Late', 2);
    const { data: old } = await spend(100, { occurredOn: daysAgo(5) });
    expect(await sharesOf(old.id)).toEqual(['50.00', '50.00']);
    const { data: now } = await spend(90);
    expect(await sharesOf(now.id)).toEqual(['30.00', '30.00', '30.00']);
    await users.update(b.id, { status: 'INACTIVE' });
    const { cycle: c } = await sellingCycle([a, b, late]);
    await pay(c.id);
    expect(await chargesOf(old.id)).toEqual(new Map([[a.id, '50.00']]));
    expect(await chargesOf(now.id)).toEqual(
      new Map([
        [a.id, '30.00'],
        [late.id, '30.00'],
      ]),
    );
    const s = await summary();
    expect(s.waitingEgp).toBe('80.00');
    expect(s.partners.find((p) => p.userId === b.id)).toMatchObject({
      waitingEgp: '80.00',
      active: false,
    });
  });

  it('a cost left with no shares by the old rule: fixed just before a partner leaves, so his part never moves onto the others', async () => {
    const people = [await partner('A'), await partner('B'), await partner('C')];
    const w = await sellingCycle(people);
    const { data: cost } = await spend(90);
    await sharedOldWay(cost.id, [[w.cycle.id, 90]]);
    await users.update(people[2].id, { status: 'INACTIVE' });
    expect(await sharesOf(cost.id)).toEqual(['30.00', '30.00', '30.00']);
    await pay(w.cycle.id);
    expect(await chargesOf(cost.id)).toEqual(
      new Map(people.slice(0, 2).map((p) => [p.id, '30.00'])),
    );
  });

  it('a cost a partner paid from his own pocket: he is credited all of it, and shares it like the others', async () => {
    const people = [await partner('A'), await partner('B')];
    const { data } = await spend(60, { paidByUserId: people[0].id });
    expect(await sharesOf(data.id)).toEqual(['30.00', '30.00']);
    const credit = await prisma.partnerAccountMovement.findFirstOrThrow({
      where: { partnerUserId: people[0].id, kind: 'EXPENSE_PAID' },
    });
    expect(credit.amountEgp.toFixed(2)).toBe('60.00');
  });

  // ─── Once, and only as far as a payout goes ─────────────────────────

  it('two payouts at the same moment take it once between them', async () => {
    const people = [await partner('A'), await partner('B')];
    const one = await sellingCycle(people);
    const two = await sellingCycle(people);
    const { data: cost } = await spend(500);
    const ids = [await approved(one.cycle.id), await approved(two.cycle.id)];
    await Promise.all(ids.map(payIt));
    expect(await chargesOf(cost.id)).toEqual(
      new Map(people.map((p) => [p.id, '250.00'])),
    );
    expect(
      await prisma.runningCostCharge.count({ where: { costEntryId: cost.id } }),
    ).toBe(2);
    const cash = [...(await handed(ids[0])), ...(await handed(ids[1]))];
    expect(cash.reduce((x, y) => x + y, 0)).toBe(9800 - 500);
  });

  /** Runs `work` while another payout holds the running costs, then lets it take `charge`. */
  async function whileHeld(
    work: () => Promise<unknown>,
    charge: (tx: Prisma.TransactionClient) => Promise<unknown>,
  ) {
    let started: Promise<unknown> = Promise.resolve();
    await prisma.$transaction(async (tx) => {
      await lockRunningCosts(tx);
      started = work().then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      await new Promise((r) => setTimeout(r, 400));
      await charge(tx);
    });
    return (await started) as { value?: unknown; error?: unknown };
  }

  it('a payout waits for the one before it and takes only what that one left', async () => {
    const people = [await partner('A'), await partner('B')];
    const one = await sellingCycle(people);
    const two = await sellingCycle(people);
    const { data: cost } = await spend(500);
    const first = await approved(one.cycle.id);
    const second = await approved(two.cycle.id);
    const done = await whileHeld(
      () => payIt(second),
      (tx) =>
        tx.runningCostCharge.create({
          data: {
            costEntryId: cost.id,
            settlementId: first,
            participantId: one.participants[0].id,
            partnerUserId: people[0].id,
            amount: 250,
          },
        }),
    );
    expect(done.error).toBeUndefined();
    expect(await handed(second)).toEqual([975, 1225, 2450]);
  });

  it('an undo waits for a payout taking the cost, then is refused', async () => {
    const w = await sellingCycle();
    const { data: cost } = await spend(500);
    const id = await approved(w.cycle.id);
    const done = await whileHeld(
      () => ledger.reverse(cost.id, 'typo', actor),
      (tx) =>
        tx.runningCostCharge.create({
          data: {
            costEntryId: cost.id,
            settlementId: id,
            participantId: w.participants[0].id,
            partnerUserId: w.cores[0].id,
            amount: 250,
          },
        }),
    );
    expect(
      ((done.error as HttpException).getResponse() as { code: string }).code,
    ).toBe('RUNNING_COST_CHARGED');
  });

  it('a core partner who also put money in as an investor pays once, from his core share only', async () => {
    const w = await sellingCycle();
    const [a] = w.cores;
    await prisma.cycleParticipant.update({
      where: { id: w.participants[2].id },
      data: { investorUserId: a.id },
    });
    const { data: cost } = await spend(4000); // 2,000 each: more than his core payout
    const id = await pay(w.cycle.id);
    expect((await chargesOf(cost.id)).get(a.id)).toBe('1225.00');
    expect(await handed(id)).toEqual([2450]);
    const lines = await prisma.settlementLine.findMany({
      where: { settlementId: id, component: 'RUNNING_COSTS' },
    });
    expect(lines.map((l) => l.participantId)).not.toContain(
      w.participants[2].id,
    );
  });

  it('two clicks on one Mark paid: one pays, the other is refused, charged once', async () => {
    const w = await sellingCycle();
    const { data: cost } = await spend(500);
    const id = await approved(w.cycle.id);
    const done = await Promise.allSettled([payIt(id), payIt(id)]);
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(
      await prisma.runningCostCharge.count({ where: { costEntryId: cost.id } }),
    ).toBe(2);
  });

  it('a payout smaller than the share: all of it goes, oldest cost first, and the rest comes off the next one', async () => {
    const people = [await partner('A'), await partner('B')];
    const one = await sellingCycle(people);
    const { data: newer } = await spend(1000, { occurredOn: daysAgo(1) });
    const { data: older } = await spend(2000, { occurredOn: daysAgo(3) });
    const first = await pay(one.cycle.id);
    // 1,225 each: 1,000 of the older, 225 of the newer; nothing handed over.
    expect(await chargesOf(older.id)).toEqual(
      new Map(people.map((p) => [p.id, '1000.00'])),
    );
    expect(await chargesOf(newer.id)).toEqual(
      new Map(people.map((p) => [p.id, '225.00'])),
    );
    expect(await handed(first)).toEqual([2450]);
    expect((await summary()).waitingEgp).toBe('550.00');
    const two = await sellingCycle(people);
    const second = await pay(two.cycle.id);
    expect(await handed(second)).toEqual([950, 950, 2450]);
    expect((await summary()).waitingEgp).toBe('0.00');
  });

  it('money he already took early is off the payout first: the cost takes only from what is left', async () => {
    const w = await sellingCycle();
    const [a] = w.cores;
    await draws.create(
      w.cycle.id,
      { partnerUserId: a.id, amountEgp: 225 },
      actor,
    );
    const { data: cost } = await spend(4000); // 2,000 each, recorded after
    const id = await pay(w.cycle.id);
    expect((await chargesOf(cost.id)).get(a.id)).toBe('1000.00');
    expect((await chargesOf(cost.id)).get(w.cores[1].id)).toBe('1225.00');
    // Nothing owed is invented by the cost.
    expect(
      await prisma.profitDraw.count({ where: { carriedFromSettlementId: id } }),
    ).toBe(0);
  });

  // ─── Undo ───────────────────────────────────────────────────────────

  it('a cost a payout took cannot be undone until that settlement is reversed; then it is owed by nobody', async () => {
    const w = await sellingCycle();
    const { data: cost } = await spend(300);
    const id = await pay(w.cycle.id);
    expect(await refusal(ledger.reverse(cost.id, 'typo', actor))).toMatchObject(
      {
        code: 'RUNNING_COST_CHARGED',
        params: { cycles: w.cycle.code },
      },
    );
    await settlements.reverse(id, 'recount', actor);
    await ledger.reverse(cost.id, 'typo', actor);
    expect((await summary()).waitingEgp).toBe('0.00');
    const again = await pay(w.cycle.id);
    expect(await handed(again)).toEqual([1225, 1225, 2450]);
  });

  it('reversing the settlement puts the shares back to waiting; the next payout takes them, once', async () => {
    const w = await sellingCycle();
    const { data: cost } = await spend(300);
    const first = await pay(w.cycle.id);
    await settlements.reverse(first, 'recount', actor);
    expect(await chargesOf(cost.id)).toEqual(new Map());
    expect((await summary()).waitingEgp).toBe('300.00');
    const rows = await prisma.financialTransaction.findMany({
      where: { relatedId: first },
    });
    expect(
      rows.reduce(
        (s, r) => s + (r.direction === 'INFLOW' ? 1 : -1) * Number(r.amount),
        0,
      ),
    ).toBe(0);
    const again = await pay(w.cycle.id);
    expect(await handed(again)).toEqual([1075, 1075, 2450]);
    expect((await summary()).chargedEgp).toBe('300.00');
  });

  it('undone while a payout takes it: one of the two wins, never a charge for a cost that is gone', async () => {
    for (let i = 0; i < 3; i++) {
      const w = await sellingCycle();
      const { data: cost } = await spend(300);
      const id = await approved(w.cycle.id);
      const [, undo] = await Promise.allSettled([
        payIt(id),
        ledger.reverse(cost.id, 'typo', actor),
      ]);
      const taken = (await chargesOf(cost.id)).size;
      expect(taken).toBe(undo.status === 'fulfilled' ? 0 : 2);
      await prisma.partner.updateMany({ data: { active: false } });
    }
  });

  // ─── Profit taken early ─────────────────────────────────────────────

  it('a core partner cannot take early the profit his waiting costs will take; an investor’s limit does not move', async () => {
    const w = await sellingCycle();
    const [a, b] = w.cores;
    const roomOf = async (userId: string) =>
      (await draws.forCycle(w.cycle.id)).data.partners.find(
        (p) => p.partnerUserId === userId,
      )!;
    const investor = await roomOf(w.investor.id);
    expect((await roomOf(a.id)).availableEgp).toBe('225.00');
    const { data: cost } = await spend(100.01);
    expect(await roomOf(a.id)).toMatchObject({
      runningCostsEgp: '50.00',
      availableEgp: '175.00',
    });
    expect((await roomOf(b.id)).availableEgp).toBe('174.99');
    expect(await roomOf(w.investor.id)).toEqual(investor);
    const over = { partnerUserId: a.id, amountEgp: 175.01 };
    expect(await refusal(draws.create(w.cycle.id, over, actor))).toMatchObject({
      code: 'PROFIT_DRAW_OVER_AVAILABLE',
      params: { available: '175.00', costs: '50.00' },
    });
    await draws.create(w.cycle.id, { ...over, amountEgp: 175 }, actor);
    // More than his whole share waiting: nothing, never below nothing.
    await spend(10_000);
    expect((await roomOf(b.id)).availableEgp).toBe('0.00');
    // Undone, his room is back.
    await ledger.reverse(cost.id, 'typo', actor);
    expect((await roomOf(b.id)).runningCostsEgp).toBe('5000.00');
  });

  // ─── What the rule of 2026-11-08 left behind ────────────────────────

  it('two costs split over two open cycles: neither cycle bears them from the first read, and the partners owe all of it', async () => {
    const people = [
      await partner('A'),
      await partner('B'),
      await partner('C'),
      await partner('D'),
    ];
    const one = await sellingCycle(people);
    const two = await cycle(people);
    const before = [await figures(one.cycle.id), await figures(two.cycle.id)];
    const { data: domain } = await spend(215);
    const { data: server } = await spend(645);
    await sharedOldWay(domain.id, [
      [one.cycle.id, 107.5],
      [two.cycle.id, 107.5],
    ]);
    await sharedOldWay(server.id, [
      [one.cycle.id, 322.5],
      [two.cycle.id, 322.5],
    ]);
    // Read, before anything is written.
    expect([await figures(one.cycle.id), await figures(two.cycle.id)]).toEqual(
      before,
    );
    const s = await summary();
    expect([s.spentEgp, s.sharedEgp, s.waitingEgp]).toEqual([
      '860.00',
      '0.00',
      '860.00',
    ]);
    expect(s.partners.map((p) => p.shareEgp)).toEqual([
      '215.00',
      '215.00',
      '215.00',
      '215.00',
    ]);
    expect(await partsLeft(server.id)).toBe(2);
    // The payout of one takes all four parts, once; the parts are gone for good.
    await pay(one.cycle.id);
    expect(await partsLeft(server.id)).toBe(0);
    expect((await summary()).chargedEgp).toBe('860.00');
    expect((await settlements.preview(one.cycle.id)).data.grossProfitEgp).toBe(
      '900.00',
    );
    expect((await figures(two.cycle.id)).analytics).toEqual(
      before[1].analytics,
    );
  });

  it('a draft calculated with a shared part is refused at approval; calculated again it has none — then and once paid', async () => {
    const w = await sellingCycle();
    const { data: cost } = await spend(400);
    const draft = (await settlements.calculate(w.cycle.id, actor)).data!;
    await sharedOldWay(cost.id, [[w.cycle.id, 400]]);
    await prisma.settlement.update({
      where: { id: draft.id },
      data: {
        costBreakdown: {
          costs: [{ kind: 'shared', category: 'rent', amountEgp: '400.00' }],
        },
      },
    });
    expect((await refusal(settlements.approve(draft.id, actor))).code).toBe(
      'SETTLEMENT_STALE_COSTS',
    );
    const id = await pay(w.cycle.id);
    expect(await handed(id)).toEqual([1025, 1025, 2450]);
    expect(await profitOf(w.cycle.id)).toBe('900.00');
  });

  it('a cost partly on a settled cycle: its settlement keeps that part, and the partners owe only the open one', async () => {
    const people = [await partner('A'), await partner('B')];
    const settled = await sellingCycle(people);
    const open = await sellingCycle(people);
    const { data: cost } = await spend(200);
    const id = await approved(settled.cycle.id);
    // As approved under the old rule: 100 of it inside that settlement.
    await sharedOldWay(cost.id, [
      [settled.cycle.id, 100],
      [open.cycle.id, 100],
    ]);
    expect(await profitOf(settled.cycle.id)).toBe('800.00');
    expect(await profitOf(open.cycle.id)).toBe('900.00');
    const s = await summary();
    expect([s.sharedEgp, s.waitingEgp]).toEqual(['100.00', '100.00']);
    expect(s.cycles).toEqual([
      {
        cycleId: settled.cycle.id,
        code: settled.cycle.code,
        sharedEgp: '100.00',
      },
    ]);
    await pay(open.cycle.id);
    expect(await chargesOf(cost.id)).toEqual(
      new Map(people.map((p) => [p.id, '50.00'])),
    );
    await payIt(id);
    expect((await summary()).chargedEgp).toBe('100.00');
    // Neither taken nor undone again while either stands.
    expect((await refusal(ledger.reverse(cost.id, 'typo', actor))).code).toBe(
      'RUNNING_COST_CHARGED',
    );
    expect(await profitOf(settled.cycle.id)).toBe('800.00');
  });

  it('that settlement reversed: its part is the partners’ too, and never the cycle’s again when it settles anew', async () => {
    const people = [await partner('A'), await partner('B')];
    const w = await sellingCycle(people);
    const { data: cost } = await spend(200);
    const id = await approved(w.cycle.id);
    await sharedOldWay(cost.id, [[w.cycle.id, 200]]);
    expect(await refusal(ledger.reverse(cost.id, 'typo', actor))).toMatchObject(
      {
        code: 'RUNNING_COST_SETTLED',
        params: { cycles: w.cycle.code },
      },
    );
    expect((await summary()).waitingEgp).toBe('0.00');
    await settlements.reverse(id, 'recount', actor);
    expect((await summary()).waitingEgp).toBe('200.00');
    const again = await pay(w.cycle.id);
    expect(await handed(again)).toEqual([1125, 1125, 2450]);
    expect(await profitOf(w.cycle.id)).toBe('900.00');
    expect((await summary()).sharedEgp).toBe('0.00');
  });

  it('a cycle moved to Settlement by hand does not take its old part back with it', async () => {
    const w = await cycle();
    const { data: cost } = await spend(80);
    await sharedOldWay(cost.id, [[w.cycle.id, 80]]);
    await w.sell();
    // Whatever walked it to Selling dropped the part; put one back.
    await prisma.runningCostAllocation.deleteMany({
      where: { costEntryId: cost.id },
    });
    await sharedOldWay(cost.id, [[w.cycle.id, 80]]);
    await cyclesService.transition(w.cycle.id, 'SETTLEMENT', actor);
    expect(await profitOf(w.cycle.id)).toBe('900.00');
    expect((await summary()).waitingEgp).toBe('80.00');
  });

  it('a part on a cancelled cycle was never settled: the partners owe it', async () => {
    const w = await cycle();
    const { data: cost } = await spend(80);
    await sharedOldWay(cost.id, [[w.cycle.id, 80]]);
    await prisma.importCycle.update({
      where: { id: w.cycle.id },
      data: { status: 'CANCELLED' },
    });
    expect((await summary()).waitingEgp).toBe('80.00');
  });

  it('two costs recorded at once: each has its shares once', async () => {
    await partner('A');
    await partner('B');
    const made = await Promise.all([spend(10), spend(20), spend(30)]);
    for (const m of made) expect(await sharesOf(m.data.id)).toHaveLength(2);
    expect((await summary()).waitingEgp).toBe('60.00');
  });
});
