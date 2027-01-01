import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { PaymentPlansService } from './payment-plans.service';
import { LendersService } from '../lenders/lenders.service';
import { SalesService } from '../sales/sales.service';
import { MissingService } from '../shipping/missing.service';
import { RecurringBillsService } from '../recurring-bills/recurring-bills.service';

/**
 * The daily overdue check (BUSINESS_LOGIC §7, DECIDED 2026-10-11).
 *
 * Same arrangement as the holds sweep (`portal/holds.scheduler.ts`): this
 * decorator runs it, and `GET /jobs/overdue-payments` runs it by hand. Both
 * running is harmless — an instalment is
 * notified once per partner, ever, however often the check runs.
 *
 * 05:00 UTC is 07:00 or 08:00 in Cairo: the morning, after the day turned, so
 * yesterday's instalments have had their whole due day.
 */
@Injectable()
export class OverdueScheduler {
  private readonly log = new Logger(OverdueScheduler.name);

  constructor(
    private plans: PaymentPlansService,
    private lenders: LendersService,
    private sales: SalesService,
    private missing: MissingService,
    private bills: RecurringBillsService,
  ) {}

  @Cron('0 5 * * *')
  async daily() {
    try {
      const { overdueInstalments, notifications } =
        await this.plans.notifyOverdue();
      // A friend's plan (§18) is checked by the same job.
      const lent = await this.lenders.notifyOverdue();
      // Samples at a shop for more than 10 days (§4, samples at shops) — same job.
      const samples = await this.sales.notifySamplesReminders();
      // Pieces nobody knows the fate of yet (§1, 2026-12-30) — same job.
      const missing = await this.missing.remind();
      // Bills that repeat, such as the server's rent (§9, 2027-01-01) — same job.
      const bills = await this.bills.remind();
      const sent =
        notifications +
        lent.notifications +
        samples.notifications +
        missing.notifications +
        bills.notifications;
      // Said even when there was nothing to send: a morning with no line is a
      // morning it did not run.
      this.log.log(
        `daily check ran: ${overdueInstalments + lent.overdueInstalments} overdue instalment(s); ${sent} notification(s) sent`,
      );
    } catch (err) {
      // A scheduled job that throws takes nothing down here, but it does fill
      // the log with an unhandled rejection and tells nobody what failed.
      this.log.error(`overdue check failed: ${(err as Error).message}`);
    }
  }
}
