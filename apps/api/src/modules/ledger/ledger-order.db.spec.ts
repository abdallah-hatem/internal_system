import { randomUUID } from 'node:crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { LedgerService } from './ledger.service';

/**
 * The ledger is in the order of the dates it shows (BUSINESS_LOGIC §9, owner
 * 2026-12-28): an entry recorded today for a day last month sits in last month.
 * Runs only against a THROWAWAY database: see expense-paid-by.db.spec.ts.
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('the order of the ledger (Postgres)', () => {
  let prisma: PrismaClient;
  let ledger: LedgerService;
  const tag = randomUUID();

  const entry = (
    name: string,
    createdAt: string,
    occurredOn: string | null,
    amount = 10,
  ) =>
    prisma.financialTransaction.create({
      data: {
        type: 'OTHER',
        category: 'fuel',
        direction: 'OUTFLOW',
        amount,
        currency: 'EGP',
        reason: `${tag} ${name}`,
        createdAt: new Date(createdAt),
        occurredOn: occurredOn ? new Date(occurredOn) : null,
      },
    });

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    ledger = new LedgerService(
      prisma as unknown as PrismaService,
      {
        log: jest.fn(),
      } as unknown as AuditService,
    );
    // Recorded last, for the oldest day but one.
    await entry('late-recorded', '2026-03-28T10:00:00Z', '2026-02-20');
    await entry('undated', '2026-03-24T10:00:00Z', null);
    await entry('dated-first', '2026-03-21T08:00:00Z', '2026-03-21');
    await entry('dated-second', '2026-03-21T09:00:00Z', '2026-03-21');
    // 23:30 UTC is already the next day in Cairo, which is the day it shows.
    await entry('near-midnight', '2026-03-22T23:30:00Z', null);
    await entry('big-old', '2026-03-01T09:00:00Z', '2026-01-05', 99);
  });
  afterAll(async () => {
    await prisma.financialTransaction.deleteMany({
      where: { reason: { startsWith: tag } },
    });
    await prisma.$disconnect();
  });

  const names = (rows: { reason: string | null }[]) =>
    rows.map((r) => r.reason!.replace(`${tag} `, ''));
  const NEWEST = [
    'undated',
    'near-midnight',
    'dated-second',
    'dated-first',
    'late-recorded',
    'big-old',
  ];

  it('newest first by the day an entry shows; the same day, the last recorded first', async () => {
    const { data } = await ledger.findAll({ search: tag });
    expect(names(data)).toEqual(NEWEST);
  });

  it('oldest first is the same order, turned round', async () => {
    const { data } = await ledger.findAll({ search: tag, sort: 'oldest' });
    expect(names(data)).toEqual([...NEWEST].reverse());
  });

  it('largest first; equal amounts by day', async () => {
    const { data } = await ledger.findAll({ search: tag, sort: 'largest' });
    expect(names(data)).toEqual(['big-old', ...NEWEST.slice(0, -1)]);
  });

  it('page by page shows every entry once, in the same order', async () => {
    const seen: string[] = [];
    for (const page of [1, 2, 3])
      seen.push(
        ...names(
          (await ledger.findAll({ search: tag, page, pageSize: 2 })).data,
        ),
      );
    expect(seen).toEqual(NEWEST);
  });

  it('an entry moved to another day moves in the list', async () => {
    const row = await prisma.financialTransaction.findFirstOrThrow({
      where: { reason: `${tag} dated-first` },
    });
    await prisma.financialTransaction.update({
      where: { id: row.id },
      data: { occurredOn: new Date('2026-03-27') },
    });
    const { data } = await ledger.findAll({ search: tag });
    expect(names(data)[0]).toBe('dated-first');
  });
});
