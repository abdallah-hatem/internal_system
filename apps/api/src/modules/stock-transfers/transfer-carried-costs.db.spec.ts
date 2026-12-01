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
import { PaymentsService } from '../payments/payments.service';
import { ProfitDrawsService } from '../profit-draws/profit-draws.service';
import { SalesService } from '../sales/sales.service';
import { SettlementsService } from '../settlements/settlements.service';
import { DeliveriesService } from '../shipping/deliveries.service';
import { StockTransfersService } from './stock-transfers.service';
import { cashPosition } from '../../common/cash-position';
import { cycleUnitsAtShops } from '../../common/samples-out';
import { cycleWriteOffsEgp } from '../../common/cycle-losses';
import { quietRunningCosts } from '../../common/running-costs-quiet-spec';
import { recordContributionChange } from '../../common/contribution-ledger';
import { businessToday } from '../../common/dates';

/**
 * Moving leftovers carries their share of the giving cycle's costs, and units
 * out at shops move too (BUSINESS_LOGIC §8 — owner 2026-12-01: "option 2
 * where you can do it all in one go … so we know this was a part of cycle 1";
 * "i want to move the samples as well to cycle 3"), against a real Postgres.
 *
 * Every state is built the way the business builds it (CLAUDE.md §4): a
 * cycle, a purchase order, a leg that left with the goods, a delivery and a
 * verified receipt; sales confirmed and paid, samples left at a shop through
 * the service; the move and its undo through `StockTransfersService`. Figures
 * are read through the services the screens read: the settlement preview,
 * the cost to fund, the dashboard, Analytics' cycle profitability.
 *
 * The giving cycle A: 170 units at 100 and a 1,700 leg — landed 110 each,
 * goods cost 18,700.00 — 50 sold at 200 and paid, a salaries bill of 1,870.00
 * charged to it, 4 helmets left at a shop. Moving 10 pads (1,100.00) and the
 * 4 helmets (440.00) is 1,540.00 of 18,700.00: the 1,870.00 carries 154.00.
 *
 * Tests are named after the blind scenarios (carry-costs-scenarios.md),
 * adjusted to the decisions of 2026-12-01.
 *
 * Runs only when INTEGRATION_DATABASE_URL points at a THROWAWAY database with
 * the migrations applied (CLAUDE.md rule 6). It compares business-wide
 * figures before and after, so run it with `--runInBand`.
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

// Each test builds a whole cycle in Postgres; on a busy CI machine that can pass Jest's 5 s default.
jest.setTimeout(60_000);

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const daysAgo = (n: number) =>
  businessToday(new Date(Date.now() - n * 86_400_000));

suite(
  'leftovers carry their share of the costs, samples move too (Postgres)',
  () => {
    let prisma: PrismaClient;
    let transfers: StockTransfersService;
    let settlements: SettlementsService;
    let costing: CostingService;
    let analytics: AnalyticsService;
    let deliveries: DeliveriesService;
    let inventory: InventoryService;
    let sales: SalesService;
    let payments: PaymentsService;
    let draws: ProfitDrawsService;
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
      const cycles = new CyclesService(db, audit, notifications);
      deliveries = new DeliveriesService(
        db,
        audit,
        notifications,
        costing,
        cycles,
      );
      inventory = new InventoryService(
        db,
        audit,
        notifications,
        costing,
        cycles,
      );
      payments = new PaymentsService(db, audit);
      sales = new SalesService(db, audit, payments, notifications);
      settlements = new SettlementsService(db, audit, costing);
      analytics = new AnalyticsService(db);
      draws = new ProfitDrawsService(db, audit, settlements, costing);
      transfers = new StockTransfersService(db, audit);
      actor = (await person('Mover')).id;
    });
    afterAll(() => prisma.$disconnect());
    beforeEach(() => quietRunningCosts(prisma));

    // ─── Fixtures ───────────────────────────────────────────────────────

    async function person(
      name: string,
      role: 'CORE_PARTNER' | 'TEMP_INVESTOR' = 'CORE_PARTNER',
    ) {
      const tag = randomUUID().slice(0, 8);
      return prisma.user.create({
        data: {
          email: `carry-${name.toLowerCase()}-${tag}@example.test`,
          passwordHash: 'x',
          role,
          partner: { create: { displayName: `${name} ${tag}` } },
        },
      });
    }

    async function product(name: string) {
      const tag = randomUUID().slice(0, 8);
      return prisma.product.create({
        data: { sku: `CARRY-${tag}`, name: `${name} ${tag}`, status: 'ACTIVE' },
      });
    }

    /**
     * A cycle that bought `items` and shipped them on one flat leg, all
     * delivered and checked in, then selling. Each participant's capital
     * recorded as the cycle page records it.
     */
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
        data: { name: `Carry ${tag}`, country: 'AE' },
      });
      const cycle = await prisma.importCycle.create({
        data: {
          code: `CARRY-${tag}`,
          originType: 'UAE_DIRECT',
          currency: 'EGP',
          status: 'ARRIVED_EGYPT',
        },
      });
      const participants = [];
      for (const s of seats) {
        const p = await prisma.cycleParticipant.create({
          data: {
            cycleId: cycle.id,
            participantType: s.type,
            partnerUserId: s.type === 'CORE_PARTNER' ? s.userId : null,
            investorUserId: s.type === 'TEMP_INVESTOR' ? s.userId : null,
            contributionAmount: s.put,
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
      for (const i of items) {
        poItems.push(
          await prisma.purchaseOrderItem.create({
            data: {
              purchaseOrderId: po.id,
              productId: i.productId,
              orderedQty: i.qty,
              unitPrice: i.unitPrice,
              lineTotal: i.qty * i.unitPrice,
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
        lines: { id: string; purchaseOrderItemId: string; qty: unknown }[];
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
          displayName: `Carry shop ${randomUUID().slice(0, 6)}`,
          verificationStatus: 'VERIFIED',
        },
      });
    }

    async function salaries(cycleId: string, amount: number) {
      await prisma.financialTransaction.create({
        data: {
          type: 'EXPENSE',
          category: 'salaries',
          direction: 'OUTFLOW',
          amount,
          currency: 'EGP',
          cycleId,
          occurredOn: new Date(`${daysAgo(10)}T00:00:00Z`),
          reason: 'salaries',
          createdBy: actor,
        },
      });
    }

    /**
     * A and B as described above. `samples: false` leaves no helmets at the
     * shop (a cycle with samples out cannot be calculated or approved, §4);
     * `investor` adds a temporary investor to A.
     */
    async function world(
      opts: {
        samples?: boolean;
        investor?: boolean;
        /** B sold 5 crates at 2,000, paid: profit there to take (S18). */
        bSold?: boolean;
        /** A temporary investor on B too (S29). */
        bInvestor?: boolean;
      } = {},
    ) {
      const pad = await product('Pad');
      const helmet = await product('Helmet');
      const sold = await product('Chain');
      const crate = await product('Crate');
      const investor = opts.investor
        ? await person('Investor', 'TEMP_INVESTOR')
        : null;
      const a = await cycleOf(
        [
          { productId: pad.id, qty: 100, unitPrice: 100 },
          { productId: helmet.id, qty: 20, unitPrice: 100 },
          { productId: sold.id, qty: 50, unitPrice: 100 },
        ],
        1700,
        investor
          ? [
              { userId: actor, type: 'CORE_PARTNER', put: 16570 },
              { userId: investor.id, type: 'TEMP_INVESTOR', put: 4000 },
            ]
          : [{ userId: actor, type: 'CORE_PARTNER', put: 20570 }],
      );
      const bInvestorUser = opts.bInvestor
        ? await person('B investor', 'TEMP_INVESTOR')
        : null;
      const b = await cycleOf(
        [{ productId: crate.id, qty: 10, unitPrice: 1000 }],
        100,
        bInvestorUser
          ? [
              { userId: actor, type: 'CORE_PARTNER', put: 6100 },
              { userId: bInvestorUser.id, type: 'TEMP_INVESTOR', put: 4000 },
            ]
          : [{ userId: actor, type: 'CORE_PARTNER', put: 10100 }],
      );
      const customer = await shop();
      // 50 chains sold at 200 and paid: revenue 10,000, cost of goods 5,500.
      const sale = (await sales.create(
        {
          customerId: customer.id,
          channel: 'B2B',
          currency: 'EGP',
          confirm: true,
          items: [{ productId: sold.id, quantity: 50, unitPrice: 200 }],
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
      await salaries(a.cycle.id, 1870);
      if (opts.bSold) {
        // 5 crates at 2,000 on B, paid: 10,000 of revenue, 5,050 of cost.
        const bSale = (await sales.create(
          {
            customerId: customer.id,
            channel: 'B2B',
            currency: 'EGP',
            confirm: true,
            items: [{ productId: crate.id, quantity: 5, unitPrice: 2000 }],
          },
          actor,
        )) as { data: { id: string } };
        await payments.create(
          {
            customerId: customer.id,
            amount: 10000,
            currency: 'EGP',
            orderId: bSale.data.id,
          },
          actor,
        );
      }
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
      return {
        a,
        b,
        pad,
        helmet,
        sold,
        crate,
        customer,
        samplesOrder,
        investor,
        bInvestorUser,
      };
    }

    type World = Awaited<ReturnType<typeof world>>;

    const move = (
      w: World,
      opts: {
        pads?: number;
        helmets?: number;
        carry?: boolean;
        to?: string;
      } = {},
    ) =>
      transfers.create(
        w.a.cycle.id,
        {
          toCycleId: opts.to ?? w.b.cycle.id,
          reason: 'Cycle closing — leftovers to the next one',
          lines:
            (opts.pads ?? 10) > 0
              ? [{ productId: w.pad.id, qty: opts.pads ?? 10 }]
              : [],
          samples:
            (opts.helmets ?? 0) > 0 && w.samplesOrder
              ? [
                  {
                    orderId: w.samplesOrder,
                    productId: w.helmet.id,
                    qty: opts.helmets ?? 0,
                  },
                ]
              : [],
          carryCosts: opts.carry ?? true,
        },
        actor,
      );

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
    const profit = async (cycleId: string) =>
      D((await preview(cycleId)).grossProfitEgp);
    const toFund = async (cycleId: string) =>
      (await costing.fundingFor(cycleId)).toFund;
    const carriedLedger = (transferId: string) =>
      prisma.financialTransaction.findMany({
        where: {
          relatedType: 'STOCK_TRANSFER',
          relatedId: transferId,
          category: 'cycle_carried_cost',
        },
        orderBy: { createdAt: 'asc' },
      });
    const businessWide = async () => {
      const kpis = (await analytics.getDashboardKPIs()).data as Record<
        string,
        unknown
      >;
      const cash = await cashPosition(prisma);
      const cycles = (await analytics.getCycleProfitability()).data as {
        cycleCode: string;
        profit: unknown;
      }[];
      return {
        netProfit: kpis.netProfit,
        totalExpenses: kpis.totalExpenses,
        cashIn: cash.cashIn.toFixed(2),
        cashOut: cash.cashOut.toFixed(2),
        cashOnHand: cash.cashOnHand.toFixed(2),
        sumOfCycleProfits: cycles
          .reduce((s, c) => s.add(D(String(c.profit))), D(0))
          .toFixed(2),
      };
    };
    const cycleProfitOf = async (code: string) =>
      D(
        String(
          (
            (await analytics.getCycleProfitability()).data as {
              cycleCode: string;
              profit: unknown;
            }[]
          ).find((c) => c.cycleCode === code)!.profit,
        ),
      );

    // ─── Carrying costs ─────────────────────────────────────────────────

    it('S1 — with the switch on: A lists "carried to B", B "carried from A"; A +154.00, B −154.00; B funds 1,540 + 154', async () => {
      const w = await world({ samples: false });
      const [aBefore, bBefore, fundBefore] = [
        await profit(w.a.cycle.id),
        await profit(w.b.cycle.id),
        await toFund(w.b.cycle.id),
      ];
      // Goods cost 18,700.00, the denominator: what the move found.
      const made = await move(w, { pads: 14 });
      expect(made.data.totalCostEgp).toBe('1540.00');
      expect(made.data.carry).toMatchObject({
        goodsCostEgp: '18700.00',
        totalEgp: '154.00',
        lines: [
          {
            kind: 'charge',
            category: 'salaries',
            totalEgp: '1870.00',
            carriedEgp: '154.00',
          },
        ],
      });

      const a = await preview(w.a.cycle.id);
      expect(a.costs).toEqual(
        expect.arrayContaining([
          { kind: 'charge', category: 'salaries', amountEgp: '1870.00' },
          {
            kind: 'carriedOut',
            of: 'charge',
            category: 'salaries',
            cycle: { id: w.b.cycle.id, code: w.b.cycle.code },
            amountEgp: '-154.00',
          },
        ]),
      );
      // The lines still add up to the expenses (§8 "a payout explains itself").
      expect(
        a.costs.reduce((s, c) => s.add(c.amountEgp), D(0)).toFixed(2),
      ).toBe(D(a.expensesEgp).toFixed(2));
      expect((await profit(w.a.cycle.id)).sub(aBefore).toFixed(2)).toBe(
        '154.00',
      );

      const b = await preview(w.b.cycle.id);
      expect(b.costs).toEqual([
        {
          kind: 'carriedIn',
          of: 'charge',
          category: 'salaries',
          cycle: { id: w.a.cycle.id, code: w.a.cycle.code },
          amountEgp: '154.00',
        },
      ]);
      expect((await profit(w.b.cycle.id)).sub(bBefore).toFixed(2)).toBe(
        '-154.00',
      );
      expect((await toFund(w.b.cycle.id)).sub(fundBefore).toFixed(2)).toBe(
        '1694.00',
      );

      // Frozen on the transfer; the pair in the ledger, not cash.
      const t = await prisma.stockTransfer.findUniqueOrThrow({
        where: { id: made.data.id },
        include: { carriedCosts: true },
      });
      expect(t).toMatchObject({ carriesCosts: true });
      expect(D(t.carriedTotalEgp).toFixed(2)).toBe('154.00');
      expect(D(t.goodsCostEgp!).toFixed(2)).toBe('18700.00');
      const pair = await carriedLedger(t.id);
      expect(
        pair.map((r) => [r.cycleId, r.direction, D(r.amount).toFixed(2)]),
      ).toEqual([
        [w.a.cycle.id, 'INFLOW', '154.00'],
        [w.b.cycle.id, 'OUTFLOW', '154.00'],
      ]);
    });

    it('S2 — switch off is today’s behaviour exactly: no carried lines, profits and cost to fund as before, only the cycle_transfer pair', async () => {
      const w = await world({ samples: false });
      const [aBefore, bBefore, fundBefore] = [
        await profit(w.a.cycle.id),
        await profit(w.b.cycle.id),
        await toFund(w.b.cycle.id),
      ];
      const made = await move(w, { pads: 14, carry: false });
      expect(made.data.carry).toBeNull();
      expect((await profit(w.a.cycle.id)).toFixed(2)).toBe(aBefore.toFixed(2));
      expect((await profit(w.b.cycle.id)).toFixed(2)).toBe(bBefore.toFixed(2));
      expect((await toFund(w.b.cycle.id)).sub(fundBefore).toFixed(2)).toBe(
        '1540.00',
      );
      expect(
        await prisma.stockTransferCarriedCost.count({
          where: { transferId: made.data.id },
        }),
      ).toBe(0);
      const rows = await prisma.financialTransaction.findMany({
        where: { relatedType: 'STOCK_TRANSFER', relatedId: made.data.id },
      });
      expect(rows.map((r) => r.category).sort()).toEqual([
        'cycle_transfer',
        'cycle_transfer',
      ]);
    });

    it('S7 — a second move later carries its share of the gross lines, nothing twice: 10 + 4 pads carry what 14 do', async () => {
      const w = await world({ samples: false });
      const first = await move(w, { pads: 10 });
      const second = await move(w, { pads: 4 });
      // 1,100 and 440 of 18,700: 110.00 and 44.00 of the 1,870.00 — the
      // denominator keeps the first move's goods, the line is not netted.
      expect(first.data.carry?.totalEgp).toBe('110.00');
      expect(second.data.carry?.totalEgp).toBe('44.00');
      expect(second.data.carry?.lines[0].totalEgp).toBe('1870.00');
      const a = await preview(w.a.cycle.id);
      const carriedOut = a.costs
        .filter((c) => c.kind === 'carriedOut')
        .reduce((s, c) => s.add(c.amountEgp), D(0));
      expect(carriedOut.toFixed(2)).toBe('-154.00');
      // The first move's lines never change.
      expect(
        D(
          (
            await prisma.stockTransfer.findUniqueOrThrow({
              where: { id: first.data.id },
            })
          ).carriedTotalEgp,
        ).toFixed(2),
      ).toBe('110.00');
    });

    it('S11 — a cost recorded on A after the move is not carried: the move’s lines stay, A bears it in full', async () => {
      const w = await world({ samples: false });
      const made = await move(w, { pads: 14 });
      await salaries(w.a.cycle.id, 1000);
      const t = await prisma.stockTransfer.findUniqueOrThrow({
        where: { id: made.data.id },
        include: { carriedCosts: true },
      });
      expect(t.carriedCosts.map((c) => D(c.carriedEgp).toFixed(2))).toEqual([
        '154.00',
      ]);
      const b = await preview(w.b.cycle.id);
      expect(b.costs.map((c) => c.amountEgp)).toEqual(['154.00']);
    });

    it('S12 — a carried cost reversed on A later: allowed; A’s salaries line goes negative and is shown so; B keeps its carry', async () => {
      const w = await world({ samples: false });
      await move(w, { pads: 14 });
      const bill = await prisma.financialTransaction.findFirstOrThrow({
        where: { cycleId: w.a.cycle.id, category: 'salaries' },
      });
      await prisma.financialTransaction.create({
        data: {
          type: 'EXPENSE_REVERSAL',
          category: 'salaries',
          direction: 'INFLOW',
          amount: bill.amount,
          currency: 'EGP',
          cycleId: w.a.cycle.id,
          reversalOfId: bill.id,
          reason: 'Undone: charged to the wrong cycle',
          createdBy: actor,
        },
      });
      const a = await preview(w.a.cycle.id);
      const net = a.costs
        .filter((c) => c.category === 'salaries')
        .reduce((sum, c) => sum.add(c.amountEgp), D(0));
      expect(net.toFixed(2)).toBe('-154.00');
      expect(
        (await preview(w.b.cycle.id)).costs.map((c) => c.amountEgp),
      ).toEqual(['154.00']);
    });

    it('S13 — samples written off on A after the move are not carried: A bears them in full, the move’s lines unchanged', async () => {
      const w = await world();
      const made = await move(w, { pads: 14 });
      await sales.writeOffSamples(
        w.samplesOrder!,
        { reason: 'The shop lost them' },
        actor,
      );
      const a = await preview(w.a.cycle.id);
      expect(a.costs).toEqual(
        expect.arrayContaining([
          {
            kind: 'loss',
            category: 'samples_written_off',
            amountEgp: '440.00',
          },
        ]),
      );
      const t = await prisma.stockTransfer.findUniqueOrThrow({
        where: { id: made.data.id },
        include: { carriedCosts: true },
      });
      expect(t.carriedCosts.map((c) => c.category)).toEqual(['salaries']);
    });

    it('S14 — undo restores both cycles exactly; the ledger is mirrored; the record is kept with its lines', async () => {
      const w = await world({ samples: false });
      const [aBefore, bBefore, fundBefore] = [
        await profit(w.a.cycle.id),
        await profit(w.b.cycle.id),
        await toFund(w.b.cycle.id),
      ];
      const made = await move(w, { pads: 14 });
      await transfers.undo(made.data.id, 'Wrong cycle', actor);
      expect((await profit(w.a.cycle.id)).toFixed(2)).toBe(aBefore.toFixed(2));
      expect((await profit(w.b.cycle.id)).toFixed(2)).toBe(bBefore.toFixed(2));
      expect((await toFund(w.b.cycle.id)).toFixed(2)).toBe(
        fundBefore.toFixed(2),
      );
      expect(
        (await preview(w.a.cycle.id)).costs.some(
          (c) => c.kind === 'carriedOut',
        ),
      ).toBe(false);
      const pair = await carriedLedger(made.data.id);
      expect(pair).toHaveLength(4);
      const net = (cycleId: string) =>
        pair
          .filter((r) => r.cycleId === cycleId)
          .reduce(
            (s, r) =>
              r.direction === 'INFLOW' ? s.add(r.amount) : s.sub(r.amount),
            D(0),
          );
      expect(net(w.a.cycle.id).isZero()).toBe(true);
      expect(net(w.b.cycle.id).isZero()).toBe(true);
      const t = await prisma.stockTransfer.findUniqueOrThrow({
        where: { id: made.data.id },
        include: { carriedCosts: true },
      });
      expect(t.status).toBe('REVERSED');
      expect(t.carriedCosts).toHaveLength(1);
      // The second time: refused, nothing changes.
      expect(await refusal(transfers.undo(made.data.id, 'Again', actor))).toBe(
        'TRANSFER_ALREADY_UNDONE',
      );
      // Moving again after a cost changed carries the new figures.
      await salaries(w.a.cycle.id, 1870);
      const again = await move(w, { pads: 14 });
      expect(again.data.carry?.totalEgp).toBe('308.00');
    });

    it('S21 — a draft on either cycle goes stale (SETTLEMENT_STALE_COSTS) after a carry, and again after its undo', async () => {
      const w = await world({ samples: false });
      const draftA = (await settlements.calculate(w.a.cycle.id, actor)).data!;
      const draftB = (await settlements.calculate(w.b.cycle.id, actor)).data!;
      const made = await move(w, { pads: 14 });
      expect(await refusal(settlements.approve(draftA.id, actor))).toBe(
        'SETTLEMENT_STALE_COSTS',
      );
      expect(await refusal(settlements.approve(draftB.id, actor))).toBe(
        'SETTLEMENT_STALE_COSTS',
      );
      // Calculated again, B's lists the carried line and can be approved.
      const freshB = (await settlements.calculate(w.b.cycle.id, actor)).data!;
      expect(
        (freshB.costBreakdown as { costs: { kind: string }[] }).costs.map(
          (c) => c.kind,
        ),
      ).toEqual(['carriedIn']);
      const freshA = (await settlements.calculate(w.a.cycle.id, actor)).data!;
      // Undone: both drafts stale again.
      await transfers.undo(made.data.id, 'Wrong cycle', actor);
      expect(await refusal(settlements.approve(freshA.id, actor))).toBe(
        'SETTLEMENT_STALE_COSTS',
      );
      expect(await refusal(settlements.approve(freshB.id, actor))).toBe(
        'SETTLEMENT_STALE_COSTS',
      );
    });

    it('S22 — A’s settlement approved: carrying is refused (TRANSFER_CARRY_LOCKED) and nothing written; switched off, the move goes as before', async () => {
      const w = await world({ samples: false });
      const draft = (await settlements.calculate(w.a.cycle.id, actor)).data!;
      await settlements.approve(draft.id, actor);
      const before = await prisma.stockTransfer.count({
        where: { fromCycleId: w.a.cycle.id },
      });
      // The form is told before anyone confirms: the switch is offered off.
      expect(
        (await transfers.movable(w.a.cycle.id)).data.carryRefusal,
      ).toMatchObject({ code: 'TRANSFER_CARRY_LOCKED' });
      expect(await refusal(move(w, { pads: 14 }))).toBe(
        'TRANSFER_CARRY_LOCKED',
      );
      expect(
        await prisma.stockTransfer.count({
          where: { fromCycleId: w.a.cycle.id },
        }),
      ).toBe(before);
      const plain = await move(w, { pads: 14, carry: false });
      expect(plain.data.carry).toBeNull();
    });

    it('S23 — the taking cycle being settled, or the giving cycle itself: the existing refusals, nothing carried', async () => {
      const w = await world({ samples: false });
      expect(await refusal(move(w, { to: w.a.cycle.id }))).toBe(
        'TRANSFER_SAME_CYCLE',
      );
      await prisma.importCycle.update({
        where: { id: w.b.cycle.id },
        data: { status: 'SETTLEMENT' },
      });
      expect(await refusal(move(w))).toBe('TRANSFER_TARGET_CLOSED');
      expect(
        await prisma.stockTransferCarriedCost.count({
          where: { transfer: { fromCycleId: w.a.cycle.id } },
        }),
      ).toBe(0);
    });

    it('S25 — the wrong ids and the limits: 404s and coded refusals, never a 500', async () => {
      const w = await world({ samples: false });
      expect(
        await refusal(
          transfers.create(
            w.a.cycle.id,
            {
              toCycleId: randomUUID(),
              reason: 'x',
              lines: [{ productId: w.pad.id, qty: 1 }],
              carryCosts: true,
            },
            actor,
          ),
        ),
      ).toBe('NOT_FOUND');
      expect(await refusal(move(w, { pads: 10_000 }))).toBe(
        'TRANSFER_MORE_THAN_ON_SHELF',
      );
      expect(
        await refusal(
          transfers.preview(w.a.cycle.id, {
            lines: [],
            samples: [
              { orderId: randomUUID(), productId: w.helmet.id, qty: 1 },
            ],
            carryCosts: true,
          }),
        ),
      ).toBe('TRANSFER_MORE_THAN_AT_SHOP');
    });

    it('S9 — the preview writes nothing, and the move recomputes at confirm (a cost added between is carried)', async () => {
      const w = await world({ samples: false });
      const shown = await transfers.preview(w.a.cycle.id, {
        lines: [{ productId: w.pad.id, qty: 14 }],
        carryCosts: true,
      });
      expect(shown.data.carry?.totalEgp).toBe('154.00');
      expect(
        await prisma.stockTransfer.count({
          where: { fromCycleId: w.a.cycle.id },
        }),
      ).toBe(0);
      await salaries(w.a.cycle.id, 1870);
      const made = await move(w, { pads: 14 });
      expect(made.data.carry?.totalEgp).toBe('308.00');
    });

    it('S26 — business-wide figures do not move: the dashboard, cash, and the sum of every cycle’s profit; A +154, B −154 in Analytics', async () => {
      const w = await world({ samples: false });
      const before = await businessWide();
      const [aP, bP] = [
        await cycleProfitOf(w.a.cycle.code),
        await cycleProfitOf(w.b.cycle.code),
      ];
      const made = await move(w, { pads: 14 });
      // The transfer's own pair is not income either; the carried pair cancels.
      expect(await businessWide()).toEqual(before);
      expect((await cycleProfitOf(w.a.cycle.code)).sub(aP).toFixed(2)).toBe(
        '154.00',
      );
      expect((await cycleProfitOf(w.b.cycle.code)).sub(bP).toFixed(2)).toBe(
        '-154.00',
      );
      await transfers.undo(made.data.id, 'Wrong cycle', actor);
      expect(await businessWide()).toEqual(before);
    });

    it('S27/S28 — an investor who exited keeps his frozen figures; the carry goes to those still on', async () => {
      const w = await world({ samples: false, investor: true });
      const investorRow = w.a.participants[1];
      await draws.exit(w.a.cycle.id, investorRow.id, {}, actor);
      const frozen = await prisma.cycleParticipant.findUniqueOrThrow({
        where: { id: investorRow.id },
      });
      const lineOf = async (participantId: string) =>
        (await preview(w.a.cycle.id)).lines.find(
          (l) => l.participantId === participantId,
        )!;
      const [investorBefore, partnerBefore] = [
        await lineOf(investorRow.id),
        await lineOf(w.a.participants[0].id),
      ];
      const made = await move(w, { pads: 14 });
      expect(await lineOf(investorRow.id)).toEqual(investorBefore);
      expect(
        D((await lineOf(w.a.participants[0].id)).netProfitEgp)
          .sub(partnerBefore.netProfitEgp)
          .toFixed(2),
      ).toBe(made.data.carry?.totalEgp);
      await transfers.undo(made.data.id, 'Wrong cycle', actor);
      expect(
        await prisma.cycleParticipant.findUniqueOrThrow({
          where: { id: investorRow.id },
        }),
      ).toEqual(frozen);
      expect(await lineOf(investorRow.id)).toEqual(investorBefore);
    });

    // ─── Samples moved with the leftovers (owner 2026-12-01) ──────────────

    it('shelf + samples in one go: the shop’s draw is on B’s new batch, A’s gate opens, B shows them at shops, the share counts both', async () => {
      const w = await world();
      // A cannot be settled while the helmets are out (§4).
      expect(await refusal(settlements.calculate(w.a.cycle.id, actor))).toBe(
        'CYCLE_HAS_SAMPLES_OUT',
      );
      const made = await move(w, { pads: 10, helmets: 4 });
      // 1,100 + 440 = 1,540 of 18,700: the samples count in the share.
      expect(made.data.totalCostEgp).toBe('1540.00');
      expect(made.data.carry?.totalEgp).toBe('154.00');
      expect(made.data.samples).toHaveLength(1);

      const draw = await prisma.saleItemAllocation.findFirstOrThrow({
        where: { saleItem: { saleOrderId: w.samplesOrder! } },
        include: { inventoryBatch: true },
      });
      expect(draw.inventoryBatch.cycleId).toBe(w.b.cycle.id);
      expect(D(draw.qty).toFixed(3)).toBe('4.000');
      // The moved batch received them with nothing on its shelf.
      expect(D(draw.inventoryBatch.receivedQty).toFixed(3)).toBe('4.000');
      expect(D(draw.inventoryBatch.remainingQty).toFixed(3)).toBe('0.000');
      expect(D(draw.inventoryBatch.landedUnitCostEgp).toFixed(4)).toBe(
        '110.0000',
      );

      expect(
        (await cycleUnitsAtShops(prisma, w.a.cycle.id)).units.toFixed(3),
      ).toBe('0.000');
      expect(
        (await cycleUnitsAtShops(prisma, w.b.cycle.id)).units.toFixed(3),
      ).toBe('4.000');
      // A can now be calculated; B is the one with samples out.
      await settlements.calculate(w.a.cycle.id, actor);
      expect(await refusal(settlements.calculate(w.b.cycle.id, actor))).toBe(
        'CYCLE_HAS_SAMPLES_OUT',
      );
      // Both cycles' rows name the shop.
      const rowsB = (await transfers.forCycle(w.b.cycle.id)).data.in;
      expect(
        rowsB[0].lines.find((l) => l.productId === w.helmet.id)?.samples?.shop,
      ).toBe(w.customer.displayName);
    });

    it('They’re buying on B: the sale draws its cost from the moved batch — B’s revenue and cost of goods', async () => {
      const w = await world();
      await move(w, { pads: 10, helmets: 4 });
      const bBefore = await preview(w.b.cycle.id);
      await sales.convertSamples(
        w.samplesOrder!,
        { items: [{ productId: w.helmet.id, quantity: 4, unitPrice: 150 }] },
        actor,
      );
      const bAfter = await preview(w.b.cycle.id);
      expect(D(bAfter.revenueEgp).sub(bBefore.revenueEgp).toFixed(2)).toBe(
        '600.00',
      );
      expect(D(bAfter.cogsEgp).sub(bBefore.cogsEgp).toFixed(2)).toBe('440.00');
    });

    it('a return puts the units on B’s shelf', async () => {
      const w = await world();
      const made = await move(w, { pads: 10, helmets: 4 });
      await sales.returnSamples(w.samplesOrder!, actor);
      const dest = await prisma.inventoryBatch.findFirstOrThrow({
        where: {
          cycleId: w.b.cycle.id,
          productId: w.helmet.id,
          transferredFromBatchId: { not: null },
        },
      });
      expect(D(dest.remainingQty).toFixed(3)).toBe('4.000');
      // The move is permanent now: the units have a history on B.
      expect(
        await refusal(transfers.undo(made.data.id, 'Undo after return', actor)),
      ).toBe('TRANSFER_UNDO_SAMPLES_CHANGED');
    });

    it('a write-off is a loss of B, not of A', async () => {
      const w = await world();
      await move(w, { pads: 10, helmets: 4 });
      const [aLoss, bLoss] = [
        (await cycleWriteOffsEgp(prisma, w.a.cycle.id)).samplesWrittenOff,
        (await cycleWriteOffsEgp(prisma, w.b.cycle.id)).samplesWrittenOff,
      ];
      await sales.writeOffSamples(
        w.samplesOrder!,
        { reason: 'Shop lost them' },
        actor,
      );
      expect(
        (await cycleWriteOffsEgp(prisma, w.a.cycle.id)).samplesWrittenOff
          .sub(aLoss)
          .toFixed(2),
      ).toBe('0.00');
      expect(
        (await cycleWriteOffsEgp(prisma, w.b.cycle.id)).samplesWrittenOff
          .sub(bLoss)
          .toFixed(2),
      ).toBe('440.00');
    });

    it('undo re-points the draw back to A’s batch and removes B’s; A’s gate closes again', async () => {
      const w = await world();
      const original = await prisma.saleItemAllocation.findFirstOrThrow({
        where: { saleItem: { saleOrderId: w.samplesOrder! } },
      });
      const made = await move(w, { pads: 10, helmets: 4 });
      await transfers.undo(made.data.id, 'Wrong cycle', actor);
      const draw = await prisma.saleItemAllocation.findUniqueOrThrow({
        where: { id: original.id },
      });
      expect(draw.inventoryBatchId).toBe(original.inventoryBatchId);
      expect(
        await prisma.inventoryBatch.count({
          where: { cycleId: w.b.cycle.id, productId: w.helmet.id },
        }),
      ).toBe(0);
      expect(
        (await cycleUnitsAtShops(prisma, w.a.cycle.id)).units.toFixed(3),
      ).toBe('4.000');
      expect(await refusal(settlements.calculate(w.a.cycle.id, actor))).toBe(
        'CYCLE_HAS_SAMPLES_OUT',
      );
    });

    it('undo refused once the shop bought one (TRANSFER_UNDO_SAMPLES_CHANGED), and nothing changes', async () => {
      const w = await world();
      const made = await move(w, { pads: 10, helmets: 4 });
      await sales.convertSamples(
        w.samplesOrder!,
        {
          items: [{ productId: w.helmet.id, quantity: 1, unitPrice: 150 }],
          keepAsSample: [w.helmet.id],
        },
        actor,
      );
      expect(
        await refusal(transfers.undo(made.data.id, 'Wrong cycle', actor)),
      ).toBe('TRANSFER_UNDO_SAMPLES_CHANGED');
      const t = await prisma.stockTransfer.findUniqueOrThrow({
        where: { id: made.data.id },
      });
      expect(t.status).toBe('ACTIVE');
      // The rows say so before anyone clicks.
      const row = (await transfers.forCycle(w.a.cycle.id)).data.out.find(
        (r) => r.id === made.data.id,
      )!;
      expect(row.undo).toMatchObject({
        allowed: false,
        code: 'TRANSFER_UNDO_SAMPLES_CHANGED',
      });
    });

    it('part of a shop’s samples: the draw is cut, the part moved has a draw of its own on B', async () => {
      const w = await world();
      await move(w, { pads: 0, helmets: 3 });
      const drawsNow = await prisma.saleItemAllocation.findMany({
        where: { saleItem: { saleOrderId: w.samplesOrder! } },
        include: { inventoryBatch: { select: { cycleId: true } } },
      });
      expect(
        drawsNow
          .map((d) => [
            d.inventoryBatch.cycleId === w.b.cycle.id,
            D(d.qty).toFixed(3),
          ])
          .sort(),
      ).toEqual([
        [false, '1.000'],
        [true, '3.000'],
      ]);
      // Still four at the shop on the order, three of them B's.
      expect(
        (await cycleUnitsAtShops(prisma, w.a.cycle.id)).units.toFixed(3),
      ).toBe('1.000');
      expect(
        (await cycleUnitsAtShops(prisma, w.b.cycle.id)).units.toFixed(3),
      ).toBe('3.000');
    });

    it('check-data 20.6–20.8: the carried lines add up to the total, the pair cancels, no moved draw points back at A', async () => {
      const w = await world();
      const made = await move(w, { pads: 10, helmets: 4 });
      const t = await prisma.stockTransfer.findUniqueOrThrow({
        where: { id: made.data.id },
        include: { carriedCosts: true, lines: true },
      });
      expect(
        t.carriedCosts.reduce((s, c) => s.add(c.carriedEgp), D(0)).toFixed(2),
      ).toBe(D(t.carriedTotalEgp).toFixed(2));
      const pair = await carriedLedger(t.id);
      expect(
        pair
          .reduce(
            (s, r) =>
              r.direction === 'INFLOW' ? s.add(r.amount) : s.sub(r.amount),
            D(0),
          )
          .isZero(),
      ).toBe(true);
      for (const l of t.lines.filter((x) => x.sampleAllocationId)) {
        const d = await prisma.saleItemAllocation.findUniqueOrThrow({
          where: { id: l.sampleAllocationId! },
          include: { inventoryBatch: { select: { cycleId: true } } },
        });
        expect(d.inventoryBatch.cycleId).not.toBe(w.a.cycle.id);
      }
    });

    // ─── Review of PR #25 ───────────────────────────────────────────────

    it('chain — undoing A→B is refused while B has since carried its costs on to C (TRANSFER_UNDO_CARRIED_ON); undo B→C first, then it goes', async () => {
      const w = await world({ samples: false });
      const ab = await move(w, { pads: 14 });
      const filler = await product('Filler');
      const c = await cycleOf(
        [{ productId: filler.id, qty: 10, unitPrice: 100 }],
        10,
        [{ userId: actor, type: 'CORE_PARTNER', put: 1010 }],
      );
      const bc = await transfers.create(
        w.b.cycle.id,
        {
          toCycleId: c.cycle.id,
          reason: 'B closing',
          lines: [{ productId: w.crate.id, qty: 5 }],
          carryCosts: true,
        },
        actor,
      );
      // B's carried-in salaries went on with the crates.
      expect(D(bc.data.carry!.totalEgp).gt(0)).toBe(true);
      expect(
        await refusal(transfers.undo(ab.data.id, 'Wrong cycle', actor)),
      ).toBe('TRANSFER_UNDO_CARRIED_ON');
      const row = (await transfers.forCycle(w.a.cycle.id)).data.out[0];
      expect(row.undo).toMatchObject({
        allowed: false,
        code: 'TRANSFER_UNDO_CARRIED_ON',
      });
      await transfers.undo(bc.data.id, 'Undo the onward move first', actor);
      await transfers.undo(ab.data.id, 'Wrong cycle', actor);
      expect(
        (
          await prisma.stockTransfer.findUniqueOrThrow({
            where: { id: ab.data.id },
          })
        ).status,
      ).toBe('REVERSED');
    });

    it('rounding across moves: three moves carry, between them, exactly the line’s share of all three', async () => {
      const w = await world({ samples: false });
      const parts = [];
      for (const pads of [3, 3, 3]) {
        parts.push(D((await move(w, { pads })).data.carry!.totalEgp));
      }
      // 9 pads, 990.00 of 18,700.00: 1,870.00 × 990 / 18,700 = 99.00.
      expect(parts.reduce((s, x) => s.add(x), D(0)).toFixed(2)).toBe('99.00');
    });

    it('S18 — profit already taken on B: the carry is allowed; B’s room shrinks; what he took comes off his payout as before', async () => {
      const w = await world({ samples: false, bSold: true });
      const roomBefore = D(
        (await draws.takeForCycle(w.b.cycle.id)).data.people.find(
          (p) => p.userId === actor,
        )!.profit!.availableEgp,
      );
      expect(roomBefore.gt(0)).toBe(true);
      const taken = roomBefore.div(2).toDecimalPlaces(2);
      await draws.take(
        w.b.cycle.id,
        { userId: actor, amountEgp: Number(taken) },
        actor,
      );
      const roomTaken = D(
        (await draws.takeForCycle(w.b.cycle.id)).data.people.find(
          (p) => p.userId === actor,
        )!.profit!.availableEgp,
      );
      await move(w, { pads: 14 });
      const roomAfter = D(
        (await draws.takeForCycle(w.b.cycle.id)).data.people.find(
          (p) => p.userId === actor,
        )!.profit!.availableEgp,
      );
      expect(roomAfter.lt(roomTaken)).toBe(true);
      expect(roomAfter.isNegative()).toBe(false);
      const draft = (await settlements.calculate(w.b.cycle.id, actor)).data!;
      const drawn = draft.lines
        .filter((l) => l.component === 'PROFIT_DRAWN')
        .reduce((s, l) => s.add(l.amount), D(0));
      expect(drawn.toFixed(2)).toBe(taken.neg().toFixed(2));
    });

    it('S29 — an investor who exited B keeps his frozen figures; the cost carried in falls on those still on B', async () => {
      const w = await world({ samples: false, bSold: true, bInvestor: true });
      const investorRow = (
        await prisma.cycleParticipant.findMany({
          where: { cycleId: w.b.cycle.id },
          orderBy: { createdAt: 'asc' },
        })
      ).find((p) => p.participantType === 'TEMP_INVESTOR')!;
      await draws.exit(w.b.cycle.id, investorRow.id, {}, actor);
      const frozen = await prisma.cycleParticipant.findUniqueOrThrow({
        where: { id: investorRow.id },
      });
      const lineOf = async (participantId: string) =>
        (await preview(w.b.cycle.id)).lines.find(
          (l) => l.participantId === participantId,
        )!;
      const partnerId = w.b.participants[0].id;
      const [investorBefore, partnerBefore] = [
        await lineOf(investorRow.id),
        await lineOf(partnerId),
      ];
      const made = await move(w, { pads: 14 });
      expect(await lineOf(investorRow.id)).toEqual(investorBefore);
      expect(
        D((await lineOf(partnerId)).netProfitEgp)
          .sub(partnerBefore.netProfitEgp)
          .toFixed(2),
      ).toBe(D(made.data.carry!.totalEgp).neg().toFixed(2));
      expect(
        await prisma.cycleParticipant.findUniqueOrThrow({
          where: { id: investorRow.id },
        }),
      ).toEqual(frozen);
    });

    it('scope — an investor on B alone sees what came to B, not A’s goods cost or A’s cost lines; on A too, he sees them', async () => {
      const w = await world({ samples: false });
      await move(w, { pads: 14 });
      const inv = await person('Scoped', 'TEMP_INVESTOR');
      await prisma.cycleParticipant.create({
        data: {
          cycleId: w.b.cycle.id,
          participantType: 'TEMP_INVESTOR',
          investorUserId: inv.id,
          contributionAmount: 100,
        },
      });
      const viewer = { id: inv.id, role: 'TEMP_INVESTOR' };
      const seen = (await transfers.forCycle(w.b.cycle.id, viewer)).data.in[0];
      expect(seen.goodsCostEgp).toBeNull();
      expect(seen.carriedCosts).toEqual([
        {
          kind: 'charge',
          category: 'salaries',
          totalEgp: null,
          carriedEgp: '154.00',
        },
      ]);
      await prisma.cycleParticipant.create({
        data: {
          cycleId: w.a.cycle.id,
          participantType: 'TEMP_INVESTOR',
          investorUserId: inv.id,
          contributionAmount: 100,
        },
      });
      const both = (await transfers.forCycle(w.b.cycle.id, viewer)).data.in[0];
      expect(both.goodsCostEgp).toBe('18700.00');
      expect(both.carriedCosts[0].totalEgp).toBe('1870.00');
    });

    it('a part of a draw moved and undone: the draw is whole again, its cost exactly what it was', async () => {
      const w = await world();
      const before = await prisma.saleItemAllocation.findMany({
        where: { saleItem: { saleOrderId: w.samplesOrder! } },
      });
      const made = await move(w, { pads: 0, helmets: 3 });
      await transfers.undo(made.data.id, 'Wrong cycle', actor);
      const after = await prisma.saleItemAllocation.findMany({
        where: { saleItem: { saleOrderId: w.samplesOrder! } },
      });
      expect(
        after.map((a) => [
          a.id,
          a.inventoryBatchId,
          D(a.qty).toFixed(3),
          D(a.cogsEgp).toFixed(2),
        ]),
      ).toEqual(
        before.map((a) => [
          a.id,
          a.inventoryBatchId,
          D(a.qty).toFixed(3),
          D(a.cogsEgp).toFixed(2),
        ]),
      );
    });
  },
);
