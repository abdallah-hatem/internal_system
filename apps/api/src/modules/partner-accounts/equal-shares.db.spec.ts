import { randomUUID } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { CostingService } from '../costing/costing.service';
import { PartnerAccountsService } from './partner-accounts.service';

/**
 * The partners equal across cycles (BUSINESS_LOGIC §8, owner 2026-12-28),
 * against a real Postgres with the owner's own figures. Everyone else who is
 * an active partner in the database is put aside for the run and back after.
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('equal across cycles (Postgres)', () => {
  let prisma: PrismaClient;
  let accounts: PartnerAccountsService;
  let aside: string[] = [];
  const tag = randomUUID().slice(0, 6);
  const ids: Record<string, string> = {};
  const cycles: Record<string, string> = {};

  const partner = async (name: string) => {
    const u = await prisma.user.create({
      data: {
        email: `eq-${name}-${tag}@example.test`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
        partner: { create: { displayName: name } },
      },
    });
    ids[name] = u.id;
  };

  /** A cycle of 40 pieces ordered for `cost`, and what each put in. */
  const cycle = async (
    name: string,
    cost: number,
    put: Record<string, number>,
    pct: number | null = 25,
    more: { status?: string; restOf?: string } = {},
  ) => {
    const supplier = await prisma.supplier.create({
      data: { name: `Eq ${name} ${tag}`, country: 'AE' },
    });
    const product = await prisma.product.create({
      data: { sku: `EQ-${name}-${tag}`, name: `Eq part ${name} ${tag}` },
    });
    const c = await prisma.importCycle.create({
      data: {
        code: `EQ-${name}-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: (more.status ?? 'PREPARING') as never,
        kind: (more.restOf ? 'REMAINDER' : 'MAIN') as never,
        parentCycleId: more.restOf ? cycles[more.restOf] : null,
        startedOn: new Date(`2026-10-0${Object.keys(cycles).length + 1}`),
        participants: {
          create: Object.entries(put).map(([who, amount]) => ({
            participantType: 'CORE_PARTNER' as const,
            partnerUserId: ids[who],
            contributionAmount: amount,
            customProfitPct: pct,
          })),
        },
        purchaseOrders: {
          create: {
            supplierId: supplier.id,
            reference: `EQ-PO-${name}-${tag}`,
            currency: 'EGP',
            fxRateToEgp: 1,
            orderedOn: new Date('2026-10-01'),
            status: 'CONFIRMED',
            items: {
              create: {
                productId: product.id,
                orderedQty: 1,
                unitPrice: cost,
                lineTotal: cost,
              },
            },
          },
        },
      },
    });
    cycles[name] = c.id;
    return c.id;
  };

  const read = async () => {
    const { data } = await accounts.equalAcross();
    const of = (name: string) =>
      data.partners.find((p) => p.partnerUserId === ids[name])!;
    return { data, of };
  };

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    accounts = new PartnerAccountsService(
      db,
      { log: jest.fn() } as unknown as AuditService,
      new CostingService(db),
    );
    aside = (
      await prisma.user.findMany({
        where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
        select: { id: true },
      })
    ).map((u) => u.id);
    await prisma.user.updateMany({
      where: { id: { in: aside } },
      data: { status: 'INACTIVE' },
    });
    for (const n of ['abdallah', 'shady', 'fares', 'joe']) await partner(n);
    // Before joe: three partners; and its remainder.
    await cycle('one', 1000, { abdallah: 400, shady: 300, fares: 300 }, null);
    const three = { abdallah: 65862.26, shady: 65862.26, fares: 65862.26 };
    await cycle('two', 317486.78, { ...three, joe: 74300 });
    await cycle('three', 43092, {
      abdallah: 14364,
      shady: 14364,
      fares: 14364,
      joe: 0,
    });
  });
  afterAll(async () => {
    await prisma.user.updateMany({
      where: { id: { in: Object.values(ids) } },
      data: { status: 'INACTIVE' },
    });
    await prisma.user.updateMany({
      where: { id: { in: aside } },
      data: { status: 'ACTIVE' },
    });
    await prisma.$disconnect();
  });

  it('adds up the cycles all four share, and says who is behind and by how much', async () => {
    const { data, of } = await read();
    expect(of('abdallah')).toMatchObject({
      totalEgp: '80226.26',
      behindEgp: '0.00',
    });
    expect(of('joe')).toMatchObject({
      totalEgp: '74300.00',
      behindEgp: '5926.26',
      nextEgp: '15844.69',
    });
    expect(data.stillToPayEgp).toBe('45600.00');
    expect(data.leftOut).toContainEqual({
      cycleId: cycles.one,
      code: `EQ-one-${tag}`,
      reason: 'NOT_ALL_PARTNERS',
    });
  });

  it('Even up on a cycle pays exactly what it still needs, and nothing on one fully paid', async () => {
    const { data } = await read();
    const two = data.cycles.find((c) => c.cycleId === cycles.two)!;
    const three = data.cycles.find((c) => c.cycleId === cycles.three)!;
    expect(two.stillToPayEgp).toBe('45600.00');
    expect(
      two.evenUp.reduce((s, l) => s + Number(l.contributionEgp), 0),
    ).toBeCloseTo(317486.78, 2);
    expect(three.stillToPayEgp).toBe('0.00');
    expect(three.evenUp.every((l) => l.addEgp === '0.00')).toBe(true);
  });

  it('short on one cycle carries to the next: whoever paid less is asked for more', async () => {
    // Abdallah pays 5,000 less of cycle two than asked, joe covers it.
    const { data } = await read();
    const two = data.cycles.find((c) => c.cycleId === cycles.two)!;
    const less = { [ids.abdallah]: -5000, [ids.joe]: 5000 };
    for (const l of two.evenUp)
      await prisma.cycleParticipant.update({
        where: { id: l.participantId },
        data: {
          contributionAmount:
            Number(l.contributionEgp) + (less[l.partnerUserId] ?? 0),
        },
      });
    await cycle('four', 20000, { abdallah: 0, shady: 0, fares: 0, joe: 0 });
    const { data: after, of } = await read();
    expect(of('abdallah').nextEgp).toBe('10000.00');
    expect(of('joe').nextEgp).toBe('0.00');
    const all = after.partners.map((p) => Number(p.afterEgp));
    expect(Math.max(...all) - Math.min(...all)).toBeLessThan(0.02);
  });

  it('a cancelled or an unequal cycle, or the rest of one before joe, moves nobody', async () => {
    const before = (await read()).data.partners.map((p) => p.totalEgp);
    const put = { abdallah: 9000, shady: 0, fares: 0, joe: 0 };
    await cycle('off', 9000, put, 25, { status: 'CANCELLED' });
    await cycle('rest', 9000, { abdallah: 9000 }, null, { restOf: 'one' });
    await cycle('own', 9000, put, null);
    const { data } = await read();
    expect(data.partners.map((p) => p.totalEgp)).toEqual(before);
    expect(data.leftOut.filter((l) => l.cycleId === cycles.off)).toHaveLength(
      0,
    );
    expect(data.leftOut.find((l) => l.cycleId === cycles.rest)?.reason).toBe(
      'NOT_ALL_PARTNERS',
    );
    expect(data.leftOut.find((l) => l.cycleId === cycles.own)?.reason).toBe(
      'NOT_EQUAL_SPLIT',
    );
  });

  it('the rest of a cycle all four share counts: what arrived in it, asking nobody for more', async () => {
    const was = (await read()).data;
    const each = { abdallah: 1000, shady: 1000, fares: 1000, joe: 1000 };
    // Shares by contribution, as keeping a cycle open records them.
    const rest = await cycle('rest2', 9000, each, null, { restOf: 'two' });
    const due = (await read()).data;
    // Nothing has arrived until its cycle is paid: not counted twice.
    expect(due.partners.map((p) => p.totalEgp)).toEqual(
      was.partners.map((p) => p.totalEgp),
    );
    expect(due.leftOut.some((l) => l.cycleId === rest)).toBe(false);
    const seats = await prisma.cycleParticipant.findMany({
      where: { cycleId: rest },
    });
    // Everyone's share arrives but joe's.
    for (const s of seats.filter((x) => x.partnerUserId !== ids.joe))
      await prisma.financialTransaction.create({
        data: {
          type: 'CONTRIBUTION',
          category: 'contribution',
          direction: 'INFLOW',
          amount: 1000,
          currency: 'EGP',
          reason: 'left in',
          cycleId: rest,
          relatedType: 'CYCLE_PARTICIPANT',
          relatedId: s.id,
        },
      });
    const now = (await read()).data;
    const moved = (id: string) =>
      Number(now.partners.find((p) => p.partnerUserId === id)!.totalEgp) -
      Number(was.partners.find((p) => p.partnerUserId === id)!.totalEgp);
    expect(moved(ids.abdallah)).toBeCloseTo(1000, 2);
    expect(moved(ids.joe)).toBeCloseTo(0, 2);
    expect(now.stillToPayEgp).toBe(was.stillToPayEgp);
    const c = now.cycles.find((x) => x.cycleId === rest)!;
    expect(c.stillToPayEgp).toBe('0.00');
  });

  it('capital taken back early is no longer in', async () => {
    const was = Number((await read()).of('shady').totalEgp);
    const draw = await prisma.profitDraw.create({
      data: {
        kind: 'CAPITAL',
        cycleId: cycles.two,
        partnerUserId: ids.shady,
        amountEgp: 1000,
        drawnOn: new Date('2026-10-05'),
      },
    });
    expect(Number((await read()).of('shady').totalEgp)).toBeCloseTo(
      was - 1000,
      2,
    );
    await prisma.profitDraw.update({
      where: { id: draw.id },
      data: { reversedAt: new Date() },
    });
    expect(Number((await read()).of('shady').totalEgp)).toBeCloseTo(was, 2);
  });
});
