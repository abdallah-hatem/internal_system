import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { ShopOrdersService } from './shop-orders.service';

/**
 * The clock behind a shop order's hold (BUSINESS_LOGIC §24): unpaid or
 * unconfirmed past its 24 hours, it expires and its units go back. On a host
 * with a real process the cron runs it; on serverless `GET /jobs/sweep-holds`
 * does (the same call that sweeps the portal's holds), and every read of an
 * order or of stock expires lazily as well — the deadline is the rule, the job
 * is bookkeeping.
 */
@Injectable()
export class ShopScheduler {
  private readonly log = new Logger(ShopScheduler.name);

  constructor(private orders: ShopOrdersService) {}

  @Cron(CronExpression.EVERY_30_MINUTES)
  async sweep() {
    try {
      const { expired } = await this.orders.expireLapsed();
      if (expired > 0) this.log.log(`expired ${expired} shop order(s)`);
      return { expired };
    } catch (err) {
      this.log.error(`shop order sweep failed: ${(err as Error).message}`);
      return { expired: 0 };
    }
  }
}
