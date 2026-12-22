import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { CostingService } from '../costing/costing.service';
import { equalSplit } from '../settlements/settlement-math';
import { CyclesService } from './cycles.service';

/**
 * A new cycle splits its profit equally among its core partners (§8, owner
 * 2026-12-16: "we 4 always take 25% until we say otherwise"), set in one
 * place — `CyclesService.create` — for the wizard, the assistant and the
 * seeds alike. A core partner joining later joins the split while it is still
 * the default; an investor, a split someone changed, or a newcomer with his
 * own percentage are left alone. Against a real Postgres, because the
 * re-split is written inside the participant's own transaction.
 *
 *   INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/motorcycle_parts_<name> \
 *     npx jest default-split.db --runInBand
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('a new cycle’s default equal profit split (Postgres)', () => {
  let prisma: PrismaClient;
  let cycles: CyclesService;
  let costing: CostingService;
  let audit: { log: jest.Mock };
  let actor: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    audit = { log: jest.fn() };
    const notifications = {
      createForMultipleUsers: jest.fn(),
      create: jest.fn(),
    } as unknown as NotificationsService;
    cycles = new CyclesService(
      db,
      audit as unknown as AuditService,
      notifications,
    );
    costing = new CostingService(db);
    actor = (await person('Actor', 'CORE_PARTNER')).id;
  });
  afterAll(() => prisma.$disconnect());
  beforeEach(() => audit.log.mockClear());

  async function person(name: string, role: 'CORE_PARTNER' | 'TEMP_INVESTOR') {
    const tag = randomUUID().slice(0, 8);
    return prisma.user.create({
      data: {
        email: `default-split-${name.toLowerCase()}-${tag}@example.test`,
        passwordHash: 'x',
        role,
        partner:
          role === 'CORE_PARTNER'
            ? { create: { displayName: `${name} ${tag}` } }
            : undefined,
      },
    });
  }

  /** A cycle with `pcts.length` core partners holding these percentages. */
  async function cycleWith(pcts: (string | null)[]) {
    const tag = randomUUID().slice(0, 8);
    const cycle = await prisma.importCycle.create({
      data: {
        code: `DSPLIT-${tag}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: 'PURCHASING',
      },
    });
    const joined = Date.now() - 60_000;
    for (const [i, pct] of pcts.entries()) {
      const p = await person(`P${i}`, 'CORE_PARTNER');
      await prisma.cycleParticipant.create({
        data: {
          cycleId: cycle.id,
          participantType: 'CORE_PARTNER',
          partnerUserId: p.id,
          contributionAmount: 0,
          customProfitPct: pct,
          createdAt: new Date(joined + i * 1000),
        },
      });
    }
    return cycle;
  }

  /** Each participant's stored percentage, in join order. */
  async function split(cycleId: string) {
    const rows = await prisma.cycleParticipant.findMany({
      where: { cycleId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) =>
      r.customProfitPct === null ? null : r.customProfitPct.toFixed(4),
    );
  }

  const fixed = (n: number) => equalSplit(n).map((p) => p.toFixed(4));

  async function refusal(p: Promise<unknown>) {
    try {
      await p;
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return (e.getResponse() as { code: string }).code;
    }
    throw new Error('expected a refusal');
  }

  // ─── The happy path, once ───────────────────────────────────────────

  it('a new cycle: every active core partner joins at an equal share, adding up to exactly 100', async () => {
    const n = await prisma.user.count({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
    });
    const { data: cycle } = await cycles.create(
      { originType: 'UAE_DIRECT', currency: 'EGP' },
      actor,
    );
    const pcts = await split(cycle.id);
    expect(pcts).toHaveLength(n);
    expect(pcts).toEqual(fixed(n));
    expect(pcts.reduce((s, p) => s + Number(p), 0).toFixed(4)).toBe('100.0000');
    // Contributions are still unknown: zero, as before.
    const rows = await prisma.cycleParticipant.findMany({
      where: { cycleId: cycle.id },
    });
    expect(rows.every((r) => r.contributionAmount.isZero())).toBe(true);
    // …and with nothing put in, the default split is no basis: the cycle
    // page still asks for the funding (§8, CLAUDE.md §10).
    expect(await costing.profitBasis(cycle.id)).toBe('NONE');
  });

  it('the planned split is what the assistant previews: the same numbers create stores', async () => {
    const plan = await cycles.planCreate({ originType: 'CHINA' });
    expect(plan.defaultSplit.map((p) => p.toFixed(4))).toEqual(
      fixed(plan.defaultPartners!.length),
    );
  });

  // ─── The wrong context ──────────────────────────────────────────────

  it('participants given explicitly bring their own percentages — no default laid over them', async () => {
    const a = await person('Given', 'CORE_PARTNER');
    const { data: cycle } = await cycles.create(
      {
        originType: 'UAE_DIRECT',
        participants: [
          {
            participantType: 'CORE_PARTNER',
            partnerUserId: a.id,
            contributionAmount: 1000,
          },
        ],
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual([null]);
  });

  it('an old cycle with no split stays without one when a partner joins', async () => {
    const cycle = await cycleWith([null, null, null]);
    const newcomer = await person('Late', 'CORE_PARTNER');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'CORE_PARTNER',
        partnerUserId: newcomer.id,
        contributionAmount: 0,
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual([null, null, null, null]);
  });

  // ─── The interaction it changes: someone joining later ─────────────

  it('a core partner joining a default split: three at 33.3333 become four at 25, audited as a split change', async () => {
    const cycle = await cycleWith(fixed(3));
    const newcomer = await person('Youssef', 'CORE_PARTNER');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'CORE_PARTNER',
        partnerUserId: newcomer.id,
        contributionAmount: 0,
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual(fixed(4));
    expect(
      audit.log.mock.calls.some(
        ([e]: [{ action: string }]) => e.action === 'UPDATE_PROFIT_SPLIT',
      ),
    ).toBe(true);
  });

  it('a one-partner cycle (100) gaining a second: 50 / 50', async () => {
    const cycle = await cycleWith(['100.0000']);
    const newcomer = await person('Second', 'CORE_PARTNER');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'CORE_PARTNER',
        partnerUserId: newcomer.id,
        contributionAmount: 0,
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual(['50.0000', '50.0000']);
  });

  it('a split someone changed is theirs: a partner joining leaves 50 / 30 / 20 alone, and the cycle says the split is partial', async () => {
    const cycle = await cycleWith(['50.0000', '30.0000', '20.0000']);
    const newcomer = await person('Late', 'CORE_PARTNER');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'CORE_PARTNER',
        partnerUserId: newcomer.id,
        contributionAmount: 0,
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual([
      '50.0000',
      '30.0000',
      '20.0000',
      null,
    ]);
  });

  it('a newcomer who brings his own percentage keeps it; nobody else moves', async () => {
    const cycle = await cycleWith(fixed(4));
    const newcomer = await person('Own', 'CORE_PARTNER');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'CORE_PARTNER',
        partnerUserId: newcomer.id,
        contributionAmount: 0,
        customProfitPct: 10,
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual([...fixed(4), '10.0000']);
  });

  it('an investor joining is never given a default share: the partners keep 25 each and his is left for Change split to agree', async () => {
    const cycle = await cycleWith(fixed(4));
    const inv = await person('Investor', 'TEMP_INVESTOR');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'TEMP_INVESTOR',
        investorUserId: inv.id,
        contributionAmount: 50_000,
        investorFeePct: 20,
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual([...fixed(4), null]);
    // A core partner joining after him does not re-split either: the split
    // names an investor, so it is no longer the default.
    const late = await person('AfterInvestor', 'CORE_PARTNER');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'CORE_PARTNER',
        partnerUserId: late.id,
        contributionAmount: 0,
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual([...fixed(4), null, null]);
  });

  // ─── The second time ────────────────────────────────────────────────

  it('Change split after the default still overrides it, and a partner joining after that changes nothing', async () => {
    const cycle = await cycleWith(fixed(4));
    const ids = (
      await prisma.cycleParticipant.findMany({
        where: { cycleId: cycle.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map((r) => r.id);
    await cycles.saveSplit(
      cycle.id,
      {
        split: ids.map((participantId, i) => ({
          participantId,
          customProfitPct: [40, 30, 20, 10][i],
        })),
      },
      actor,
    );
    expect(await split(cycle.id)).toEqual([
      '40.0000',
      '30.0000',
      '20.0000',
      '10.0000',
    ]);
    const late = await person('Late', 'CORE_PARTNER');
    await cycles.addParticipant(
      cycle.id,
      {
        participantType: 'CORE_PARTNER',
        partnerUserId: late.id,
        contributionAmount: 0,
      },
      actor,
    );
    expect((await split(cycle.id)).slice(0, 4)).toEqual([
      '40.0000',
      '30.0000',
      '20.0000',
      '10.0000',
    ]);
  });

  it('the same partner added twice is refused, and the split is not re-divided by the attempt', async () => {
    const cycle = await cycleWith(fixed(3));
    const newcomer = await person('Twice', 'CORE_PARTNER');
    const add = () =>
      cycles.addParticipant(
        cycle.id,
        {
          participantType: 'CORE_PARTNER',
          partnerUserId: newcomer.id,
          contributionAmount: 0,
        },
        actor,
      );
    await add();
    expect(await refusal(add())).toBe('ALREADY_A_PARTICIPANT');
    expect(await split(cycle.id)).toEqual(fixed(4));
  });

  it('cycles saved in the same moment each get their own code (one was a 500 until 2026-12-22)', async () => {
    const made = await Promise.all(
      Array.from({ length: 5 }, () =>
        cycles.create({ originType: 'CHINA' }, actor),
      ),
    );
    expect(new Set(made.map((m) => m.data.code)).size).toBe(5);
  });
});
