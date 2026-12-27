import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { ShopFollowUpService } from './shop-follow-up.service';
import { ShopOrdersService } from './shop-orders.service';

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
}
