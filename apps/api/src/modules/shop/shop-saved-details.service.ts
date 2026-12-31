import { Injectable } from '@nestjs/common';

import { badRequest, unauthorized } from '../../common/api-error';
import { PrismaService } from '../../prisma/prisma.service';
import { shopSavedDetailsSchema } from '../../shared-contract/shop';
import type { Shopper } from './shop-identity';
import { ShopSettingsService, toSettings } from './shop-settings.service';
import { keepShopper } from './shop-shoppers.service';
import { parseOrRefuse } from './zod-refusal';

/**
 * The delivery details a signed-in buyer keeps in their account, so the first checkout is not typed either (BUSINESS_LOGIC
 * §24, owner 2026-12-31). One set a person, by an order's own rules. An order never changes it.
 */
@Injectable()
export class ShopSavedDetailsService {
  constructor(
    private prisma: PrismaService,
    private settings: ShopSettingsService,
  ) {}

  async save(shopper: Shopper, body: unknown) {
    const { buyer, address } = parseOrRefuse(shopSavedDetailsSchema, body);
    const { deliveryFees } = toSettings(await this.settings.row());
    if (
      !deliveryFees.some(
        (f) => f.governorate === address.governorate && f.enabled,
      )
    ) {
      throw badRequest(
        'GOVERNORATE_NOT_DELIVERED',
        `We do not deliver to ${address.governorate} yet.`,
        { governorate: address.governorate },
      );
    }
    // A ticket from the store's version before 2026-12-31 does not say Google or Apple, and there is nobody to keep it for.
    if (!shopper.signIn)
      throw unauthorized('SHOP_SESSION_EXPIRED', 'Please sign in again.');
    const details = {
      name: buyer.name,
      phone: buyer.phone,
      governorate: address.governorate,
      city: address.city,
      addressLine: address.line,
      // Every field each time: what was cleared is gone, not left from the time before.
      addressNotes: address.notes || null,
      deliveryLatitude: address.pin?.lat ?? null,
      deliveryLongitude: address.pin?.lng ?? null,
    };
    await this.prisma.$transaction(async (tx) => {
      await keepShopper(tx, shopper);
      await tx.shopSavedDetails.upsert({
        where: { shopperId: shopper.id },
        create: { shopperId: shopper.id, ...details },
        update: details,
      });
    });
  }

  /** Twice is the same as once. */
  async remove(shopper: Shopper) {
    await this.prisma.shopSavedDetails.deleteMany({
      where: { shopperId: shopper.id },
    });
  }
}
