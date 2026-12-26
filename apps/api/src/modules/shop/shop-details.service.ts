import { Injectable } from '@nestjs/common';

import { notFound } from '../../common/api-error';
import { isUuid } from '../../common/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import {
  shopDetailsSchema,
  type OfficeShopDetailsResult,
  type ShopChangedDetails,
} from '../../shared-contract/shop';
import { AuditService } from '../audit/audit.service';
import { ShopConfirmService } from './shop-confirm.service';
import { correctCustomer } from './shop-customer';
import { lockShopOrder } from './shop-order-row';
import { detailsOpen, pinAfter } from './shop-order-status';
import { parseOrRefuse } from './zod-refusal';

/** Under the name the change log already has a word for. */
const forAudit = ({ line, ...rest }: ShopChangedDetails) => ({
  ...rest,
  ...(line !== undefined && { address: line }),
});

/**
 * The buyer's name, phone and address, corrected by the office before the
 * parcel leaves (BUSINESS_LOGIC §24, owner 2026-12-27).
 *
 * The phone is half of what opens an order, so correcting it closes the order
 * to the number before: its page, and the private link sent there. Nobody is
 * messaged; a cash order's buyer is asked to confirm again, on the new number.
 */
@Injectable()
export class ShopDetailsService {
  constructor(
    private prisma: PrismaService,
    private asking: ShopConfirmService,
    private audit: AuditService,
  ) {}

  async edit(
    id: string,
    body: unknown,
    actorId: string,
    imageBase: string,
  ): Promise<OfficeShopDetailsResult> {
    const { version, notes, ...sent } = parseOrRefuse(shopDetailsSchema, body);
    if (!isUuid(id)) throw notFound('shopOrder');
    const to = { ...sent, notes: notes || null };
    const done = await this.prisma.$transaction(async (tx) => {
      const o = await lockShopOrder(tx, id);
      detailsOpen(o, version);
      const was = {
        name: o.buyerName,
        phone: o.buyerPhone,
        city: o.city,
        line: o.addressLine,
        notes: o.addressNotes,
      };
      const changed = (Object.keys(was) as (keyof typeof was)[]).filter(
        (k) => was[k] !== to[k],
      );
      if (changed.length === 0) return null;
      const only = (from: typeof was): ShopChangedDetails =>
        Object.fromEntries(changed.map((k) => [k, from[k]]));
      const phone = changed.includes('phone');
      await tx.shopOrder.update({
        where: { id },
        data: {
          buyerName: to.name,
          buyerPhone: to.phone,
          city: to.city,
          addressLine: to.line,
          addressNotes: to.notes,
          ...pinAfter(o, to),
          ...(phone && {
            phoneChanges: { increment: 1 },
            // Asked on the number before. The one on it now has been asked nothing.
            confirmAskedAt: null,
            confirmAskedById: null,
          }),
          version: { increment: 1 },
          events: {
            create: {
              status: o.status,
              byUserId: actorId,
              changedFrom: only(was),
            },
          },
        },
      });
      const customer = await correctCustomer(tx, o, {
        ...(changed.includes('name') && { name: to.name }),
        ...(phone && { phone: to.phone }),
      });
      return { number: o.number, was: only(was), now: only(to), customer };
    });
    if (done) {
      await this.audit.log({
        actorUserId: actorId,
        action: 'SHOP_DETAILS_CHANGED',
        entityType: 'ShopOrder',
        entityId: id,
        beforeJson: forAudit(done.was),
        afterJson: {
          number: done.number,
          ...forAudit(done.now),
          ...(done.customer?.outcome === 'CORRECTED' && {
            customerId: done.customer.id,
          }),
        },
      });
    }
    return {
      order: await this.asking.detail(id, imageBase),
      customer: done?.customer ?? null,
    };
  }
}
