import { Controller, Get, Headers, Logger } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { HoldsScheduler } from './holds.scheduler';
import { PaymentPlansService } from '../payment-plans/payment-plans.service';
import { LendersService } from '../lenders/lenders.service';
import { SalesService } from '../sales/sales.service';
import { ShopScheduler } from '../shop/shop.scheduler';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { Surface } from '../../common/surface';
import { unauthorized } from '../../common/api-error';

/**
 * The sweep, reachable over HTTP so a scheduler outside the process can run it.
 *
 * `@Cron` needs a process that stays alive between ticks. On a serverless host
 * there is no such process — a function exists for the length of a request and
 * is then gone — so the decorator registers a job that never fires. Nothing
 * fails and nothing logs: holds simply stop expiring, and the office stops
 * being warned six hours before stock goes back on the shelf.
 *
 * So the schedule moves out of the app and into the platform, and this is the
 * door it knocks on. `vercel.json` declares the timetable; the decorator still
 * runs the same sweep on a host that has a real process, and running both is
 * harmless — the sweep is idempotent, and `holdWarnedAt` already exists to stop
 * a second pass re-warning about the same request.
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
  ) {}

  /**
   * GET, because that is what Vercel Cron sends.
   *
   * Public in the routing sense and not public in fact: without the shared
   * secret this is an unauthenticated endpoint that mutates reservations and
   * sends notifications, and anyone who found the URL could fire it in a loop.
   * Vercel sends `Authorization: Bearer $CRON_SECRET` on every scheduled
   * request when that variable is set.
   */
  @Get('sweep-holds')
  async sweepHolds(@Headers('authorization') authorization?: string) {
    this.assertScheduled(authorization, 'the sweep');
    await this.holds.sweep();
    // The public shop's unpaid orders past their 20 minutes, and cash orders' lapsed holds
    // (§24) ride the same call: Vercel's plan allows two crons, both used.
    const shop = await this.shop.sweep();
    return { ok: true, ranAt: new Date().toISOString(), shop };
  }

  /**
   * The daily overdue check (BUSINESS_LOGIC §7, DECIDED 2026-10-11): every
   * active core partner is told about each instalment that has fallen behind,
   * once per instalment. Idempotent — a second call the same day, or the
   * `@Cron` on a long-lived host running too, sends nothing new.
   *
   * Unlike the sweep, a failure here is not swallowed: Vercel records the
   * status of a cron request, and a 500 there is the only place a failed
   * morning check would show.
   */
  @Get('overdue-payments')
  async overduePayments(@Headers('authorization') authorization?: string) {
    this.assertScheduled(authorization, 'the overdue check');
    const result = await this.plans.notifyOverdue();
    // A friend's overdue instalment rides the same morning call (§18).
    const lenders = await this.lenders.notifyOverdue();
    // Samples left at a shop for 14 days (§4, samples at shops, 2026-10-18)
    // ride it too: Vercel's plan allows two crons and both are used.
    const samples = await this.sales.notifySamplesReminders();
    return {
      ok: true,
      ranAt: new Date().toISOString(),
      ...result,
      lenders,
      samples,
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
