import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import type { Shopper } from './shop-identity';

/** Someone who never ordered is forgotten this long after they were last here (§24, a guess: as long as a visit's summary). */
export const SHOPPER_KEPT_MONTHS = 13;

/**
 * Notes who signed in and with what. A blank never wipes what is known: Apple sends no name, and not every sign-in sends an
 * email. A ticket that does not say Google or Apple (from the store's version before this) notes nothing.
 */
export async function keepShopper(
  db: Pick<Prisma.TransactionClient, 'shopShopper'>,
  { id, signIn, email, name }: Shopper,
) {
  if (!signIn) return;
  await db.shopShopper.upsert({
    where: { id },
    create: { id, signIn, email, name },
    update: { email, name, lastSeenAt: new Date() },
  });
}

/** The people who sign in to the shop (BUSINESS_LOGIC §24, 2026-12-31). */
@Injectable()
export class ShopShoppersService {
  private readonly log = new Logger(ShopShoppersService.name);

  constructor(private prisma: PrismaService) {}

  /** They are looking at their account or the checkout. Never stops the page: it is our note, not their business. */
  async seen(shopper: Shopper) {
    try {
      await keepShopper(this.prisma, shopper);
    } catch (err) {
      this.log.error(`a sign-in was not noted: ${(err as Error).message}`);
    }
  }

  /** Signed in once, never ordered, not back since. Whoever ordered stays, as their orders do. */
  async forgetOld(now = new Date()) {
    const before = new Date(now);
    before.setUTCMonth(before.getUTCMonth() - SHOPPER_KEPT_MONTHS);
    return this.prisma.$executeRaw`
      DELETE FROM shop_shoppers s
      WHERE s.last_seen_at < ${before}
        AND NOT EXISTS (SELECT 1 FROM shop_order_owners o WHERE o.shopper = s.id)`;
  }
}
