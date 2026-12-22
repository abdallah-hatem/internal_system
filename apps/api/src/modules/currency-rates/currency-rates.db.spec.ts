// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CurrencyRatesService } from './currency-rates.service';

/**
 * A rate's last move (owner 2026-12-22, Settings design B): what it was before
 * and since when, read from the audit trail each change already writes.
 *
 * Runs only against a THROWAWAY database (CLAUDE.md rule 6):
 *
 *   INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/motorcycle_parts_<name> \
 *     npx jest currency-rates.db
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('a rate’s last move (Postgres)', () => {
  let prisma: PrismaClient;
  let rates: CurrencyRatesService;
  const code = 'XTS'; // ISO 4217's own code for testing
  let actor: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    rates = new CurrencyRatesService(db, new AuditService(db));
    // Its own user: CI's database is migrated, not seeded, so it holds nobody.
    const user = await prisma.user.create({
      data: {
        email: `rates-${randomUUID()}@example.com`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
      },
    });
    actor = user.id;
  });
  const clean = async () => {
    await prisma.auditLog.deleteMany({
      where: {
        entityType: 'CurrencyRate',
        OR: [
          { afterJson: { path: ['code'], equals: code } },
          { beforeJson: { path: ['code'], equals: code } },
        ],
      },
    });
    await prisma.currencyRate.deleteMany({ where: { code } });
  };
  beforeEach(clean);
  afterAll(async () => {
    await clean();
    await prisma.user.delete({ where: { id: actor } });
    await prisma.$disconnect();
  });

  const move = async () =>
    (await rates.findAll()).data.find((r) => r.code === code)!.lastMove;

  it('a currency just added has not moved', async () => {
    await rates.create({ code, rateToEgp: 10 }, actor);
    expect(await move()).toBeNull();
  });

  it('is the latest change, not the first; and saving the same rate again moves nothing', async () => {
    await rates.create({ code, rateToEgp: 10 }, actor);
    await rates.upsert(code, 11, actor);
    await rates.upsert(code, 10.5, actor);
    const moved = await move();
    expect(Number(moved!.from)).toBe(11);
    await rates.upsert(code, 10.5, actor);
    expect(await move()).toEqual(moved);
  });

  it('a first rate moved from nothing, and a rate cleared from what it was', async () => {
    await rates.create({ code, rateToEgp: 10 }, actor);
    await rates.upsert(code, null, actor);
    expect(Number((await move())!.from)).toBe(10);
    await rates.upsert(code, 12, actor);
    expect((await move())!.from).toBeNull();
  });

  it('a rate written outside the page is not explained by an older move', async () => {
    await rates.create({ code, rateToEgp: 10 }, actor);
    await rates.upsert(code, 11, actor);
    await prisma.currencyRate.update({
      where: { code },
      data: { rateToEgp: 15 },
    });
    expect(await move()).toBeNull();
  });
});
