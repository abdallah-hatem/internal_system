import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { ShopOrdersService } from './shop-orders.service';

/**
 * The clock behind a shop order's hold (BUSINESS_LOGIC §24): an InstaPay
 * order with no proof 20 minutes after placing expires and its units go back;
 * a cash order's units go back and it waits for the buyer's yes. On a host
 * with a real process the cron runs it; on serverless `GET /jobs/sweep-holds`
 * does (the same call that sweeps the portal's holds), and every read of an
 * order or of stock expires lazily as well — the deadline is the rule, the job
 * is bookkeeping.
 */
@Injectable()
export class ShopScheduler {
  private readonly log = new Logger(ShopScheduler.name);

  constructor(private orders: ShopOrdersService) {}

  // Every 5 minutes: a 20-minute hold marked half an hour late reads stale in
  // the office list, though stock never counted it past its deadline.
  @Cron(CronExpression.EVERY_5_MINUTES)
  async sweep() {
    try {
      const { expired, released } = await this.orders.expireLapsed();
      if (expired > 0) this.log.log(`expired ${expired} shop order(s)`);
      if (released > 0)
        this.log.log(`released ${released} lapsed cash-order hold(s)`);
      return { expired, released };
    } catch (err) {
      this.log.error(`shop order sweep failed: ${(err as Error).message}`);
      return { expired: 0, released: 0 };
    }
  }
}
