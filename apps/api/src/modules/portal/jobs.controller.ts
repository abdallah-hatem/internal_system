import { Controller, Get, Headers, Logger } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { HoldsScheduler } from './holds.scheduler';
import { PaymentPlansService } from '../payment-plans/payment-plans.service';
import { LendersService } from '../lenders/lenders.service';
import { SalesService } from '../sales/sales.service';
import { ShopScheduler } from '../shop/shop.scheduler';
import { DailyRatesService } from '../currency-rates/daily-rates.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MissingService } from '../shipping/missing.service';
import { RecurringBillsService } from '../recurring-bills/recurring-bills.service';
import { PrismaService } from '../../prisma/prisma.service';
import { Surface } from '../../common/surface';
import { unauthorized } from '../../common/api-error';

/**
 * The scheduled jobs, reachable over HTTP so the server can run one by hand.
 *
 * The `@Cron` decorators run them on their own; running one here as well is
 * harmless, each is idempotent.
 *
 * Not in Swagger: it is not part of the API anyone builds against.
 */
@ApiExcludeController()
@Surface('public')
@Controller('jobs')
export class JobsController {
  private readonly log = new Logger(JobsController.name);

  constructor(
    private holds: HoldsScheduler,
    private plans: PaymentPlansService,
    private lenders: LendersService,
    private sales: SalesService,
    private shop: ShopScheduler,
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private rates: DailyRatesService,
    private missing: MissingService,
    private bills: RecurringBillsService,
  ) {}

  /**
   * Public in the routing sense and not public in fact: without the shared
   * secret this is an unauthenticated endpoint that mutates reservations and
   * sends notifications, and anyone who found the URL could fire it in a loop.
   * The caller sends `Authorization: Bearer $CRON_SECRET`.
   */
  @Get('sweep-holds')
  async sweepHolds(@Headers('authorization') authorization?: string) {
    this.assertScheduled(authorization, 'the sweep');
    await this.holds.sweep();
    // The public shop's unpaid orders past their 20 minutes, and cash orders' lapsed holds
    // (§24) ride the same call.
    const shop = await this.shop.sweep();
    return { ok: true, ranAt: new Date().toISOString(), shop };
  }

  /**
   * The daily overdue check (BUSINESS_LOGIC §7, DECIDED 2026-10-11): every
   * active core partner is told about each instalment that has fallen behind,
   * once a week per instalment. Idempotent — a second call the same day, or the
   * `@Cron` on a long-lived host running too, sends nothing new.
   *
   * Unlike the sweep, a failure here is not swallowed: whoever asked is told.
   */
  @Get('overdue-payments')
  async overduePayments(@Headers('authorization') authorization?: string) {
    this.assertScheduled(authorization, 'the overdue check');
    const result = await this.plans.notifyOverdue();
    // A friend's overdue instalment rides the same morning call (§18).
    const lenders = await this.lenders.notifyOverdue();
    // Samples left at a shop for more than 10 days (§4, samples at shops, 2026-10-18)
    // ride it too.
    const samples = await this.sales.notifySamplesReminders();
    // Pieces nobody knows the fate of yet (§1, 2026-12-30).
    const missing = await this.missing.remind();
    // Bills that repeat (§9, 2027-01-01).
    const bills = await this.bills.remind();
    // The store's statistics past the time they are kept (§25) go with the same call.
    const storeStats = await this.shop.forgetOldVisits();
    return {
      ok: true,
      ranAt: new Date().toISOString(),
      ...result,
      lenders,
      samples,
      missing,
      bills,
      storeStats,
    };
  }

  /**
   * The night's backup did not finish (owner 2026-12-23). The server's own
   * watch (`deploy/contabo/sf-backup-watch.sh`) asks for this each morning it
   * finds no fresh checked backup; the active core partners hear of it on the
   * bell and their phones. Asked again within 12 hours it stays quiet.
   */
  @Get('backup-missed')
  async backupMissed(@Headers('authorization') authorization?: string) {
    this.assertScheduled(authorization, 'the backup alert');
    const told = await this.prisma.notification.findFirst({
      where: {
        code: 'BACKUP_MISSED',
        createdAt: { gt: new Date(Date.now() - 12 * 60 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (told) return { ok: true, notifications: 0 };
    const partners = await this.prisma.user.findMany({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      select: { id: true },
    });
    if (partners.length === 0) return { ok: true, notifications: 0 };
    await this.notifications.createForMultipleUsers(
      partners.map((u) => u.id),
      { eventType: 'BACKUP_MISSED', code: 'BACKUP_MISSED', params: {} },
    );
    return { ok: true, notifications: partners.length };
  }

  /** Today's dollar and dirham (§22), by hand; a second call the same day changes nothing. */
  @Get('exchange-rates')
  async exchangeRates(@Headers('authorization') authorization?: string) {
    this.assertScheduled(authorization, 'the exchange-rate update');
    return { ok: true, changed: await this.rates.update() };
  }

  /**
   * Refused when the secret is missing from the environment as well as when it
   * is wrong. A deployment that forgot to set it would otherwise leave the
   * endpoint open to everybody, which is the failure that looks like success.
   */
  private assertScheduled(authorization: string | undefined, job: string) {
    const expected = process.env.CRON_SECRET;

    if (!expected) {
      this.log.error(`CRON_SECRET is not set; refusing to run ${job}`);
      throw unauthorized(
        'CRON_NOT_CONFIGURED',
        'This deployment has no CRON_SECRET, so scheduled jobs cannot be authenticated.',
      );
    }

    if (authorization !== `Bearer ${expected}`) {
      throw unauthorized('CRON_FORBIDDEN', 'This is not a scheduled request.');
    }
  }
}
