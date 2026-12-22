import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Columns no response may carry. `products.name_ar_search` is the Arabic
 * name's search key (§3, 2026-10-15) — bookkeeping for `contains`, not a name
 * anyone is shown. Omitted from every result, including a product included
 * under a sale line or an audit row's snapshot, so no endpoint has to
 * remember to strip it. A query that needs it selects it by name.
 */
export const HIDDEN_COLUMNS = { product: { nameArSearch: true } } as const;

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      omit: HIDDEN_COLUMNS,
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
