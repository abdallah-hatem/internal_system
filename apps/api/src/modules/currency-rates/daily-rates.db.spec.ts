import { randomUUID } from 'node:crypto';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- this suite talks to a real, throwaway Postgres; that is its point
import { type Prisma, PrismaClient } from '@prisma/client';

import type { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CurrencyRatesService } from './currency-rates.service';
import { DailyRatesService } from './daily-rates.service';

/**
 * The daily update against real rows (BUSINESS_LOGIC §22, owner 2026-12-28).
 * Runs only against a THROWAWAY database: see currency-rates.db.spec.ts.
 */
// eslint-disable-next-line no-restricted-properties -- an opt-in switch for a suite that must never run by default
const url = process.env.INTEGRATION_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('the daily rate update (Postgres)', () => {
  let prisma: PrismaClient;
  let rates: CurrencyRatesService;
  let daily: DailyRatesService;
  let actor: string;
  // Other suites read these rates from the same database: they get them back.
  let found: {
    code: string;
    rateToEgp: Prisma.Decimal | null;
    source: string;
  }[];
  let egp = 50;
  const source = jest.spyOn(global, 'fetch');
  const DAY = 24 * 60 * 60 * 1000;
  const tomorrow = () => new Date(Date.now() + DAY);

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url } } });
    const db = prisma as unknown as PrismaService;
    rates = new CurrencyRatesService(db, new AuditService(db));
    daily = new DailyRatesService(rates);
    found = await prisma.currencyRate.findMany({
      select: { code: true, rateToEgp: true, source: true },
    });
    const user = await prisma.user.create({
      data: {
        email: `daily-${randomUUID()}@example.com`,
        passwordHash: 'x',
        role: 'CORE_PARTNER',
      },
    });
    actor = user.id;
  });
  beforeEach(async () => {
    egp = 50;
    source.mockReset();
    source.mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            result: 'success',
            rates: { EGP: egp, AED: 3.6725 },
          }),
        ),
      ),
    );
    for (const [code, rateToEgp] of [
      ['USD', 49],
      ['AED', 13.5],
      ['CNY', 7.06],
    ] as const)
      await prisma.currencyRate.upsert({
        where: { code },
        update: { rateToEgp, source: 'manual' },
        create: { code, rateToEgp },
      });
  });
  afterAll(async () => {
    source.mockRestore();
    await prisma.auditLog.deleteMany({ where: { actorUserId: actor } });
    await prisma.currencyRate.deleteMany({
      where: { code: { in: ['USD', 'AED', 'CNY'] } },
    });
    await prisma.currencyRate.createMany({
      data: found,
      skipDuplicates: true,
    });
    await prisma.user.delete({ where: { id: actor } });
    await prisma.$disconnect();
  });

  const row = async (code: string) =>
    (await rates.findAll()).data.find((r) => r.code === code)!;

  it('brings the dollar and the dirham up to date, with their move, and leaves the yuan', async () => {
    await daily.update(tomorrow());
    const usd = await row('USD');
    expect(Number(usd.rateToEgp)).toBe(50);
    expect(usd).toMatchObject({ source: 'daily', daily: true });
    expect(Number(usd.lastMove!.from)).toBe(49);
    expect(Number((await row('AED')).rateToEgp)).toBe(13.6147);
    const cny = await row('CNY');
    expect(Number(cny.rateToEgp)).toBe(7.06);
    expect(cny.daily).toBe(false);
  });

  it('a second run the same day asks for nothing and changes nothing', async () => {
    expect(await daily.update()).toEqual([]);
    expect(source).not.toHaveBeenCalled();
  });

  it('a rate typed by hand stands that day, and gives way the next', async () => {
    await rates.upsert('USD', 52, actor);
    await daily.update();
    expect(Number((await row('USD')).rateToEgp)).toBe(52);
    await daily.update(tomorrow());
    expect(Number((await row('USD')).rateToEgp)).toBe(50);
  });

  it('a rate typed while the source was answering is not written over', async () => {
    source.mockImplementationOnce(async () => {
      await rates.upsert('USD', 52, actor);
      return new Response(
        JSON.stringify({ result: 'success', rates: { EGP: 50, AED: 3.6725 } }),
      );
    });
    await daily.update(tomorrow());
    expect(Number((await row('USD')).rateToEgp)).toBe(52);
  });

  it('a jump of more than a fifth is not believed; a currency with no rate takes the first one', async () => {
    egp = 60;
    await prisma.currencyRate.update({
      where: { code: 'AED' },
      data: { rateToEgp: null },
    });
    await daily.update(tomorrow());
    expect(Number((await row('USD')).rateToEgp)).toBe(49);
    expect(Number((await row('AED')).rateToEgp)).toBe(16.3376);
  });

  it('the source down, or answering an error, keeps every rate and does not stop the server', async () => {
    source.mockRejectedValue(new Error('down'));
    await expect(daily.update(tomorrow())).rejects.toThrow('down');
    source.mockReset();
    source.mockResolvedValue(new Response('busy', { status: 429 }));
    await expect(daily.update(tomorrow())).rejects.toThrow('429');
    await expect(daily.daily()).resolves.toBeUndefined();
    expect(Number((await row('USD')).rateToEgp)).toBe(49);
  });

  it('a row the database dated itself, to the microsecond, is updated too', async () => {
    await prisma.$executeRaw`UPDATE currency_rates SET updated_at = now() - interval '3 days' + interval '322 microseconds' WHERE code = 'USD'`;
    const changed = await daily.update(tomorrow());
    expect(changed.map((c) => c.code)).toContain('USD');
    expect(Number((await row('USD')).rateToEgp)).toBe(50);
  });

  it('says only what it really wrote', async () => {
    source.mockImplementationOnce(async () => {
      await rates.upsert('USD', 52, actor);
      return new Response(
        JSON.stringify({ result: 'success', rates: { EGP: 50, AED: 3.6725 } }),
      );
    });
    const changed = await daily.update(tomorrow());
    expect(changed.map((c) => c.code)).toEqual(['AED']);
  });

  it('a currency nobody put on the page is not added', async () => {
    await prisma.currencyRate.delete({ where: { code: 'AED' } });
    await daily.update(tomorrow());
    expect(await prisma.currencyRate.count({ where: { code: 'AED' } })).toBe(0);
  });
});
