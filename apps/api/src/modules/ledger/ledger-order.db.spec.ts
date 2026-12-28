import { randomUUID } from 'node:crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { LedgerService } from './ledger.service';

/**
 * The order of the ledger (BUSINESS_LOGIC §9, owner 2026-12-28): the last entry
 * recorded on top, or, asked for, by the entries' own dates.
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
  const RECORDED = [
    'late-recorded',
    'undated',
    'near-midnight',
    'dated-second',
    'dated-first',
    'big-old',
  ];
  const BY_DAY = [
    'undated',
    'near-midnight',
    'dated-second',
    'dated-first',
    'late-recorded',
    'big-old',
  ];

  it('the last recorded is on top unless asked otherwise, whatever day it is for', async () => {
    const { data } = await ledger.findAll({ search: tag });
    expect(names(data)).toEqual(RECORDED);
  });

  it('oldest first is the same order, turned round', async () => {
    const { data } = await ledger.findAll({ search: tag, sort: 'oldest' });
    expect(names(data)).toEqual([...RECORDED].reverse());
  });

  it('by its own date; the same day, the last recorded first', async () => {
    const { data } = await ledger.findAll({ search: tag, sort: 'day' });
    expect(names(data)).toEqual(BY_DAY);
  });

  it('page by page by date shows every entry once, in the same order', async () => {
    const seen: string[] = [];
    for (const page of [1, 2, 3]) {
      const { data } = await ledger.findAll({
        search: tag,
        sort: 'day',
        page,
        pageSize: 2,
      });
      seen.push(...names(data));
    }
    expect(seen).toEqual(BY_DAY);
  });

  it('an entry moved to another day moves in the list', async () => {
    const row = await prisma.financialTransaction.findFirstOrThrow({
      where: { reason: `${tag} dated-first` },
    });
    await prisma.financialTransaction.update({
      where: { id: row.id },
      data: { occurredOn: new Date('2026-03-27') },
    });
    const { data } = await ledger.findAll({ search: tag, sort: 'day' });
    expect(names(data)[0]).toBe('dated-first');
  });
});
