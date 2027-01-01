/* eslint-disable no-restricted-properties -- the cron door reads CRON_SECRET from process.env, so its test sets it there */
import type { MissingService } from '../shipping/missing.service';
import type { RecurringBillsService } from '../recurring-bills/recurring-bills.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { HoldsScheduler } from './holds.scheduler';
import type { PaymentPlansService } from '../payment-plans/payment-plans.service';
import type { LendersService } from '../lenders/lenders.service';
import type { SalesService } from '../sales/sales.service';
import type { ShopScheduler } from '../shop/shop.scheduler';
import { renderNotification } from '../../common/notification-messages';
import type { DailyRatesService } from '../currency-rates/daily-rates.service';
import { JobsController } from './jobs.controller';

/** "Last night's backup did not finish" reaches the partners once, and only the server may say it. */
describe('GET /jobs/backup-missed', () => {
  const secret = 'a-long-enough-secret';
  const before = process.env.CRON_SECRET;
  beforeEach(() => {
    process.env.CRON_SECRET = secret;
  });
  afterAll(() => {
    if (before === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = before;
  });

  function build(people: string[] = ['p1', 'p2']) {
    let told: Date | null = null;
    const findMany = jest.fn(() =>
      Promise.resolve(people.map((id) => ({ id }))),
    );
    const createForMultipleUsers = jest.fn(() => {
      told = new Date();
      return Promise.resolve({ count: people.length });
    });
    const prisma = {
      notification: {
        findFirst: jest.fn(
          ({ where }: { where: { createdAt: { gt: Date } } }) =>
            Promise.resolve(
              told && told > where.createdAt.gt ? { id: 'n' } : null,
            ),
        ),
      },
      user: { findMany },
    };
    const jobs = new JobsController(
      {} as HoldsScheduler,
      {} as PaymentPlansService,
      {} as LendersService,
      {} as SalesService,
      {} as ShopScheduler,
      prisma as unknown as PrismaService,
      { createForMultipleUsers } as unknown as NotificationsService,
      {} as DailyRatesService,
      {} as MissingService,
      {} as RecurringBillsService,
    );
    return {
      jobs,
      findMany,
      createForMultipleUsers,
      age: (d: Date) => (told = d),
    };
  }

  it('tells every active core partner', async () => {
    const { jobs, findMany, createForMultipleUsers } = build();
    await expect(jobs.backupMissed(`Bearer ${secret}`)).resolves.toEqual({
      ok: true,
      notifications: 2,
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      }),
    );
    expect(createForMultipleUsers).toHaveBeenCalledWith(['p1', 'p2'], {
      eventType: 'BACKUP_MISSED',
      code: 'BACKUP_MISSED',
      params: {},
    });
  });

  it('asked twice the same morning it tells them once, and again the next day', async () => {
    const { jobs, createForMultipleUsers, age } = build();
    await jobs.backupMissed(`Bearer ${secret}`);
    await expect(jobs.backupMissed(`Bearer ${secret}`)).resolves.toEqual({
      ok: true,
      notifications: 0,
    });
    expect(createForMultipleUsers).toHaveBeenCalledTimes(1);
    age(new Date(Date.now() - 24 * 60 * 60 * 1000));
    await jobs.backupMissed(`Bearer ${secret}`);
    expect(createForMultipleUsers).toHaveBeenCalledTimes(2);
  });

  it('with nobody to tell it writes nothing', async () => {
    const { jobs, createForMultipleUsers } = build([]);
    await jobs.backupMissed(`Bearer ${secret}`);
    expect(createForMultipleUsers).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'Bearer ', 'Bearer wrong', secret])(
    'is shut to a caller with %p',
    async (header) => {
      const { jobs, createForMultipleUsers } = build();
      await expect(jobs.backupMissed(header)).rejects.toMatchObject({
        response: { code: 'CRON_FORBIDDEN' },
      });
      expect(createForMultipleUsers).not.toHaveBeenCalled();
    },
  );

  it('is shut when the server has no secret at all', async () => {
    delete process.env.CRON_SECRET;
    const { jobs, createForMultipleUsers } = build();
    await expect(jobs.backupMissed('Bearer undefined')).rejects.toBeDefined();
    expect(createForMultipleUsers).not.toHaveBeenCalled();
  });

  it('says so in both languages', () => {
    for (const locale of ['en', 'ar'] as const) {
      const said = renderNotification('BACKUP_MISSED', {}, locale);
      expect(JSON.stringify(said)).not.toMatch(/BACKUP_MISSED/);
      expect(said).toBeTruthy();
    }
  });
});
