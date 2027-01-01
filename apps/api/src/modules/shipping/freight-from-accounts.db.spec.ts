import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient, Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { CostingService } from '../costing/costing.service';
import { CyclesService } from '../cycles/cycles.service';
import { LedgerService } from '../ledger/ledger.service';
import { PartnerAccountsService } from '../partner-accounts/partner-accounts.service';
import { DeliveriesService } from './deliveries.service';
import { HandoversService } from './handovers.service';
import { ShippingService } from './shipping.service';
import { cashPosition } from '../../common/cash-position';
import { quietRunningCosts } from '../../common/running-costs-quiet-spec';

/**
 * A handover's freight paid from partners' accounts, in equal shares
 * (BUSINESS_LOGIC §2, §8 — owner 2027-01-01: "is there a way to take the 1000
 * from our account equally so maybe 2 or three accounts").
 *
 * The case is his: CYC-2026-0002, four equal partners, 8,000 AED of freight
 * with 3,000 still to pay, 1,000 AED paid at 14.5, three of them with money in
 * their accounts and the fourth with none. Everything goes through the
 * services, on a real Postgres, because the point is that five tables move
 * together and come back together.
 *
 *   INTEGRATION_DATABASE_URL=… npx jest freight-from-accounts.db --runInBand
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

suite("freight paid from partners' accounts (Postgres)", () => {
  jest.setTimeout(60_000);

  let prisma: PrismaClient;
  let shipping: ShippingService;
  let deliveries: DeliveriesService;
  let handovers: HandoversService;
  let cycles: CyclesService;
  let accounts: PartnerAccountsService;
  let ledger: LedgerService;

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    const audit = { log: jest.fn() } as unknown as AuditService;
    const notifications = {
      createForMultipleUsers: jest.fn(),
      create: jest.fn(),
    } as unknown as NotificationsService;
    const costing = new CostingService(db);
    cycles = new CyclesService(db, audit, notifications, costing);
    deliveries = new DeliveriesService(
      db,
      audit,
      notifications,
      costing,
      cycles,
    );
    shipping = new ShippingService(db, audit, costing, deliveries);
    handovers = new HandoversService(db, audit, costing, cycles, deliveries);
    accounts = new PartnerAccountsService(db, audit, costing);
    ledger = new LedgerService(db, audit);
  });
  afterAll(async () => {
    await quietRunningCosts(prisma);
    await prisma.$disconnect();
  });
  beforeEach(() => quietRunningCosts(prisma));

  async function partner(name: string) {
    const tag = randomUUID().slice(0, 8);
    return prisma.user.create({
      data: {
        email: `freightacct-${name.toLowerCase()}-${tag}@example.test`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
        partner: { create: { displayName: `${name} ${tag}` } },
      },
    });
  }

  /** Money tied to no cycle: the business owes him back a cost he paid for another cycle. */
  const credit = (userId: string, amount: number, elsewhere: string) =>
    ledger.create(
      {
        kind: 'EXPENSE',
        category: 'fuel',
        amount,
        currency: 'EGP',
        cycleId: elsewhere,
        paidByUserId: userId,
      },
      userId,
    );

  /**
   * CYC-2026-0002 as it stood: four partners at 25% each, 400 pieces in Ajman,
   * handed over for 8,000 AED of which 5,000 is paid by the business, and
   * `money` in each account — the fourth has none.
   */
  async function world(money: number[] = [43_000, 33_000, 33_000, 0]) {
    const tag = randomUUID().slice(0, 8);
    const people = [
      await partner('Abdallah'),
      await partner('Shady'),
      await partner('Fares'),
      await partner('Youssef'),
    ];
    const cycle = await prisma.importCycle.create({
      data: {
        code: `FA-${tag}`,
        originType: 'CHINA',
        currency: 'EGP',
        status: 'PREPARING',
      },
    });
    const other = await prisma.importCycle.create({
      data: {
        code: `FAO-${tag}`,
        originType: 'CHINA',
        currency: 'EGP',
        status: 'PREPARING',
      },
    });
    const joined = Date.now() - 60_000;
    for (const [i, p] of people.entries()) {
      await prisma.cycleParticipant.create({
        data: {
          cycleId: cycle.id,
          participantType: 'CORE_PARTNER',
          partnerUserId: p.id,
          contributionAmount: 20_000,
          customProfitPct: 25,
          createdAt: new Date(joined + i * 1000),
        },
      });
      if (money[i]) await credit(p.id, money[i], other.id);
    }
    const supplier = await prisma.supplier.create({
      data: { name: `Freight ${tag}`, country: 'CN' },
    });
    const product = await prisma.product.create({
      data: { sku: `FA-${tag}`, name: `Freight part ${tag}` },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        cycleId: cycle.id,
        supplierId: supplier.id,
        reference: `PO-${tag}`,
        currency: 'EGP',
        fxRateToEgp: 1,
        orderedOn: new Date('2026-09-20T00:00:00Z'),
        status: 'CONFIRMED',
        items: {
          create: {
            productId: product.id,
            orderedQty: 400,
            unitPrice: 100,
            lineTotal: 40_000,
          },
        },
      },
      include: { items: true },
    });
    const by = people[0].id;
    const { data: leg1 } = await shipping.createLeg(
      cycle.id,
      { sequence: 1, departedOn: '2026-10-01', costBasis: 'FLAT', amount: 0 },
      by,
    );
    await deliveries.recordDelivery(
      leg1.id,
      {
        arrivedOn: '2026-11-01',
        lines: [{ purchaseOrderItemId: po.items[0].id, qty: 400 }],
      },
      by,
    );
    const { data: leg2 } = await shipping.createLeg(
      cycle.id,
      { sequence: 2, usesHandovers: true },
      by,
    );
    const handover = await handovers
      .create(
        leg2.id,
        {
          handedOverOn: '2026-11-03',
          freightAmount: 8000,
          freightCurrency: 'AED',
          freightRateToEgp: 14.8,
          paidAmount: 5000,
          pieces: 200,
        },
        by,
      )
      .then((r) => r.data);
    return { cycle, other, people, ids: people.map((p) => p.id), leg2, handover, by }; // prettier-ignore
  }
  type World = Awaited<ReturnType<typeof world>>;

  const pay = (
    w: World,
    over: Partial<Parameters<HandoversService['addPayment']>[1]> = {},
  ) =>
    handovers
      .addPayment(
        w.handover.id,
        { paidOn: '2026-11-20', amount: 1000, rateToEgp: 14.5, ...over },
        w.by,
      )
      .then((r) => r.data);

  /** Another lot the next day, `paidAmount` AED of it paid now from the first two accounts. */
  const secondLot = (w: World, paidAmount: number) => ({
    handedOverOn: '2026-11-04',
    freightAmount: 4000,
    freightCurrency: 'AED',
    freightRateToEgp: 14.5,
    paidAmount,
    pieces: 100,
    fromAccountsOf: w.ids.slice(0, 2),
  });

  async function refusal(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      const body = e.getResponse() as {
        code: string;
        params?: Record<string, unknown>;
      };
      return body.code === 'NOT_FOUND'
        ? `NOT_FOUND:${String(body.params?.entity)}`
        : body.code;
    }
    throw new Error('expected a refusal, got success');
  }

  /** Everything that may move: each account, each contribution, the payments, shared cash, the leg's cost. */
  async function figures(w: World) {
    const { data } = await accounts.list();
    const lines = await prisma.cycleParticipant.findMany({
      where: { cycleId: w.cycle.id },
      orderBy: { createdAt: 'asc' },
    });
    const funding = await accounts.cycleFunding(w.cycle.id);
    return {
      accounts: w.ids.map(
        (id) => data.find((a) => a.partnerUserId === id)?.balanceEgp ?? 'none',
      ),
      contributions: lines.map((l) => D(l.contributionAmount).toFixed(2)),
      profitPct: funding.data.participants.map((p) => p.profitPct),
      payments: (
        await prisma.handoverFreightPayment.findMany({
          where: { departureId: w.handover.id },
          orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }],
        })
      ).map((p) => p.amountEgp.toFixed(2)),
      cash: (await cashPosition(prisma)).cashOnHand.toFixed(2),
      legCost: (
        await prisma.shippingLeg.findUniqueOrThrow({
          where: { id: w.leg2.id },
        })
      ).amountEgp!.toFixed(2),
    };
  }
  const less = (a: string, b: string) => D(a).sub(b).toFixed(2);

  // ─── It works ───────────────────────────────────────────────────────

  it('His case: 1,000 AED at 14.5 from three accounts — 4,833.33, 4,833.33 and 4,833.34; shared cash does not move and the shares stay 25%', async () => {
    const w = await world();
    const before = await figures(w);
    const p = await pay(w, { fromAccountsOf: w.ids.slice(0, 3) });
    const after = await figures(w);
    expect(after.accounts.map((a, i) => less(before.accounts[i], a))).toEqual([
      '4833.33',
      '4833.33',
      '4833.34',
      '0.00',
    ]);
    expect(after.contributions).toEqual([
      '24833.33',
      '24833.33',
      '24833.34',
      '20000.00',
    ]);
    expect(after.cash).toBe(before.cash);
    expect(after.profitPct).toEqual(before.profitPct);
    expect(after.payments).toEqual(['74000.00', '14500.00']);
    // Nobody is owed it: it is the business's payment, with their money in it.
    expect(p.paidByUserId).toBeNull();
    expect(
      await prisma.lenderFinancing.count({ where: { freightPaymentId: p.id } }),
    ).toBe(0);
    // The card says whose accounts.
    const view = (await cycles.getShipment(w.cycle.id)).data.legs.find(
      (l) => l.legId === w.leg2.id,
    )!.handovers as unknown as {
      handovers: {
        payments: { id: string; paidBy: unknown; fromAccounts: unknown[] }[];
      }[];
    };
    const [first, second] = view.handovers[0].payments;
    expect(first.fromAccounts).toEqual([]);
    expect(second.paidBy).toBeNull();
    expect(second.fromAccounts).toMatchObject([
      { partnerUserId: w.ids[0], amountEgp: '4833.33' },
      { partnerUserId: w.ids[1], amountEgp: '4833.33' },
      { partnerUserId: w.ids[2], amountEgp: '4833.34' },
    ]);
  });

  it('Two accounts pay 7,250 each and the third is not touched; one alone pays it all; the order they were ticked in changes nothing', async () => {
    const w = await world();
    const start = await figures(w);
    await pay(w, { fromAccountsOf: [w.ids[2], w.ids[0]] });
    const two = await figures(w);
    expect(two.accounts.map((a, i) => less(start.accounts[i], a))).toEqual([
      '7250.00',
      '0.00',
      '7250.00',
      '0.00',
    ]);
    await pay(w, { amount: 100.01, rateToEgp: 14.53, fromAccountsOf: [w.ids[1]] }); // prettier-ignore
    const one = await figures(w);
    // 100.01 × 14.53 = 1,453.1453.
    expect(less(two.accounts[1], one.accounts[1])).toBe('1453.15');
    expect(one.cash).toBe(start.cash);
  });

  it('It is the same as putting the money in on the Funding card and then paying as the business', async () => {
    const a = await world();
    const b = await world();
    const [beforeA, beforeB] = [await figures(a), await figures(b)];
    await pay(a, { fromAccountsOf: a.ids.slice(0, 3) });
    const cashA = less((await figures(a)).cash, beforeA.cash);
    const cashStart = (await cashPosition(prisma)).cashOnHand.toFixed(2);
    await accounts.contribute(
      b.cycle.id,
      {
        lines: [4833.33, 4833.33, 4833.34].map((amountEgp, i) => ({
          partnerUserId: b.ids[i],
          amountEgp,
        })),
      },
      b.by,
    );
    await pay(b);
    const [afterA, afterB] = [await figures(a), await figures(b)];
    expect(less(afterB.cash, cashStart)).toBe(cashA);
    const own = (x: typeof afterA) => ({ ...x, cash: null });
    expect(own(beforeA)).toEqual(own(beforeB));
    expect(own(afterA)).toEqual(own(afterB));
  });

  it('The money in and the money out are both dated the day it was paid: shared cash never dips in between', async () => {
    const w = await world();
    const until = async (day: string) =>
      (
        await cashPosition(prisma, {
          day: { lte: new Date(`${day}T00:00:00Z`) },
          cycleId: w.cycle.id,
        })
      ).cashOnHand.toFixed(2);
    const before = await until('2026-11-20');
    await pay(w, { fromAccountsOf: w.ids.slice(0, 3) });
    expect(await until('2026-11-20')).toBe(before);
    const [p] = (
      await prisma.handoverFreightPayment.findMany({
        where: { departureId: w.handover.id, amount: 1000 },
      })
    ).slice(-1);
    await handovers.removePayment(p.id, w.by);
    expect(await until('2026-11-20')).toBe(before);
  });

  it('Handing a second lot over: what is paid now can come from the accounts too, and undoing that handover puts it back', async () => {
    const w = await world();
    const before = await figures(w);
    const second = await handovers
      .create(w.leg2.id, secondLot(w, 1000), w.by)
      .then((r) => r.data);
    const after = await figures(w);
    expect(after.accounts.map((a, i) => less(before.accounts[i], a))).toEqual([
      '7250.00',
      '7250.00',
      '0.00',
      '0.00',
    ]);
    expect(after.cash).toBe(before.cash);
    await handovers.remove(second.id, w.by);
    expect(await figures(w)).toEqual(before);
  });

  // ─── It cannot be abused ────────────────────────────────────────────

  it('Refused with nothing written: nobody, twice, somebody and the accounts, not on the cycle, not a partner, too little, too much, nothing, tomorrow', async () => {
    const w = await world([43_000, 33_000, 4_833.32, 0]);
    const outsider = await partner('Outsider');
    await credit(outsider.id, 50_000, w.other.id);
    const investor = await prisma.user.create({
      data: {
        email: `freightacct-inv-${randomUUID()}@example.test`,
        passwordHash: 'x',
        role: 'TEMP_INVESTOR',
      },
    });
    await prisma.cycleParticipant.create({
      data: {
        cycleId: w.cycle.id,
        participantType: 'TEMP_INVESTOR',
        investorUserId: investor.id,
        contributionAmount: 0,
      },
    });
    const rows = async () => [
      await prisma.partnerAccountMovement.count(),
      await prisma.financialTransaction.count(),
      await prisma.handoverFreightPayment.count(),
    ];
    const before = [await figures(w), await rows()];
    const [a, s, f, y] = w.ids;
    const tries: [
      Partial<Parameters<HandoversService['addPayment']>[1]>,
      string,
    ][] = [
      [{ fromAccountsOf: [] }, 'FREIGHT_ACCOUNTS_NONE'],
      [{ fromAccountsOf: 'all' as never }, 'FREIGHT_ACCOUNTS_NONE'],
      [{ fromAccountsOf: [a, s, a] }, 'FREIGHT_ACCOUNT_TWICE'],
      [{ fromAccountsOf: [a], paidByUserId: s }, 'FREIGHT_PAYER_OR_ACCOUNTS'],
      [{ fromAccountsOf: [a, outsider.id] }, 'PARTNER_NOT_ON_CYCLE'],
      [{ fromAccountsOf: [a, investor.id] }, 'PARTNER_NOT_ON_CYCLE'],
      [{ fromAccountsOf: [randomUUID()] }, 'PARTNER_NOT_ON_CYCLE'],
      [{ fromAccountsOf: ['me'] }, 'NOT_FOUND:partner'],
      [{ fromAccountsOf: [null as never] }, 'NOT_FOUND:partner'],
      // One piastre and a half short of his third: nobody pays.
      [{ fromAccountsOf: [a, s, f] }, 'ACCOUNT_BALANCE_TOO_LOW'],
      [{ fromAccountsOf: [a, y] }, 'ACCOUNT_BALANCE_TOO_LOW'],
      [
        { fromAccountsOf: [a, s], amount: 3000.01 },
        'FREIGHT_PAYMENT_EXCEEDS_UNPAID',
      ],
      [{ fromAccountsOf: [a, s], amount: 0 }, 'AMOUNT_NOT_POSITIVE'],
      [{ fromAccountsOf: [a, s], amount: -5 }, 'AMOUNT_NOT_POSITIVE'],
      [{ fromAccountsOf: [a, s], paidOn: '2099-01-01' }, 'DATE_IN_FUTURE'],
      [
        { fromAccountsOf: [a, s], paidOn: '2026-11-02' },
        'FREIGHT_PAYMENT_BEFORE_HANDOVER',
      ],
    ];
    const got = [];
    for (const [over] of tries) got.push(await refusal(pay(w, over)));
    expect(got).toEqual(tries.map(([, code]) => code));
    expect([await figures(w), await rows()]).toEqual(before);
  });

  it('Money he paid towards another cycle is that cycle’s: it cannot pay this freight', async () => {
    const w = await world([43_000, 0, 0, 0]);
    await prisma.cycleParticipant.create({
      data: {
        cycleId: w.other.id,
        participantType: 'CORE_PARTNER',
        partnerUserId: w.ids[1],
        contributionAmount: 0,
      },
    });
    await accounts.recordAdvance(
      w.ids[1],
      { cycleId: w.other.id, amount: 30_000 },
      w.by,
    );
    expect(await refusal(pay(w, { fromAccountsOf: w.ids.slice(0, 2) }))).toBe(
      'ACCOUNT_MONEY_FOR_OTHER_CYCLE',
    );
  });

  it('The account covers it to the piastre: exactly enough passes and leaves zero', async () => {
    const w = await world([7_250, 7_250, 0, 0]);
    await pay(w, { fromAccountsOf: w.ids.slice(0, 2) });
    expect((await figures(w)).accounts).toEqual([
      '0.00',
      '0.00',
      '0.00',
      '0.00',
    ]);
  });

  it('Two payments sent at once against money for one: one goes through, the other is refused, no account goes below zero', async () => {
    const w = await world([8_000, 8_000, 0, 0]);
    const both = await Promise.allSettled([
      pay(w, { fromAccountsOf: w.ids.slice(0, 2) }),
      pay(w, { fromAccountsOf: w.ids.slice(0, 2) }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await figures(w)).accounts.slice(0, 2)).toEqual([
      '750.00',
      '750.00',
    ]);
  });

  it('Handing over with nothing paid now, and accounts named: refused, nothing handed over', async () => {
    const w = await world();
    const before = await figures(w);
    expect(
      await refusal(handovers.create(w.leg2.id, secondLot(w, 0), w.by)),
    ).toBe('HANDOVER_PAID_BY_NOTHING_PAID');
    expect(
      await prisma.shipmentDeparture.count({
        where: { legId: w.leg2.id, handover: true },
      }),
    ).toBe(1);
    expect(await figures(w)).toEqual(before);
  });

  it('Once the settlement is approved the accounts cannot pay, and what they paid cannot be undone', async () => {
    const w = await world();
    const p = await pay(w, { fromAccountsOf: w.ids.slice(0, 3) });
    await prisma.settlement.create({
      data: { cycleId: w.cycle.id, status: 'APPROVED' },
    });
    const before = await figures(w);
    expect(await refusal(pay(w, { fromAccountsOf: [w.ids[0]] }))).toBe(
      'FUNDING_LOCKED_AFTER_SETTLEMENT',
    );
    expect(await refusal(handovers.removePayment(p.id, w.by))).toBe(
      'FUNDING_LOCKED_AFTER_SETTLEMENT',
    );
    expect(await figures(w)).toEqual(before);
  });

  // ─── The second time ────────────────────────────────────────────────

  it('Undo puts every account, contribution and figure back as they were; undoing it again finds nothing', async () => {
    const w = await world();
    const before = await figures(w);
    const p = await pay(w, { fromAccountsOf: w.ids.slice(0, 3) });
    await handovers.removePayment(p.id, w.by);
    expect(await figures(w)).toEqual(before);
    expect(await refusal(handovers.removePayment(p.id, w.by))).toBe(
      'NOT_FOUND:freightPayment',
    );
    expect(await figures(w)).toEqual(before);
    // The history is kept, marked reversed, and lets go of the payment.
    const rows = await prisma.partnerAccountMovement.findMany({
      where: { cycleId: w.cycle.id, kind: 'CONTRIBUTION' },
    });
    expect(rows).toHaveLength(3);
    expect(
      rows.every(
        (m) => m.reversedAt && m.reversalReason && !m.freightPaymentId,
      ),
    ).toBe(true);
  });

  it('One partner’s part cannot be taken back on its own on the Partners page, and the database will not delete a payment whose money still stands', async () => {
    const w = await world();
    const p = await pay(w, { fromAccountsOf: w.ids.slice(0, 2) });
    const before = await figures(w);
    const { data } = await accounts.list();
    const m = data
      .find((a) => a.partnerUserId === w.ids[0])!
      .movements.find((x) => x.kind === 'CONTRIBUTION')!;
    expect(m.freightPaymentId).toBe(p.id);
    expect(
      await refusal(accounts.reverse(w.ids[0], m.id, 'by mistake', w.by)),
    ).toBe('ACCOUNT_FREIGHT_UNDO_PAYMENT');
    await expect(
      prisma.handoverFreightPayment.delete({ where: { id: p.id } }),
    ).rejects.toThrow(
      /partner_account_movements_freight_payment_id_fkey|P2003/,
    );
    expect(await figures(w)).toEqual(before);
  });

  it('Correcting it: a new amount or rate is split again, fewer partners pay more each, and the money moves between accounts and the business', async () => {
    const w = await world();
    const start = await figures(w);
    const p = await pay(w, { fromAccountsOf: w.ids.slice(0, 3) });
    const fix = async (
      over: Parameters<HandoversService['updatePayment']>[1],
    ) => {
      await handovers.updatePayment(p.id, over, w.by);
      const now = await figures(w);
      // His contribution always went up by exactly what left his account.
      expect(now.contributions.map((c) => less(c, '20000'))).toEqual(
        now.accounts.map((a, i) => less(start.accounts[i], a)),
      );
      return {
        took: now.accounts.map((a, i) => less(start.accounts[i], a)),
        cash: less(now.cash, start.cash),
      };
    };
    expect(await fix({ amount: 2000 })).toEqual({
      took: ['9666.66', '9666.66', '9666.68', '0.00'],
      cash: '0.00',
    });
    expect(await fix({ rateToEgp: 15 })).toEqual({
      took: ['10000.00', '10000.00', '10000.00', '0.00'],
      cash: '0.00',
    });
    expect(await fix({ fromAccountsOf: w.ids.slice(1, 3) })).toEqual({
      took: ['0.00', '15000.00', '15000.00', '0.00'],
      cash: '0.00',
    });
    // The business after all: the accounts get it back and shared cash pays.
    expect(await fix({ fromAccountsOf: null })).toEqual({
      took: ['0.00', '0.00', '0.00', '0.00'],
      cash: '-30000.00',
    });
    expect(await fix({ fromAccountsOf: w.ids.slice(0, 2) })).toEqual({
      took: ['15000.00', '15000.00', '0.00', '0.00'],
      cash: '0.00',
    });
    // Or his own pocket: he is owed it, and the accounts are whole again.
    expect((await fix({ paidByUserId: w.ids[1] })).took).toEqual([
      '0.00',
      '0.00',
      '0.00',
      '0.00',
    ]);
    expect(
      await prisma.lenderFinancing.count({
        where: { freightPaymentId: p.id, removedAt: null },
      }),
    ).toBe(1);
  });

  it('Correcting only its note moves no money; a correction nobody can cover leaves it as it was', async () => {
    const w = await world([7_250, 7_250, 0, 0]);
    const p = await pay(w, { fromAccountsOf: w.ids.slice(0, 2) });
    const before = await figures(w);
    const standing = () =>
      prisma.partnerAccountMovement
        .findMany({
          where: { freightPaymentId: p.id, reversedAt: null },
          orderBy: { createdAt: 'asc' },
        })
        .then((r) => r.map((m) => m.id));
    const ids = await standing();
    await handovers.updatePayment(p.id, { note: 'InstaPay' }, w.by);
    expect(await standing()).toEqual(ids);
    expect(
      await refusal(handovers.updatePayment(p.id, { amount: 1000.5 }, w.by)),
    ).toBe('ACCOUNT_BALANCE_TOO_LOW');
    expect(
      await refusal(
        handovers.updatePayment(p.id, { fromAccountsOf: [] }, w.by),
      ),
    ).toBe('FREIGHT_ACCOUNTS_NONE');
    expect(await standing()).toEqual(ids);
    expect(await figures(w)).toEqual(before);
    // The same amount on another day: what he used comes back first, so an
    // account at zero covers it again.
    await handovers.updatePayment(p.id, { paidOn: '2026-11-21' }, w.by);
    expect(await figures(w)).toEqual(before);
    const moved = await prisma.partnerAccountMovement.findMany({
      where: { freightPaymentId: p.id, reversedAt: null },
    });
    expect(moved.map((m) => m.occurredOn.toISOString().slice(0, 10))).toEqual([
      '2026-11-21',
      '2026-11-21',
    ]);
  });

  it('Moving the handover’s day moves the payment made with it, from the same accounts', async () => {
    const w = await world();
    const p = await pay(w, {
      paidOn: '2026-11-03',
      fromAccountsOf: w.ids.slice(0, 3),
    });
    const before = await figures(w);
    await handovers.update(w.handover.id, { handedOverOn: '2026-11-04' }, w.by);
    expect(await figures(w)).toEqual(before);
    const rows = await prisma.partnerAccountMovement.findMany({
      where: { freightPaymentId: p.id, reversedAt: null },
    });
    expect(rows.map((m) => m.occurredOn.toISOString().slice(0, 10))).toEqual([
      '2026-11-04',
      '2026-11-04',
      '2026-11-04',
    ]);
  });

  it('A contribution lowered by hand since: the undo is refused and nothing moves, not even the partners already put back', async () => {
    const w = await world();
    const p = await pay(w, { fromAccountsOf: w.ids.slice(0, 2) });
    await prisma.cycleParticipant.updateMany({
      where: { cycleId: w.cycle.id, partnerUserId: w.ids[1] },
      data: { contributionAmount: 1000 },
    });
    const before = await figures(w);
    expect(await refusal(handovers.removePayment(p.id, w.by))).toBe(
      'CONTRIBUTION_ALREADY_LOWERED',
    );
    expect(await figures(w)).toEqual(before);
  });
});
