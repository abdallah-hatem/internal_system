import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient, Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { CostingService } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import { PartnerAccountsService } from '../partner-accounts/partner-accounts.service';
import { PaymentsService } from '../payments/payments.service';
import { ProfitDrawsService } from '../profit-draws/profit-draws.service';
import { SalesService } from '../sales/sales.service';
import { SettlementsService } from '../settlements/settlements.service';
import { DeliveriesService } from '../shipping/deliveries.service';
import { StockDamagesService } from '../inventory/stock-damages.service';
import { StockTransfersService } from './stock-transfers.service';
import { CycleRemainderService } from './cycle-remainder.service';
import { UsersService } from '../users/users.service';
import { cashPosition } from '../../common/cash-position';
import { quietRunningCosts } from '../../common/running-costs-quiet-spec';
import { recordContributionChange } from '../../common/contribution-ledger';
import { businessToday } from '../../common/dates';

/**
 * A cycle's remainder (BUSINESS_LOGIC §8 — owner 2026-12-01: "lets say we
 * finished 90% of cycle 1 we want to settle to take money but there is still
 * another 10% … just so I can clear the big cycle"), against a real Postgres.
 *
 * Built the way the business builds it (CLAUDE.md §4): a cycle, a purchase
 * order, a leg that left, a delivery and a verified receipt; sales confirmed
 * and paid and samples left at a shop through the services; Keep the rest
 * open, Mark paid, the reversal and the undo through the services the
 * screens call. Tests are named after the blind scenarios
 * (remainder-scenarios.md), adjusted to the decisions of 2026-12-01; the
 * scenarios' own F1 figures are pinned in `common/cycle-remainder.spec.ts`.
 *
 * The parent P: 170 units at 100 and a 1,700 leg — landed 110 each, goods
 * 18,700.00 — 50 chains sold at 200 and paid (profit 4,500.00), salaries
 * 1,870.00 charged, 4 helmets left at a shop. Partners A 10,000 and B 8,000.
 * Keeping the rest open — 100 pads (11,000.00), 16 helmets on the shelf
 * (1,760.00) and the 4 at the shop (440.00) — keeps 13,200.00 of goods and
 * carries 1,870 × 13,200 ÷ 18,700 = 1,320.00: capital 14,520.00, A 8,066.67
 * and B 6,453.33. P's profit 2,630.00 becomes 3,950.00: A 2,194.44, B
 * 1,755.56; payouts 12,194.44 and 9,755.56, of which 4,127.77 and 3,302.23
 * are handed over — 7,430.00 of cash out.
 *
 * Runs only when INTEGRATION_DATABASE_URL points at a THROWAWAY database with
 * the migrations applied (CLAUDE.md rule 6), with `--runInBand`.
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

// Each test builds a whole cycle in Postgres; on a busy CI machine that can pass Jest's 5 s default.
jest.setTimeout(60_000);

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const daysAgo = (n: number) =>
  businessToday(new Date(Date.now() - n * 86_400_000));

suite('a cycle keeps its slow tail open as a remainder (Postgres)', () => {
  let prisma: PrismaClient;
  let transfers: StockTransfersService;
  let remainders: CycleRemainderService;
  let settlements: SettlementsService;
  let costing: CostingService;
  let analytics: AnalyticsService;
  let deliveries: DeliveriesService;
  let inventory: InventoryService;
  let sales: SalesService;
  let payments: PaymentsService;
  let draws: ProfitDrawsService;
  let ledger: LedgerService;
  let accounts: PartnerAccountsService;
  let cycles: CyclesService;
  let users: UsersService;
  let actor: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const notifications = {
      createForMultipleUsers: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn(),
    } as unknown as NotificationsService;
    costing = new CostingService(db);
    cycles = new CyclesService(db, audit, notifications);
    deliveries = new DeliveriesService(
      db,
      audit,
      notifications,
      costing,
      cycles,
    );
    inventory = new InventoryService(db, audit, notifications, costing, cycles);
    payments = new PaymentsService(db, audit);
    sales = new SalesService(db, audit, payments, notifications);
    settlements = new SettlementsService(db, audit, costing);
    analytics = new AnalyticsService(db);
    draws = new ProfitDrawsService(db, audit, settlements, costing);
    users = new UsersService(
      db,
      settlements,
      {} as unknown as ConstructorParameters<typeof UsersService>[2],
    );
    transfers = new StockTransfersService(db, audit);
    remainders = new CycleRemainderService(db, audit, transfers);
    ledger = new LedgerService(db, audit);
    accounts = new PartnerAccountsService(db, audit, costing);
    actor = (await person('A')).id;
  });
  afterAll(() => prisma.$disconnect());
  beforeEach(() => quietRunningCosts(prisma));

  // ─── Fixtures ─────────────────────────────────────────────────────────

  async function person(
    name: string,
    role: 'CORE_PARTNER' | 'TEMP_INVESTOR' = 'CORE_PARTNER',
  ) {
    const tag = randomUUID().slice(0, 8);
    return prisma.user.create({
      data: {
        email: `rem-${name.toLowerCase()}-${tag}@example.test`,
        passwordHash: 'x',
        role,
        partner: { create: { displayName: `${name} ${tag}` } },
      },
    });
  }

  async function product(name: string) {
    const tag = randomUUID().slice(0, 8);
    return prisma.product.create({
      data: { sku: `REM-${tag}`, name: `${name} ${tag}`, status: 'ACTIVE' },
    });
  }

  /** A cycle that bought, shipped, received and checked in `items`, then selling. */
  async function cycleOf(
    items: { productId: string; qty: number; unitPrice: number }[],
    legCost: number,
    seats: {
      userId: string;
      type: 'CORE_PARTNER' | 'TEMP_INVESTOR';
      put: number;
    }[],
  ) {
    const tag = randomUUID().slice(0, 8);
    const supplier = await prisma.supplier.create({
      data: { name: `Rem ${tag}`, country: 'AE' },
    });
    const cycle = await prisma.importCycle.create({
      data: {
        code: `REM-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: 'ARRIVED_EGYPT',
      },
    });
    const participants = [];
    let i = 0;
    for (const s of seats) {
      const p = await prisma.cycleParticipant.create({
        data: {
          cycleId: cycle.id,
          participantType: s.type,
          partnerUserId: s.type === 'CORE_PARTNER' ? s.userId : null,
          investorUserId: s.type === 'TEMP_INVESTOR' ? s.userId : null,
          contributionAmount: s.put,
          createdAt: new Date(Date.now() - 60_000 + i++),
        },
      });
      await prisma.$transaction((tx) =>
        recordContributionChange(tx, {
          cycleId: cycle.id,
          cycleCode: cycle.code,
          participantId: p.id,
          before: 0,
          after: s.put,
          isInvestor: s.type === 'TEMP_INVESTOR',
          actorId: actor,
        }),
      );
      participants.push(p);
    }
    const po = await prisma.purchaseOrder.create({
      data: {
        cycleId: cycle.id,
        supplierId: supplier.id,
        reference: `PO-${tag}`,
        currency: 'EGP',
        fxRateToEgp: 1,
        orderedOn: new Date(`${daysAgo(40)}T00:00:00Z`),
        status: 'CONFIRMED',
      },
    });
    const poItems = [];
    for (const it of items) {
      poItems.push(
        await prisma.purchaseOrderItem.create({
          data: {
            purchaseOrderId: po.id,
            productId: it.productId,
            orderedQty: it.qty,
            unitPrice: it.unitPrice,
            lineTotal: it.qty * it.unitPrice,
          },
        }),
      );
    }
    const leg = await prisma.shippingLeg.create({
      data: {
        cycleId: cycle.id,
        sequence: 1,
        origin: 'Dubai, UAE',
        destination: 'Cairo, Egypt',
        departedOn: new Date(`${daysAgo(30)}T00:00:00Z`),
        status: 'IN_TRANSIT',
        costBasis: 'FLAT',
        amount: legCost,
        amountEgp: legCost,
      },
    });
    await prisma.shipmentDeparture.create({
      data: {
        legId: leg.id,
        departedOn: new Date(`${daysAgo(30)}T00:00:00Z`),
        lines: {
          create: poItems.map((p) => ({
            purchaseOrderItemId: p.id,
            qty: p.orderedQty,
          })),
        },
      },
    });
    const { data: delivery } = await deliveries.recordDelivery(
      leg.id,
      {
        arrivedOn: daysAgo(20),
        lines: poItems.map((p) => ({
          purchaseOrderItemId: p.id,
          qty: Number(p.orderedQty),
        })),
      },
      actor,
    );
    const d = delivery as unknown as {
      id: string;
      lines: { id: string; qty: unknown }[];
    };
    await inventory.verifyStock(
      cycle.id,
      {
        deliveryId: d.id,
        items: d.lines.map((l) => ({
          deliveryLineId: l.id,
          receivedQty: Number(l.qty),
        })),
      },
      actor,
    );
    await prisma.importCycle.update({
      where: { id: cycle.id },
      data: { status: 'SELLING' },
    });
    return { cycle, participants };
  }

  async function shop() {
    return prisma.customer.create({
      data: {
        type: 'B2B',
        displayName: `Rem shop ${randomUUID().slice(0, 6)}`,
        verificationStatus: 'VERIFIED',
      },
    });
  }

  /** P as described above; `investor` adds a temporary investor (4,000). */
  async function world(opts: { investor?: boolean; samples?: boolean } = {}) {
    const pad = await product('Pad');
    const helmet = await product('Helmet');
    const chain = await product('Chain');
    const b = await person('B');
    const investor = opts.investor
      ? await person('Investor', 'TEMP_INVESTOR')
      : null;
    const p = await cycleOf(
      [
        { productId: pad.id, qty: 100, unitPrice: 100 },
        { productId: helmet.id, qty: 20, unitPrice: 100 },
        { productId: chain.id, qty: 50, unitPrice: 100 },
      ],
      1700,
      [
        { userId: actor, type: 'CORE_PARTNER', put: 10000 },
        { userId: b.id, type: 'CORE_PARTNER', put: 8000 },
        ...(investor
          ? [{ userId: investor.id, type: 'TEMP_INVESTOR' as const, put: 4000 }]
          : []),
      ],
    );
    const customer = await shop();
    const sale = (await sales.create(
      {
        customerId: customer.id,
        channel: 'B2B',
        currency: 'EGP',
        confirm: true,
        items: [{ productId: chain.id, quantity: 50, unitPrice: 200 }],
      },
      actor,
    )) as { data: { id: string } };
    await payments.create(
      {
        customerId: customer.id,
        amount: 10000,
        currency: 'EGP',
        orderId: sale.data.id,
      },
      actor,
    );
    await prisma.financialTransaction.create({
      data: {
        type: 'EXPENSE',
        category: 'salaries',
        direction: 'OUTFLOW',
        amount: 1870,
        currency: 'EGP',
        cycleId: p.cycle.id,
        occurredOn: new Date(`${daysAgo(10)}T00:00:00Z`),
        reason: 'salaries',
        createdBy: actor,
      },
    });
    let samplesOrder: string | null = null;
    if (opts.samples !== false) {
      const left = (await sales.create(
        {
          samples: true,
          customerId: customer.id,
          channel: 'B2B',
          currency: 'EGP',
          items: [{ productId: helmet.id, quantity: 4, unitPrice: 150 }],
        },
        actor,
      )) as { data: { id: string } };
      samplesOrder = left.data.id;
    }
    return { p, b, investor, pad, helmet, chain, customer, samplesOrder };
  }
  type World = Awaited<ReturnType<typeof world>>;

  /** Keep the rest open: every pad and helmet on the shelf, the samples too. */
  const keep = (
    w: World,
    opts: {
      pads?: number;
      helmets?: number;
      samples?: number;
      carry?: boolean;
      movedOn?: string;
    } = {},
  ) =>
    remainders.create(
      w.p.cycle.id,
      {
        reason: 'Settle the main part, keep the slow tail open',
        movedOn: opts.movedOn,
        lines: [
          { productId: w.pad.id, qty: opts.pads ?? 100 },
          { productId: w.helmet.id, qty: opts.helmets ?? 16 },
        ],
        samples: w.samplesOrder
          ? [
              {
                orderId: w.samplesOrder,
                productId: w.helmet.id,
                qty: opts.samples ?? 4,
              },
            ]
          : [],
        carryCosts: opts.carry ?? true,
      },
      actor,
    );

  const remainderOf = async (w: World) => {
    const r = (await remainders.forParent(w.p.cycle.id)).data;
    if (!r) throw new Error('no remainder');
    return r;
  };

  async function refusal(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return (e.getResponse() as { code: string }).code;
    }
    throw new Error('expected a refusal, got success');
  }

  const preview = async (cycleId: string) =>
    (await settlements.preview(cycleId)).data;

  /** Calculate → Approve → Mark paid, as the settlement screen does. */
  async function settle(
    cycleId: string,
    opts: { leaveInPartnerUserIds?: string[] } = {},
  ) {
    const draft = (await settlements.calculate(cycleId, actor)).data!;
    await settlements.approve(draft.id, actor);
    await settlements.markPaid(draft.id, actor, opts);
    return draft.id;
  }

  const putIn = async (participantId: string) => {
    const rows = await prisma.financialTransaction.findMany({
      where: { relatedType: 'CYCLE_PARTICIPANT', relatedId: participantId },
    });
    return rows
      .reduce(
        (s, r) =>
          r.direction === 'INFLOW' ? s.add(r.amount) : s.sub(r.amount),
        D(0),
      )
      .toFixed(2);
  };

  const businessWide = async () => {
    const kpis = (await analytics.getDashboardKPIs()).data as Record<
      string,
      unknown
    >;
    const cash = await cashPosition(prisma);
    const rows = (await analytics.getCycleProfitability()).data as {
      profit: unknown;
    }[];
    return {
      netProfit: kpis.netProfit,
      totalExpenses: kpis.totalExpenses,
      activeCycles: Number(kpis.activeCycles),
      cashOnHand: cash.cashOnHand.toFixed(2),
      sumOfCycleProfits: rows
        .reduce((s, c) => s.add(D(String(c.profit))), D(0))
        .toFixed(2),
    };
  };

  // ─── A. Creating it ───────────────────────────────────────────────────

  it('S1 — Keep the rest open: one move carrying 1,320.00, capital 14,520.00, A 8,066.67 / B 6,453.33, samples re-pointed', async () => {
    const w = await world();
    const before = (await preview(w.p.cycle.id)).grossProfitEgp;
    expect(D(before).toFixed(2)).toBe('2630.00');

    // The preview is what confirming writes.
    const pv = (
      await remainders.preview(w.p.cycle.id, {
        lines: [
          { productId: w.pad.id, qty: 100 },
          { productId: w.helmet.id, qty: 16 },
        ],
        samples: [{ orderId: w.samplesOrder!, productId: w.helmet.id, qty: 4 }],
        carryCosts: true,
      })
    ).data;
    expect(pv).toMatchObject({
      goodsEgp: '13200.00',
      carriedEgp: '1320.00',
      capitalEgp: '14520.00',
    });
    expect(pv.shares.map((s) => s.shareEgp)).toEqual(['8066.67', '6453.33']);

    const r = (await keep(w)).data!;
    expect(r).toMatchObject({
      code: `${w.p.cycle.code} · R`,
      status: 'SELLING',
      state: 'OPEN',
      goodsEgp: '13200.00',
      carriedEgp: '1320.00',
      capitalEgp: '14520.00',
      units: '116.000',
      samplesUnits: '4.000',
      funded: false,
      undo: { allowed: true },
    });
    expect(
      r.participants.map((p) => [
        p.shareEgp,
        p.toComeEgp,
        p.putInEgp,
        p.owedEgp,
      ]),
    ).toEqual([
      ['8066.67', '8066.67', '0.00', '0.00'],
      ['6453.33', '6453.33', '0.00', '0.00'],
    ]);

    // Exactly one move, carrying, its two ledger pairs.
    const moves = await prisma.stockTransfer.findMany({
      where: { fromCycleId: w.p.cycle.id },
      include: { carriedCosts: true },
    });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ toCycleId: r.id, carriesCosts: true });
    expect(D(moves[0].carriedTotalEgp).toFixed(2)).toBe('1320.00');
    const pairs = await prisma.financialTransaction.findMany({
      where: { relatedType: 'STOCK_TRANSFER', relatedId: moves[0].id },
    });
    expect(
      pairs
        .map(
          (t) =>
            `${t.category} ${t.cycleId === w.p.cycle.id ? 'P' : 'R'} ${t.direction} ${D(t.amount).toFixed(2)}`,
        )
        .sort(),
    ).toEqual([
      'cycle_carried_cost P INFLOW 1320.00',
      'cycle_carried_cost R OUTFLOW 1320.00',
      'cycle_transfer P INFLOW 13200.00',
      'cycle_transfer R OUTFLOW 13200.00',
    ]);

    // S1.6: the shop's samples order is unchanged, its draws now on R.
    const order = await prisma.saleOrder.findUniqueOrThrow({
      where: { id: w.samplesOrder! },
      include: {
        items: {
          include: { allocations: { include: { inventoryBatch: true } } },
        },
      },
    });
    expect(order.status).toBe('SAMPLES');
    const drawn = order.items.flatMap((i) => i.allocations);
    expect(drawn.reduce((s, a) => s.add(a.qty), D(0)).toFixed(3)).toBe('4.000');
    expect(drawn.every((a) => a.inventoryBatch.cycleId === r.id)).toBe(true);

    // The transfer reads as kept open, and is undone only with the remainder.
    const listed = (await transfers.forCycle(w.p.cycle.id)).data.out[0];
    expect(listed.keptOpen).toBe(true);
    expect(listed.undo).toMatchObject({
      allowed: false,
      code: 'TRANSFER_UNDO_REMAINDER',
    });
    expect(await refusal(transfers.undo(moves[0].id, 'x', actor))).toBe(
      'TRANSFER_UNDO_REMAINDER',
    );
  });

  it('S2 — the parent settles: no unsold-stock or samples refusal, profit 3,950.00 with the five "carried to" lines', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const p = await preview(w.p.cycle.id);
    expect(D(p.grossProfitEgp).toFixed(2)).toBe('3950.00');
    expect(p.costs).toEqual(
      expect.arrayContaining([
        {
          kind: 'carriedOut',
          of: 'charge',
          category: 'salaries',
          cycle: { id: r.id, code: r.code },
          amountEgp: '-1320.00',
        },
      ]),
    );
    const draft = (await settlements.calculate(w.p.cycle.id, actor)).data!;
    // "If paid today": the left-in line on the draft.
    const b = (await settlements.findOne(draft.id)).data as unknown as {
      breakdown: {
        remainderCode: string;
        participants: {
          leftInRemainderEgp: string;
          leftInRemainderStatus: string;
          handedEgp: string;
        }[];
      };
    };
    expect(b.breakdown.remainderCode).toBe(r.code);
    expect(
      b.breakdown.participants.map((x) => [
        x.leftInRemainderStatus,
        x.leftInRemainderEgp,
        x.handedEgp,
      ]),
    ).toEqual([
      ['projected', '-8066.67', '4127.77'],
      ['projected', '-6453.33', '3302.23'],
    ]);
  });

  it('S5 — R takes the partners still on P (an exited investor none, a partner not on P none), shares by contribution, no custom split', async () => {
    const w = await world({ investor: true });
    const inv = w.p.participants.find(
      (x) => x.participantType === 'TEMP_INVESTOR',
    )!;
    await draws.exit(w.p.cycle.id, inv.id, {}, actor);
    const frozen = await prisma.cycleParticipant.findUniqueOrThrow({
      where: { id: inv.id },
    });
    await person('Youssef'); // a fourth core partner, not on P
    const r = (await keep(w)).data!;
    const seats = await prisma.cycleParticipant.findMany({
      where: { cycleId: r.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(
      seats.map((s) => [s.participantType, s.partnerUserId, s.customProfitPct]),
    ).toEqual([
      ['CORE_PARTNER', actor, null],
      ['CORE_PARTNER', w.b.id, null],
    ]);
    // S32: the exited investor is untouched by the split.
    expect(
      await prisma.cycleParticipant.findUniqueOrThrow({
        where: { id: inv.id },
      }),
    ).toEqual(frozen);
  });

  it('S6/S31 — R is independent on the list, tagged in pickers, and uses no cycle number', async () => {
    const w = await world();
    const before = await businessWide();
    const r = (await keep(w)).data!;
    const after = await businessWide();
    expect(after.activeCycles).toBe(before.activeCycles + 1);
    const office = await cycles.findAll({
      includeRemainders: 'true',
      search: r.code,
    });
    expect(office.data).toMatchObject([
      { id: r.id, parent: { id: w.p.cycle.id, code: w.p.cycle.code } },
    ]);
    const found = (await cycles.findAll({ search: r.code })).data as {
      id: string;
      remainder: { id: string; state: string } | null;
    }[];
    expect(found.map((c) => c.id)).toEqual([w.p.cycle.id]);
    expect(found[0].remainder).toMatchObject({ id: r.id, state: 'OPEN' });
    const one = (await cycles.findById(w.p.cycle.id)).data as unknown as {
      remainder: { id: string };
    };
    expect(one.remainder.id).toBe(r.id);
    const rows = (await analytics.getCycleProfitability()).data as {
      cycleId: string;
      kind: string;
      parent: { id: string } | null;
      profit: number;
      roiPct: number | null;
      roiBasis: string;
    }[];
    expect(rows.find((x) => x.cycleId === r.id)).toMatchObject({
      kind: 'REMAINDER',
      parent: { id: w.p.cycle.id },
    });
    // ROI: a remainder's is over its capital (14,520.00), the parent's over
    // the cost of goods sold (§8, 2026-12-01).
    const own = rows.find((x) => x.cycleId === r.id)!;
    expect(own.roiBasis).toBe('capital');
    expect(own.roiPct).toBe(Number(((own.profit / 14520) * 100).toFixed(1)));
    expect(rows.find((x) => x.cycleId === w.p.cycle.id)!.roiBasis).toBe('cogs');
  });

  // ─── B. The parent paid ──────────────────────────────────────────────

  it('S7/S11 — Mark paid leaves each capital share in R: contributions arrive, cash out only the handed 7,430.00', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const cashBefore = (await cashPosition(prisma)).cashOnHand;
    await settle(w.p.cycle.id);
    const cashAfter = (await cashPosition(prisma)).cashOnHand;
    expect(cashBefore.sub(cashAfter).toFixed(2)).toBe('7430.00');

    const after = (await remainders.forParent(w.p.cycle.id)).data!;
    expect(after.funded).toBe(true);
    expect(
      after.participants.map((p) => [
        p.leftInEgp,
        p.putInEgp,
        p.owedEgp,
        p.toComeEgp,
      ]),
    ).toEqual([
      ['8066.67', '8066.67', '0.00', '0.00'],
      ['6453.33', '6453.33', '0.00', '0.00'],
    ]);
    for (const p of r.participants) {
      expect(await putIn(p.participantId)).toBe(p.shareEgp);
    }
    // P closed, R still selling.
    expect(
      (
        await prisma.importCycle.findUniqueOrThrow({
          where: { id: w.p.cycle.id },
        })
      ).status,
    ).toBe('CLOSED');
    expect(after.status).toBe('SELLING');
    // The paid breakdown says it.
    const s = await prisma.settlement.findFirstOrThrow({
      where: { cycleId: w.p.cycle.id, status: 'PAID' },
    });
    const b = (await settlements.findOne(s.id)).data as unknown as {
      breakdown: {
        participants: { leftInRemainderStatus: string; handedEgp: string }[];
      };
    };
    expect(
      b.breakdown.participants.map((x) => [
        x.leftInRemainderStatus,
        x.handedEgp,
      ]),
    ).toEqual([
      ['left', '4127.77'],
      ['left', '3302.23'],
    ]);
  });

  it('S8 — a payout left in his account as well: the account takes the handed part only, never the remainder share twice', async () => {
    const w = await world();
    await keep(w);
    await settle(w.p.cycle.id, { leaveInPartnerUserIds: [actor] });
    const left = await prisma.partnerAccountMovement.findMany({
      where: {
        partnerUserId: actor,
        kind: 'PAYOUT_LEFT_IN',
        reversedAt: null,
        cycleId: w.p.cycle.id,
      },
    });
    expect(left.map((m) => D(m.amountEgp).toFixed(2))).toEqual(['4127.77']);
    expect(
      await prisma.partnerAccountMovement.count({
        where: {
          partnerUserId: actor,
          kind: 'CONTRIBUTION',
          cycle: { parentCycleId: w.p.cycle.id },
        },
      }),
    ).toBe(0);
  });

  it('S9 — a second Mark paid is refused and writes no second contribution', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const id = await settle(w.p.cycle.id);
    expect(await refusal(settlements.markPaid(id, actor))).toBe(
      'ONLY_APPROVED_PAYABLE',
    );
    expect(await putIn(r.participants[0].participantId)).toBe('8066.67');
  });

  it('S10 — a payout smaller than his share: what it can is left in, the rest is owed, paid in later from his account, never above it', async () => {
    const w = await world({ samples: false });
    // A late 15,000.00 of customs on P before the split: P makes a loss, so
    // each payout is below the capital share of a remainder that carries
    // most of that cost. Carried 1,320.00 + 10,588.24 = 11,908.24; capital
    // 25,108.24: A 13,949.02, B 11,159.22. P's profit −461.76: A −256.53, B
    // −205.23; payouts 9,743.47 and 7,794.77 — all of each left in.
    await prisma.financialTransaction.create({
      data: {
        type: 'EXPENSE',
        category: 'customs',
        direction: 'OUTFLOW',
        amount: 15000,
        currency: 'EGP',
        cycleId: w.p.cycle.id,
        occurredOn: new Date(`${daysAgo(5)}T00:00:00Z`),
        reason: 'customs',
        createdBy: actor,
      },
    });
    // All 20 helmets on the shelf (no samples in this world): 13,200.00 again.
    const r = (await keep(w, { helmets: 20 })).data!;
    expect(r.capitalEgp).toBe('25108.24');
    const cash0 = (await cashPosition(prisma)).cashOnHand;
    await settle(w.p.cycle.id);
    // Nothing handed over: every pound of both payouts stayed in R.
    expect((await cashPosition(prisma)).cashOnHand.toFixed(2)).toBe(
      cash0.toFixed(2),
    );
    const seats = (await remainderOf(w)).participants;
    expect(
      seats.map((p) => [p.shareEgp, p.leftInEgp, p.putInEgp, p.owedEgp]),
    ).toEqual([
      ['13949.02', '9743.47', '9743.47', '4205.55'],
      ['11159.22', '7794.77', '7794.77', '3364.45'],
    ]);
    // Never a CARRIED owed row for it: what is owed is owed into R.
    expect(
      await prisma.profitDraw.count({
        where: {
          kind: 'CARRIED',
          carriedFromSettlementId: { not: null },
          partnerUserId: { in: [actor, w.b.id] },
          createdAt: { gte: r.createdAt },
        },
      }),
    ).toBe(0);

    // Paid in later from his account (decision 4): above what he owes is
    // refused; the owed part arrives against his share, which stays.
    await prisma.partnerAccountMovement.create({
      data: {
        partnerUserId: w.b.id,
        kind: 'PAYOUT_LEFT_IN',
        amount: 20000,
        amountEgp: 20000,
        occurredOn: new Date(`${businessToday()}T00:00:00Z`),
        note: 'test: untied money to pay in from',
        createdBy: actor,
      },
    });
    expect(
      await refusal(
        accounts.contribute(
          r.id,
          { lines: [{ partnerUserId: w.b.id, amountEgp: 3364.46 }] },
          actor,
        ),
      ),
    ).toBe('REMAINDER_PAID_IN_MORE_THAN_OWED');
    await accounts.contribute(
      r.id,
      { lines: [{ partnerUserId: w.b.id, amountEgp: 3364.45 }] },
      actor,
    );
    const paidUp = (await remainderOf(w)).participants;
    expect([paidUp[1].shareEgp, paidUp[1].putInEgp, paidUp[1].owedEgp]).toEqual(
      ['11159.22', '11159.22', '0.00'],
    );

    // A never pays in: R's settlement takes his 4,205.55 off his payout.
    // (No samples out in this world, so R can be calculated.)
    const draft = (await settlements.calculate(r.id, actor)).data!;
    const owedLines = await prisma.settlementLine.findMany({
      where: { settlementId: draft.id, component: 'REMAINDER_OWED' },
      include: { participant: true },
    });
    expect(
      owedLines.map((l) => [
        l.participant.partnerUserId,
        D(l.amount).toFixed(2),
      ]),
    ).toEqual([[actor, '-4205.55']]);
  });

  it('S20 — R is not settled before P is paid (REMAINDER_PARENT_NOT_PAID); nor paid in from an account', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    expect(await refusal(settlements.calculate(r.id, actor))).toBe(
      'REMAINDER_PARENT_NOT_PAID',
    );
    expect(
      await refusal(
        accounts.contribute(
          r.id,
          { lines: [{ partnerUserId: actor, amountEgp: 100 }] },
          actor,
        ),
      ),
    ).toBe('REMAINDER_PARENT_NOT_PAID');
  });

  it('S17 — Take money on R: no capital back before P is paid (nothing has arrived), then only what arrived', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    // A pad sold on R and paid: some of R's cost is recovered.
    const sold = (await sales.create(
      {
        customerId: w.customer.id,
        channel: 'B2B',
        currency: 'EGP',
        confirm: true,
        items: [{ productId: w.pad.id, quantity: 10, unitPrice: 300 }],
      },
      actor,
    )) as { data: { id: string } };
    await payments.create(
      {
        customerId: w.customer.id,
        amount: 3000,
        currency: 'EGP',
        orderId: sold.data.id,
      },
      actor,
    );
    const before = (await draws.capitalForCycle(r.id)).data as unknown as {
      people: { availableEgp: string; contributionEgp: string }[];
    };
    expect(
      before.people.map((p) => [p.contributionEgp, p.availableEgp]),
    ).toEqual([
      ['0.00', '0.00'],
      ['0.00', '0.00'],
    ]);
  });

  it('S15e — "They’re buying" dated before R was kept open, on samples R holds → REMAINDER_DATE_BEFORE', async () => {
    const w = await world();
    // The samples were left 2 days ago; R is kept open today.
    await prisma.saleOrder.update({
      where: { id: w.samplesOrder! },
      data: { samplesLeftAt: new Date(`${daysAgo(2)}T08:00:00Z`) },
    });
    await keep(w);
    expect(
      await refusal(
        sales.convertSamples(
          w.samplesOrder!,
          {
            orderedOn: daysAgo(1),
            items: [{ productId: w.helmet.id, quantity: 4, unitPrice: 150 }],
          },
          actor,
        ),
      ),
    ).toBe('REMAINDER_DATE_BEFORE');
  });

  // ─── C. Life on the remainder ────────────────────────────────────────

  it('S12/S37 — an expense on R lands only on R; the closed P refuses one; R refuses one dated before it existed', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    await settle(w.p.cycle.id);
    const pBefore = (await preview(w.p.cycle.id)).grossProfitEgp;
    await ledger.create(
      {
        kind: 'EXPENSE',
        category: 'fuel',
        amount: 300,
        currency: 'EGP',
        occurredOn: businessToday(),
        cycleId: r.id,
      },
      actor,
    );
    const rp = await preview(r.id);
    expect(rp.costs).toEqual(
      expect.arrayContaining([
        { kind: 'charge', category: 'fuel', amountEgp: '300.00' },
      ]),
    );
    expect((await preview(w.p.cycle.id)).grossProfitEgp).toEqual(pBefore);
    expect(
      await refusal(
        ledger.create(
          {
            kind: 'EXPENSE',
            category: 'fuel',
            amount: 300,
            currency: 'EGP',
            occurredOn: businessToday(),
            cycleId: w.p.cycle.id,
          },
          actor,
        ),
      ),
    ).toBe('LEDGER_CYCLE_NOT_OPEN');
    expect(
      await refusal(
        ledger.create(
          {
            kind: 'EXPENSE',
            category: 'fuel',
            amount: 300,
            currency: 'EGP',
            occurredOn: daysAgo(3),
            cycleId: r.id,
          },
          actor,
        ),
      ),
    ).toBe('REMAINDER_DATE_BEFORE');
  });

  it('S14/S15 — a sale and a samples purchase after the split are R’s, not P’s', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    await settle(w.p.cycle.id);
    const pBefore = await preview(w.p.cycle.id);
    await sales.create(
      {
        customerId: w.customer.id,
        channel: 'B2B',
        currency: 'EGP',
        confirm: true,
        items: [{ productId: w.pad.id, quantity: 2, unitPrice: 300 }],
      },
      actor,
    );
    await sales.convertSamples(
      w.samplesOrder!,
      { items: [{ productId: w.helmet.id, quantity: 4, unitPrice: 200 }] },
      actor,
    );
    const rp = await preview(r.id);
    expect(D(rp.revenueEgp).toFixed(2)).toBe('1400.00');
    expect(D(rp.cogsEgp).toFixed(2)).toBe('660.00');
    const pAfter = await preview(w.p.cycle.id);
    expect([pAfter.revenueEgp, pAfter.cogsEgp]).toEqual([
      pBefore.revenueEgp,
      pBefore.cogsEgp,
    ]);
  });

  it('S18/S21 — R settles like any cycle: split by its contributions, owed nothing, P shows "Remainder settled"', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    await settle(w.p.cycle.id);
    // Everything R holds sold and paid: 100 pads at 150, 16 helmets at 150, the 4 at the shop bought at 150.
    const sold = (await sales.create(
      {
        customerId: w.customer.id,
        channel: 'B2B',
        currency: 'EGP',
        confirm: true,
        items: [
          { productId: w.pad.id, quantity: 100, unitPrice: 150 },
          { productId: w.helmet.id, quantity: 16, unitPrice: 150 },
        ],
      },
      actor,
    )) as { data: { id: string } };
    const bought = (await sales.convertSamples(
      w.samplesOrder!,
      { items: [{ productId: w.helmet.id, quantity: 4, unitPrice: 150 }] },
      actor,
    )) as { data: { id: string } };
    await payments.create(
      {
        customerId: w.customer.id,
        amount: 17400,
        currency: 'EGP',
        orderId: sold.data.id,
      },
      actor,
    );
    await payments.create(
      {
        customerId: w.customer.id,
        amount: 600,
        currency: 'EGP',
        orderId: bought.data.id,
      },
      actor,
    );
    // Revenue 18,000.00; COGS 13,200.00; carried 1,320.00: profit 3,480.00.
    expect(D((await preview(r.id)).grossProfitEgp).toFixed(2)).toBe('3480.00');
    const id = await settle(r.id);
    const lines = await prisma.settlementLine.findMany({
      where: { settlementId: id },
      include: { participant: true },
    });
    const of = (user: string, c: string) =>
      lines
        .filter(
          (l) => l.participant.partnerUserId === user && l.component === c,
        )
        .map((l) => D(l.amount).toFixed(2));
    // 3,480 × 8,066.67 ÷ 14,520 = 1,933.33; B the residual 1,546.67.
    expect(of(actor, 'PROFIT_SHARE')).toEqual(['1933.33']);
    expect(of(w.b.id, 'PROFIT_SHARE')).toEqual(['1546.67']);
    expect(of(actor, 'REMAINDER_OWED')).toEqual([]);
    expect((await remainders.forParent(w.p.cycle.id)).data!.state).toBe(
      'SETTLED',
    );
    // Business-wide: P 3,950 + R 3,480 = 7,430 = 2,630 + 4,800 (the rest sold with no split).
    expect(D('3950').add('3480').toFixed(2)).toBe(
      D('2630').add('4800').toFixed(2),
    );
  });

  // ─── E. Undo ─────────────────────────────────────────────────────────

  it('S22/S33 — Undo keep open before anything happened: goods and samples back on P, figures as before, R gone; a second keep open is a new R', async () => {
    const w = await world();
    const before = await businessWide();
    const pBefore = (await preview(w.p.cycle.id)).grossProfitEgp;
    const r = (await keep(w)).data!;
    expect(await businessWide()).toEqual({
      ...before,
      activeCycles: before.activeCycles + 1,
    });
    await remainders.undo(w.p.cycle.id, 'chose wrong', actor);
    expect(await businessWide()).toEqual(before);
    expect((await preview(w.p.cycle.id)).grossProfitEgp).toEqual(pBefore);
    expect((await remainders.forParent(w.p.cycle.id)).data).toBeNull();
    const gone = await prisma.importCycle.findUniqueOrThrow({
      where: { id: r.id },
    });
    expect(gone.status).toBe('CANCELLED');
    const draws2 = await prisma.saleItemAllocation.findMany({
      where: { saleItem: { saleOrderId: w.samplesOrder! } },
      include: { inventoryBatch: true },
    });
    expect(draws2.every((a) => a.inventoryBatch.cycleId === w.p.cycle.id)).toBe(
      true,
    );
    // Second time: nothing to undo; keeping open again makes a new one.
    expect(await refusal(remainders.undo(w.p.cycle.id, 'again', actor))).toBe(
      'NOT_FOUND',
    );
    const again = (await keep(w)).data!;
    expect(again.id).not.toBe(r.id);
    expect(again.code).toBe(r.code);
  });

  it('S23/S25 — Undo after P is approved or paid → REMAINDER_PARENT_LOCKED', async () => {
    const w = await world();
    await keep(w);
    const draft = (await settlements.calculate(w.p.cycle.id, actor)).data!;
    await settlements.approve(draft.id, actor);
    expect(await refusal(remainders.undo(w.p.cycle.id, 'x', actor))).toBe(
      'REMAINDER_PARENT_LOCKED',
    );
    await settlements.markPaid(draft.id, actor);
    expect(await refusal(remainders.undo(w.p.cycle.id, 'x', actor))).toBe(
      'REMAINDER_PARENT_LOCKED',
    );
  });

  it('S13/S24 — Undo after activity on R → REMAINDER_HAS_ACTIVITY (an expense, even reversed; a sale)', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const e = (await ledger.create(
      {
        kind: 'EXPENSE',
        category: 'fuel',
        amount: 300,
        currency: 'EGP',
        occurredOn: businessToday(),
        cycleId: r.id,
      },
      actor,
    )) as { data: { id: string } };
    expect(await refusal(remainders.undo(w.p.cycle.id, 'x', actor))).toBe(
      'REMAINDER_HAS_ACTIVITY',
    );
    await ledger.reverse(e.data.id, 'typo', actor);
    expect(await refusal(remainders.undo(w.p.cycle.id, 'x', actor))).toBe(
      'REMAINDER_HAS_ACTIVITY',
    );

    const w2 = await world();
    await keep(w2);
    await sales.create(
      {
        customerId: w2.customer.id,
        channel: 'B2B',
        currency: 'EGP',
        confirm: true,
        items: [{ productId: w2.pad.id, quantity: 1, unitPrice: 300 }],
      },
      actor,
    );
    expect(await refusal(remainders.undo(w2.p.cycle.id, 'x', actor))).toBe(
      'REMAINDER_HAS_ACTIVITY',
    );
  });

  // ─── F. Refusals ─────────────────────────────────────────────────────

  it('S26 — creation refusals, nothing written', async () => {
    const w = await world();
    const count = () =>
      prisma.importCycle.count({ where: { parentCycleId: w.p.cycle.id } });
    expect(await refusal(keep(w, { pads: 0, helmets: 0, samples: 0 }))).toBe(
      'REMAINDER_NOTHING_LEFT',
    );
    expect(await refusal(keep(w, { pads: 101 }))).toBe(
      'TRANSFER_MORE_THAN_ON_SHELF',
    );
    expect(await refusal(keep(w, { pads: -1 }))).toBe(
      'TRANSFER_QTY_NOT_POSITIVE',
    );
    expect(await refusal(keep(w, { movedOn: '2999-01-01' }))).toBe(
      'DATE_IN_FUTURE',
    );
    expect(
      await refusal(
        remainders.create(
          w.p.cycle.id,
          { reason: ' ', lines: [{ productId: w.pad.id, qty: 1 }] },
          actor,
        ),
      ),
    ).toBe('TRANSFER_REASON_REQUIRED');
    expect(
      await refusal(
        remainders.create(
          randomUUID(),
          { reason: 'x', lines: [{ productId: w.pad.id, qty: 1 }] },
          actor,
        ),
      ),
    ).toBe('NOT_FOUND');
    expect(await count()).toBe(0);

    const r = (await keep(w, { pads: 50 })).data!;
    expect(await refusal(keep(w, { pads: 10, helmets: 0, samples: 0 }))).toBe(
      'REMAINDER_ALREADY_OPEN',
    );
    // Of a remainder (OPEN-6), into it by Move leftovers, out of it.
    expect(
      await refusal(
        remainders.create(
          r.id,
          { reason: 'x', lines: [{ productId: w.pad.id, qty: 1 }] },
          actor,
        ),
      ),
    ).toBe('REMAINDER_OF_REMAINDER');
    expect(
      await refusal(
        transfers.create(
          w.p.cycle.id,
          {
            toCycleId: r.id,
            reason: 'x',
            lines: [{ productId: w.pad.id, qty: 1 }],
          },
          actor,
        ),
      ),
    ).toBe('TRANSFER_TARGET_REMAINDER');
    const other = await world();
    expect(
      await refusal(
        transfers.create(
          r.id,
          {
            toCycleId: other.p.cycle.id,
            reason: 'x',
            lines: [{ productId: w.pad.id, qty: 1 }],
          },
          actor,
        ),
      ),
    ).toBe('REMAINDER_NO_MOVE_OUT');
    expect(await count()).toBe(1);
    // Its preview is refused like its move (was a 201).
    expect(
      await refusal(
        transfers.preview(r.id, { lines: [{ productId: w.pad.id, qty: 1 }] }),
      ),
    ).toBe('REMAINDER_NO_MOVE_OUT');
  });

  it('Mark damaged dated before R was kept open → REMAINDER_DATE_BEFORE (was accepted)', async () => {
    const w = await world();
    await keep(w);
    const r = await remainderOf(w);
    const batch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { cycleId: r.id, productId: w.pad.id },
    });
    // The moved batch keeps its check-in, so its receipt is long before R.
    await prisma.inventoryBatch.update({
      where: { id: batch.id },
      data: { createdAt: new Date(`${daysAgo(10)}T08:00:00Z`) },
    });
    const damages = new StockDamagesService(
      prisma as unknown as PrismaService,
      { log: jest.fn() } as unknown as AuditService,
      { create: jest.fn() } as unknown as NotificationsService,
    );
    expect(
      await refusal(
        damages.mark(batch.id, { qty: 1, damagedOn: daysAgo(1) }, actor),
      ),
    ).toBe('REMAINDER_DATE_BEFORE');
    expect(
      await prisma.stockDamage.count({ where: { batchId: batch.id } }),
    ).toBe(0);
  });

  it('S26 — P approved → REMAINDER_PARENT_LOCKED; P not selling → REMAINDER_PARENT_NOT_SELLING; a draft goes stale', async () => {
    const w = await world({ samples: false });
    const draft = (await settlements.calculate(w.p.cycle.id, actor)).data!;
    await keep(w, { pads: 10, helmets: 0 });
    expect(await refusal(settlements.approve(draft.id, actor))).toBe(
      'SETTLEMENT_STALE_COSTS',
    );

    const w2 = await world({ samples: false });
    const d2 = (await settlements.calculate(w2.p.cycle.id, actor)).data!;
    await settlements.approve(d2.id, actor);
    expect(await refusal(keep(w2, { pads: 10, helmets: 0 }))).toBe(
      'REMAINDER_PARENT_LOCKED',
    );

    const w3 = await world({ samples: false });
    await prisma.importCycle.update({
      where: { id: w3.p.cycle.id },
      data: { status: 'ARRIVED_EGYPT' },
    });
    expect(await refusal(keep(w3, { pads: 10, helmets: 0 }))).toBe(
      'REMAINDER_PARENT_NOT_SELLING',
    );
  });

  // ─── G. Reversing P's paid settlement ────────────────────────────────

  it('S28 — reversed with nothing on R: its capital goes back to "to come", P selling again, paying again writes the same', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const cash0 = (await cashPosition(prisma)).cashOnHand;
    const id = await settle(w.p.cycle.id);
    await settlements.reverse(id, 'recount', actor);
    const back = (await remainders.forParent(w.p.cycle.id)).data!;
    expect(back.funded).toBe(false);
    expect(
      back.participants.map((p) => [p.putInEgp, p.toComeEgp, p.leftInEgp]),
    ).toEqual([
      ['0.00', '8066.67', null],
      ['0.00', '6453.33', null],
    ]);
    expect((await cashPosition(prisma)).cashOnHand.toFixed(2)).toBe(
      cash0.toFixed(2),
    );
    expect(back.undo).toEqual({ allowed: true });
    await settle(w.p.cycle.id);
    for (const p of r.participants)
      expect(await putIn(p.participantId)).toBe(p.shareEgp);
  });

  it('S29 — reversed with activity on R → REMAINDER_HAS_ACTIVITY, nothing changes', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const id = await settle(w.p.cycle.id);
    await ledger.create(
      {
        kind: 'EXPENSE',
        category: 'fuel',
        amount: 300,
        currency: 'EGP',
        occurredOn: businessToday(),
        cycleId: r.id,
      },
      actor,
    );
    expect(await refusal(settlements.reverse(id, 'recount', actor))).toBe(
      'REMAINDER_HAS_ACTIVITY',
    );
    expect(
      (await prisma.settlement.findUniqueOrThrow({ where: { id } })).status,
    ).toBe('PAID');
    expect((await remainderOf(w)).funded).toBe(true);
    // The hint says the real reason: nothing undoes it (reversing the parent
    // is refused too), not "reverse the settlement first".
    expect((await remainderOf(w)).undo).toMatchObject({
      allowed: false,
      code: 'REMAINDER_HAS_ACTIVITY',
    });
  });

  // ─── I. Over time ────────────────────────────────────────────────────

  it('S35 — a cost on P after the split is not carried: the 1,320.00 is frozen, P bears the new one', async () => {
    const w = await world();
    await keep(w);
    await prisma.financialTransaction.create({
      data: {
        type: 'EXPENSE',
        category: 'customs',
        direction: 'OUTFLOW',
        amount: 1000,
        currency: 'EGP',
        cycleId: w.p.cycle.id,
        occurredOn: new Date(`${businessToday()}T00:00:00Z`),
        reason: 'late customs',
        createdBy: actor,
      },
    });
    expect(D((await preview(w.p.cycle.id)).grossProfitEgp).toFixed(2)).toBe(
      '2950.00',
    );
    expect((await remainderOf(w)).carriedEgp).toBe('1320.00');
  });

  // ─── Review of PR #26 ────────────────────────────────────────────────

  /** P with a late cost of `extra` charged before the split; no samples. */
  async function lossWorld(extra: number) {
    const w = await world({ samples: false });
    await prisma.financialTransaction.create({
      data: {
        type: 'EXPENSE',
        category: 'customs',
        direction: 'OUTFLOW',
        amount: extra,
        currency: 'EGP',
        cycleId: w.p.cycle.id,
        occurredOn: new Date(`${daysAgo(5)}T00:00:00Z`),
        reason: 'customs',
        createdBy: actor,
      },
    });
    const r = (await keep(w, { helmets: 20 })).data!;
    return { w, r };
  }

  /** Untied money in B's account to pay in from. */
  const fundAccount = (userId: string) =>
    prisma.partnerAccountMovement.create({
      data: {
        partnerUserId: userId,
        kind: 'PAYOUT_LEFT_IN',
        amount: 20000,
        amountEgp: 20000,
        occurredOn: new Date(`${businessToday()}T00:00:00Z`),
        note: 'test: untied money to pay in from',
        createdBy: actor,
      },
    });

  it('S10 (review 1) — a pay-in after R is calculated makes the draft stale: approve refused SETTLEMENT_STALE_FUNDING, never deducted twice', async () => {
    const { w, r } = await lossWorld(15000);
    await settle(w.p.cycle.id);
    await fundAccount(w.b.id);
    const draft = (await settlements.calculate(r.id, actor)).data!;
    // B owed 3,364.45 when it was calculated; he pays it in now.
    await accounts.contribute(
      r.id,
      { lines: [{ partnerUserId: w.b.id, amountEgp: 3364.45 }] },
      actor,
    );
    expect(await refusal(settlements.approve(draft.id, actor))).toBe(
      'SETTLEMENT_STALE_FUNDING',
    );
    // Calculated again, B's owed line is gone and A's stays.
    const fresh = (await settlements.calculate(r.id, actor)).data!;
    const owed = await prisma.settlementLine.findMany({
      where: { settlementId: fresh.id, component: 'REMAINDER_OWED' },
      include: { participant: true },
    });
    expect(
      owed.map((l) => [l.participant.partnerUserId, D(l.amount).toFixed(2)]),
    ).toEqual([[actor, '-4205.55']]);
  });

  it('S10 (review 1) — taken back after R is calculated: approve refused; and a change behind an approval is refused at Mark paid', async () => {
    const { w, r } = await lossWorld(15000);
    await settle(w.p.cycle.id);
    await fundAccount(w.b.id);
    const paidIn = await accounts.contribute(
      r.id,
      { lines: [{ partnerUserId: w.b.id, amountEgp: 3364.45 }] },
      actor,
    );
    const draft = (await settlements.calculate(r.id, actor)).data!;
    await accounts.reverse(
      w.b.id,
      paidIn.data.lines[0].movementId,
      'paid by mistake',
      actor,
    );
    expect(await refusal(settlements.approve(draft.id, actor))).toBe(
      'SETTLEMENT_STALE_FUNDING',
    );

    // Approved on current figures, then capital arrives some other way:
    // Mark paid reads the drift too, rather than paying on stale owed lines.
    const again = (await settlements.calculate(r.id, actor)).data!;
    await settlements.approve(again.id, actor);
    const seat = (await remainderOf(w)).participants[0];
    await prisma.financialTransaction.create({
      data: {
        type: 'CAPITAL_CONTRIBUTION',
        category: 'contribution',
        direction: 'INFLOW',
        amount: 100,
        currency: 'EGP',
        cycleId: r.id,
        relatedType: 'CYCLE_PARTICIPANT',
        relatedId: seat.participantId,
        reason: 'test: capital arriving behind an approval',
        createdBy: actor,
      },
    });
    expect(
      await refusal(
        settlements.markPaid(again.id, actor, { acceptRemainingStock: true }),
      ),
    ).toBe('SETTLEMENT_STALE_FUNDING');
  });

  it('review 2 — no investor exit while the cycle has a remainder open, nor on the remainder (EXIT_REMAINDER_OPEN)', async () => {
    const w = await world({ investor: true });
    const r = (await keep(w)).data!;
    const onParent = w.p.participants.find(
      (x) => x.participantType === 'TEMP_INVESTOR',
    )!;
    expect(
      await refusal(draws.exit(w.p.cycle.id, onParent.id, {}, actor)),
    ).toBe('EXIT_REMAINDER_OPEN');
    const onR = await prisma.cycleParticipant.findFirstOrThrow({
      where: { cycleId: r.id, participantType: 'TEMP_INVESTOR' },
    });
    expect(await refusal(draws.exit(r.id, onR.id, {}, actor))).toBe(
      'EXIT_REMAINDER_OPEN',
    );
    // Undone, the parent's exit is open again.
    await remainders.undo(w.p.cycle.id, 'undo', actor);
    await draws.exit(w.p.cycle.id, onParent.id, {}, actor);
  });

  it('S36 — a cost with no cycle dated while R sells moves neither R nor its parent; the partners pay it from the parent’s payout before R is funded', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const profits = async () =>
      Promise.all(
        [w.p.cycle.id, r.id].map(async (id) =>
          (await settlements.project(id))!.pnl.grossProfit.toFixed(2),
        ),
      );
    const before = await profits();
    const rent = (await ledger.create(
      {
        kind: 'EXPENSE',
        category: 'rent',
        amount: 3000,
        currency: 'EGP',
        occurredOn: businessToday(),
      },
      actor,
    )) as { data: { id: string } };
    expect(await profits()).toEqual(before);
    expect(
      await prisma.runningCostAllocation.count({
        where: { costEntryId: rent.data.id },
      }),
    ).toBe(0);
    const shares = await prisma.runningCostShare.findMany({
      where: { costEntryId: rent.data.id },
    });
    expect(shares.reduce((s, x) => s.add(x.amount), D(0)).toFixed(2)).toBe(
      '3000.00',
    );
    expect(
      shares.some((s) =>
        w.p.participants.some((p) => p.investorUserId === s.partnerUserId),
      ),
    ).toBe(false);
  });

  it('review 4 — R approved or paid only while its parent stays paid (rechecked under its lock at Approve and Mark paid)', async () => {
    const w = await world({ samples: false });
    const r = (await keep(w, { helmets: 20 })).data!;
    await settle(w.p.cycle.id);
    const draft = (await settlements.calculate(r.id, actor)).data!;
    const funded = (
      await prisma.importCycle.findUniqueOrThrow({ where: { id: r.id } })
    ).fundedBySettlementId;
    await prisma.importCycle.update({
      where: { id: r.id },
      data: { fundedBySettlementId: null },
    });
    expect(await refusal(settlements.approve(draft.id, actor))).toBe(
      'REMAINDER_PARENT_NOT_PAID',
    );
    await prisma.importCycle.update({
      where: { id: r.id },
      data: { fundedBySettlementId: funded },
    });
    await settlements.approve(draft.id, actor);
    await prisma.importCycle.update({
      where: { id: r.id },
      data: { fundedBySettlementId: null },
    });
    expect(
      await refusal(
        settlements.markPaid(draft.id, actor, { acceptRemainingStock: true }),
      ),
    ).toBe('REMAINDER_PARENT_NOT_PAID');
    await prisma.importCycle.update({
      where: { id: r.id },
      data: { fundedBySettlementId: funded },
    });
  });

  it('review 5 — a parent payout of nothing or less leaves 0.00 recorded and the whole share owed (never null)', async () => {
    // 78,130.00 of customs: 80,000.00 of costs, most carried into R; P loses
    // more than its capital, both payouts fall below zero.
    const { w } = await lossWorld(78130);
    await settle(w.p.cycle.id);
    const seats = (await remainderOf(w)).participants;
    for (const s of seats) {
      expect(s.leftInEgp).toBe('0.00');
      expect(s.putInEgp).toBe('0.00');
      expect(s.owedEgp).toBe(s.shareEgp);
    }
  });

  it('review 6 — a partner’s totals count what arrived on R, not its shares: no double count before P is paid', async () => {
    const w = await world();
    await keep(w);
    const mine = async () =>
      (
        (await users.participation()).data as {
          id: string;
          contributedEgp: number;
          atRiskEgp: number;
          putInEgp: number;
        }[]
      ).find((u) => u.id === w.b.id)!;
    // Before P is paid: his 8,000.00 on P, nothing yet on R.
    expect(await mine()).toMatchObject({
      contributedEgp: 8000,
      atRiskEgp: 8000,
      putInEgp: 8000,
    });
    await settle(w.p.cycle.id);
    // Paid: P handed his capital back; his 6,453.33 is now in R.
    expect(await mine()).toMatchObject({
      contributedEgp: 14453.33,
      atRiskEgp: 6453.33,
    });
  });

  it('review UI (a) — P closed while R sells: only R remains under Selling and counts as active', async () => {
    const w = await world();
    const r = (await keep(w)).data!;
    const active = async () =>
      (await analytics.getDashboardKPIs()).data.activeCycles;
    const before = await active();
    await settle(w.p.cycle.id);
    expect(
      (
        await prisma.importCycle.findUniqueOrThrow({
          where: { id: w.p.cycle.id },
        })
      ).status,
    ).toBe('CLOSED');
    expect(await active()).toBe(before - 1);
    const selling = await cycles.findAll({
      includeRemainders: 'true',
      status: 'SELLING',
      search: w.p.cycle.code,
      page: 1,
      pageSize: 20,
    });
    expect((selling.data as { id: string }[]).map((c) => c.id)).toEqual([r.id]);
    expect(
      (selling.meta as { statusCounts: Record<string, number> }).statusCounts
        .SELLING,
    ).toBeGreaterThan(0);
  });
});
