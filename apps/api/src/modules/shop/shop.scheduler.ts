import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { ShopFollowUpService } from './shop-follow-up.service';
import { ShopOrdersService } from './shop-orders.service';
import { ShopShoppersService } from './shop-shoppers.service';
import { ShopVisitsService } from './shop-visits.service';

/**
 * The clock behind a shop order (BUSINESS_LOGIC §24): an InstaPay order with no
 * proof 20 minutes after placing expires and its units go back; a cash order's
 * units go back and it waits for the buyer's yes, for a week at most. Then the
 * partners are reminded of the orders that wait for them.
 *
 * On a host with a real process the cron runs it; on serverless
 * `GET /jobs/sweep-holds` does (the same call that sweeps the portal's holds),
 * and every read of an order or of stock expires lazily as well — the deadline
 * is the rule, the job is bookkeeping.
 */
@Injectable()
export class ShopScheduler {
  private readonly log = new Logger(ShopScheduler.name);

  constructor(
    private orders: ShopOrdersService,
    private followUp: ShopFollowUpService,
    private visits: ShopVisitsService,
    private shoppers: ShopShoppersService,
  ) {}

  // Every 5 minutes: a 20-minute hold marked half an hour late reads stale in
  // the office list, though stock never counted it past its deadline.
  @Cron(CronExpression.EVERY_5_MINUTES)
  async sweep() {
    const { expired, released } = await this.step(
      () => this.orders.expireLapsed(),
      { expired: 0, released: 0 },
    );
    // Ended first, so nobody is reminded of an order that is over.
    const cancelled = await this.step(
      () => this.followUp.cancelUnanswered(),
      0,
    );
    const reminded = await this.step(() => this.followUp.remind(), 0);
    if (expired > 0) this.log.log(`expired ${expired} shop order(s)`);
    if (released > 0)
      this.log.log(`released ${released} lapsed cash-order hold(s)`);
    if (cancelled > 0)
      this.log.log(`cancelled ${cancelled} unconfirmed cash order(s)`);
    if (reminded > 0) this.log.log(`sent ${reminded} shop reminder(s)`);
    return { expired, released, cancelled, reminded };
  }

  /** One of them failing does not stop the others. */
  private async step<T>(work: () => Promise<T>, none: T): Promise<T> {
    try {
      return await work();
    } catch (err) {
      this.log.error(`shop order sweep failed: ${(err as Error).message}`);
      return none;
    }
  }

  /**
   * The store's statistics past the time they are kept (§25), with the other daily checks and by hand with
   * `GET /jobs/overdue-payments`.
   */
  @Cron('0 5 * * *')
  async forgetOldVisits() {
    try {
      const removed = await this.visits.forgetOld();
      if (removed.events + removed.visits > 0) {
        this.log.log(
          `store stats: removed ${removed.events} event(s) and ${removed.visits} visit(s) past their time`,
        );
      }
      return removed;
    } catch (err) {
      this.log.error(`store stats clean-up failed: ${(err as Error).message}`);
      return { events: 0, visits: 0 };
    }
  }

  /** Who signed in once, never ordered and did not come back (§24), every morning. */
  @Cron('0 5 * * *')
  async forgetOldShoppers() {
    const removed = await this.step(() => this.shoppers.forgetOld(), 0);
    if (removed > 0)
      this.log.log(`forgot ${removed} sign-in(s) that never ordered`);
    return removed;
  }
}
