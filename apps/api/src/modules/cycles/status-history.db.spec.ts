import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { CyclesService } from './cycles.service';

/**
 * A cycle's status history (`cycle_status_changes`), kept by a database
 * trigger and read by the cycle's timeline, against a real Postgres.
 *
 *   INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/motorcycle_parts_<name> \
 *     npx jest status-history.db --runInBand
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

suite('a cycle’s status history (Postgres)', () => {
  jest.setTimeout(60_000);

  let prisma: PrismaClient;
  let cyclesService: CyclesService;
  let actor: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    cyclesService = new CyclesService(
      prisma as unknown as PrismaService,
      { log: jest.fn() } as unknown as AuditService,
      {
        createForMultipleUsers: jest.fn(),
        create: jest.fn(),
      } as unknown as NotificationsService,
    );
    actor = (
      await prisma.user.create({
        data: {
          email: `history-${randomUUID().slice(0, 8)}@example.test`,
          passwordHash: 'x',
          role: 'CORE_PARTNER',
        },
      })
    ).id;
  });
  afterAll(() => prisma.$disconnect());

  /** A cycle in `status` with one core partner who put in 1,000 — nothing bought yet. */
  async function bareCycle(status: string, opts: { createdAt?: string } = {}) {
    const c = await prisma.importCycle.create({
      data: {
        code: `RCB-${randomUUID().slice(0, 8)}`,
        originType: 'UAE_DIRECT',
        currency: 'EGP',
        status: status as never,
        startedOn: new Date(`${daysAgo(40)}T00:00:00Z`),
        ...(opts.createdAt
          ? { createdAt: new Date(`${opts.createdAt}T09:00:00Z`) }
          : {}),
      },
    });
    await prisma.cycleParticipant.create({
      data: {
        cycleId: c.id,
        participantType: 'CORE_PARTNER',
        partnerUserId: actor,
        contributionAmount: 1000,
        createdAt: new Date(Date.now() - 60_000),
        updatedAt: new Date(Date.now() - 60_000),
      },
    });
    return c;
  }

  const historyOf = async (cycleId: string) =>
    (
      await prisma.cycleStatusChange.findMany({
        where: { cycleId },
        orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
      })
    ).map((h) => [h.fromStatus, h.toStatus]);

  it('the database records every status a cycle has, in order, whatever path moved it', async () => {
    const c = await bareCycle('PURCHASING');
    await prisma.purchaseOrder.create({
      data: {
        cycleId: c.id,
        supplierId: (
          await prisma.supplier.create({
            data: { name: `H ${randomUUID().slice(0, 8)}`, country: 'AE' },
          })
        ).id,
        reference: `PO-H-${randomUUID().slice(0, 8)}`,
        currency: 'EGP',
        fxRateToEgp: 1,
        orderedOn: new Date(`${daysAgo(5)}T00:00:00Z`),
        status: 'DRAFT',
        items: {
          create: [
            {
              productId: (
                await prisma.product.create({
                  data: {
                    sku: `H-${randomUUID().slice(0, 8)}`,
                    name: 'History part',
                  },
                })
              ).id,
              orderedQty: 1,
              unitPrice: 10,
              lineTotal: 10,
            },
          ],
        },
      },
    });
    await cyclesService.transition(c.id, 'PREPARING', actor);
    await cyclesService.transition(c.id, 'PURCHASING', actor);
    await cyclesService.transition(c.id, 'PREPARING', actor);
    // A write that does not change the status records nothing.
    await prisma.importCycle.update({
      where: { id: c.id },
      data: { fundingTargetAmount: null },
    });
    expect(await historyOf(c.id)).toEqual([
      [null, 'PURCHASING'],
      ['PURCHASING', 'PREPARING'],
      ['PREPARING', 'PURCHASING'],
      ['PURCHASING', 'PREPARING'],
    ]);
  });

  it('the past, filled in from the audit log: transitions and a settlement, in order, the cycle’s status last', async () => {
    const c = await bareCycle('SELLING', { createdAt: daysAgo(40) });
    // Another cycle that already has its history (the trigger's row) and an
    // audited change: the backfill must not trip over it.
    const other = await bareCycle('PREPARING', { createdAt: daysAgo(12) });
    const settlement = await prisma.settlement.create({
      data: { cycleId: c.id, status: 'REVERSED' },
    });
    const t = (d: number) => new Date(Date.now() - d * 86_400_000);
    const audit = [
      [
        'TRANSITION',
        'ImportCycle',
        c.id,
        { status: 'PURCHASING' },
        { status: 'PREPARING' },
        t(30),
      ],
      [
        'TRANSITION',
        'ImportCycle',
        c.id,
        { status: 'PREPARING' },
        { status: 'IN_TRANSIT' },
        t(25),
      ],
      [
        'TRANSITION',
        'ImportCycle',
        c.id,
        { status: 'IN_TRANSIT' },
        { status: 'SELLING' },
        t(20),
      ],
      [
        'APPROVE',
        'Settlement',
        settlement.id,
        { status: 'DRAFT' },
        { status: 'APPROVED' },
        t(10),
      ],
      [
        'REVERSE',
        'Settlement',
        settlement.id,
        { status: 'APPROVED' },
        { status: 'REVERSED' },
        t(9),
      ],
      [
        'TRANSITION',
        'ImportCycle',
        other.id,
        { status: 'PURCHASING' },
        { status: 'PREPARING' },
        t(11),
      ],
      // Junk the backfill must ignore: a status that is none, from or to.
      [
        'TRANSITION',
        'ImportCycle',
        c.id,
        { status: 'SELLING' },
        { status: 'NOT_A_STATUS' },
        t(8),
      ],
      [
        'TRANSITION',
        'ImportCycle',
        c.id,
        { status: 'NOPE' },
        { status: 'NOT_A_STATUS' },
        t(8),
      ],
      [
        'TRANSITION',
        'ImportCycle',
        randomUUID(),
        { status: 'PLANNING' },
        { status: 'FUNDING' },
        t(8),
      ],
    ] as const;
    const sql = readFileSync(
      join(
        __dirname,
        '../../../prisma/migrations/20261108300000_cycle_status_history/migration.sql',
      ),
      'utf8',
    );
    const backfill = sql
      .slice(
        sql.indexOf('CREATE TEMP TABLE _cycle_events'),
        sql.indexOf('DROP TABLE _cycle_events;') +
          'DROP TABLE _cycle_events;'.length,
      )
      .split(/;\s*\n/)
      .map((s) => s.replace(/^(\s*--[^\n]*\n)+/, '').trim())
      .filter((s) => s.length > 0);
    // In a transaction rolled back at the end: the backfill writes a creation
    // row for every cycle in the database, and only this one is looked at.
    let rows: [string | null, string][] = [];
    await prisma
      .$transaction(async (tx) => {
        for (const [
          action,
          entityType,
          entityId,
          before,
          after,
          when,
        ] of audit) {
          await tx.auditLog.create({
            data: {
              action,
              entityType,
              entityId,
              beforeJson: before,
              afterJson: after,
              occurredAt: when,
            },
          });
        }
        await tx.cycleStatusChange.deleteMany({ where: { cycleId: c.id } });
        for (const statement of backfill) {
          // eslint-disable-next-line no-restricted-properties -- the migration's own fixed SQL, read from its file; no value is built into it
          await tx.$executeRawUnsafe(statement);
        }
        rows = (
          await tx.cycleStatusChange.findMany({
            where: { cycleId: c.id },
            orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
          })
        ).map((h) => [h.fromStatus, h.toStatus]);
        throw new Error('rollback');
      })
      .catch((e: Error) => {
        if (e.message !== 'rollback') throw e;
      });
    expect(rows).toEqual([
      [null, 'PURCHASING'],
      ['PURCHASING', 'PREPARING'],
      ['PREPARING', 'IN_TRANSIT'],
      ['IN_TRANSIT', 'SELLING'],
      ['SELLING', 'SETTLEMENT'],
      ['SETTLEMENT', 'SELLING'],
    ]);
  });
});
