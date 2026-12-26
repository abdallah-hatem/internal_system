import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../../prisma/prisma.service';
import { badRequest, isRefusal, notFound } from '../../common/api-error';
import { isUuid } from '../../common/uuid';
import {
  normaliseShopOrderNumber,
  shopConfirmAnswerSchema,
  shopConfirmOpenSchema,
  type OfficeShopOrder,
  type ShopConfirmAnswer,
  type ShopConfirmView,
} from '../../shared-contract/shop';
import { AuditService } from '../audit/audit.service';
import { storeOrigin } from './order-html';
import { confirmAskText, whatsappUrl } from './shop-messages';
import { ShopOfficeService } from './shop-office.service';
import { ShopOrdersService, type LoadedOrder } from './shop-orders.service';
import { ShopSettingsService } from './shop-settings.service';
import { parseOrRefuse } from './zod-refusal';

/**
 * A cash order confirmed by its buyer, in a private link sent to their WhatsApp (BUSINESS_LOGIC §24, owner 2026-12-25).
 *
 * The link's key stands in for the phone number: it is only ever written in the message a partner sends to that
 * number, so whoever has it received the message there. The key is made from the order's id and the shop's secret, so
 * it is stored nowhere, and it answers for one cash order only. Once the office corrects the phone it is another key
 * (owner 2026-12-27), so what was sent to the number before opens nothing.
 */
@Injectable()
export class ShopConfirmService {
  private readonly log = new Logger(ShopConfirmService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private settings: ShopSettingsService,
    private orders: ShopOrdersService,
    private office: ShopOfficeService,
    private audit: AuditService,
  ) {}

  private keyOf(o: { id: string; phoneChanges: number }): string | null {
    const secret = this.config.get<string>('SHOP_TICKET_SECRET');
    if (!secret || secret.length < 32) return null;
    // 16 letters and digits (95 bits): short enough to look like a link in a message, far too many to guess.
    return (
      createHmac('sha256', secret)
        // Never corrected: the key it always had, or every link already sent would stop working.
        .update(
          `cod-confirm|${o.id}${o.phoneChanges > 0 ? `|${o.phoneChanges}` : ''}`,
        )
        .digest('base64url')
        .replace(/[-_]/g, '')
        .slice(0, 16)
    );
  }

  // ── The office ──────────────────────────────────────────────────────

  /** The order, with the message that asks its buyer while it waits for them. */
  async detail(id: string, imageBase: string): Promise<OfficeShopOrder> {
    const order = await this.office.detail(id, imageBase);
    if (order.status !== 'AWAITING_CONFIRMATION') return order;
    return { ...order, confirmAsk: await this.ask(await this.orders.load(id)) };
  }

  private async ask(o: LoadedOrder): Promise<OfficeShopOrder['confirmAsk']> {
    const origin = storeOrigin(this.config.get<string>('STORE_ORIGIN'));
    const key = this.keyOf(o);
    if (!origin || !key) return null;
    const { brandNameEn, brandNameAr } = await this.settings.row();
    const text = confirmAskText(
      {
        number: o.number,
        locale: o.locale,
        buyerName: o.buyerName,
        total: o.total.toFixed(2),
        governorate: o.governorate,
        city: o.city,
        addressLine: o.addressLine,
        lines: o.lines.map((l) => ({ ...l.product, qty: l.qty })),
      },
      { brandEn: brandNameEn, brandAr: brandNameAr },
      // After the "#": a browser never sends that part, so the key reaches no log and no other site.
      `${origin}/${o.locale === 'en' ? 'en' : 'ar'}/confirm/${o.number}#${key}`,
    );
    return { text, url: whatsappUrl(o.buyerPhone, text) };
  }

  /** The partner sent the message. The order itself did not change, so its version does not either. */
  async asked(id: string, actorId: string, imageBase: string) {
    if (!isUuid(id)) throw notFound('shopOrder');
    const { count } = await this.prisma.shopOrder.updateMany({
      where: { id, status: 'AWAITING_CONFIRMATION' },
      data: { confirmAskedAt: new Date(), confirmAskedById: actorId },
    });
    const order = await this.detail(id, imageBase);
    if (count === 0) {
      throw badRequest(
        'SHOP_ORDER_WRONG_STATUS',
        `Order ${order.number} is ${order.status}, so its buyer is not asked to confirm it.`,
        { order: order.number, status: order.status, action: 'confirm' },
      );
    }
    await this.audit.log({
      actorUserId: actorId,
      action: 'SHOP_CONFIRM_ASKED',
      entityType: 'ShopOrder',
      entityId: id,
      afterJson: { number: order.number },
    });
    return order;
  }

  // ── The buyer ───────────────────────────────────────────────────────

  async open(number: string, body: unknown, imageBase: string) {
    const { key } = parseOrRefuse(shopConfirmOpenSchema, body);
    return this.view(await this.byKey(number, key), imageBase);
  }

  /**
   * Confirm or cancel. An order that is not waiting any more is left as it is, and the buyer is shown how it stands: a
   * second tap, a second phone, or a partner who was quicker is not an error to them. What they asked for and did not
   * get is said (`missed`), or a parcel they cancelled would still come.
   */
  async answer(number: string, body: unknown, imageBase: string) {
    const { key, answer, address } = parseOrRefuse(
      shopConfirmAnswerSchema,
      body,
    );
    const asked = { answer, address };
    const confirming = answer === 'CONFIRM';
    let done = false;
    let now = await this.byKey(number, key);
    // Twice: a partner correcting the address meanwhile leaves it waiting, and the buyer's answer still stands.
    for (let tries = 0; tries < 2 && !done; tries++) {
      if (now.status !== 'AWAITING_CONFIRMATION') break;
      try {
        if (confirming) await this.office.confirmByBuyer(now, address);
        else await this.office.cancelByBuyer(now);
        done = true;
      } catch (err) {
        if (isRefusal(err, 'NOT_ENOUGH_STOCK'))
          throw await this.soldOut(now, err);
        const overtaken =
          isRefusal(err, 'STALE_VERSION') ||
          isRefusal(err, 'SHOP_ORDER_WRONG_STATUS');
        if (!overtaken) throw this.inPublicWords(now, err);
      }
      // By the key again, not by the id: the phone may have been corrected, and this link is then somebody else's.
      now = await this.byKey(number, key);
    }
    if (done) {
      await this.orders.tellPartners(
        confirming
          ? 'SHOP_ORDER_CONFIRMED_BY_BUYER'
          : 'SHOP_ORDER_CANCELLED_BY_BUYER',
        now,
      );
    }
    return this.view(now, imageBase, missed(now, asked));
  }

  /** The order this key was made for. A wrong key and a number that does not exist get the same answer. */
  private async byKey(number: string, key: string): Promise<LoadedOrder> {
    const found = await this.prisma.shopOrder.findUnique({
      where: { number: normaliseShopOrderNumber(String(number ?? '')) },
      select: { id: true, paymentMethod: true, phoneChanges: true },
    });
    const right = found && this.keyOf(found);
    if (
      !right ||
      found.paymentMethod !== 'COD' ||
      !timingSafeEqual(Buffer.from(key), Buffer.from(right))
    ) {
      throw notFound('shopOrder');
    }
    return this.orders.load(found.id);
  }

  private view(
    o: LoadedOrder,
    imageBase: string,
    lost: ShopConfirmView['missed'] = null,
  ): ShopConfirmView {
    return {
      missed: lost,
      order: this.orders.presentPublic(o, imageBase),
      // Once answered the link has done its work: it says how the order stands, not where its buyer lives.
      delivery:
        o.status === 'AWAITING_CONFIRMATION'
          ? { phone: o.buyerPhone, line: o.addressLine, notes: o.addressNotes }
          : null,
    };
  }

  /**
   * It sold after the 20 minutes and before they pressed. The office's refusal counts what is left, which the shop never
   * says; and the partners hear of it, once however often the buyer tries.
   */
  private async soldOut(o: LoadedOrder, err: unknown) {
    const { params } = (err as HttpException).getResponse() as {
      params?: { product?: string };
    };
    const product = params?.product ?? '';
    const told = await this.prisma.notification.count({
      where: {
        eventType: 'SHOP_ORDER_CONFIRM_SOLD_OUT',
        payloadJson: { path: ['shopOrderId'], equals: o.id },
      },
    });
    if (told === 0) {
      await this.orders.tellPartners('SHOP_ORDER_CONFIRM_SOLD_OUT', o, {
        product,
      });
    }
    return badRequest(
      'SHOP_CONFIRM_SOLD_OUT',
      `${product} sold out before order ${o.number} was confirmed.`,
      { product },
    );
  }

  /** Any other refusal is written for the office. The buyer is told to write to us, and the log keeps the reason. */
  private inPublicWords(o: LoadedOrder, err: unknown): unknown {
    if (!(err instanceof HttpException)) return err;
    this.log.warn(`${o.number} not confirmed by its buyer: ${err.message}`);
    return badRequest(
      'SHOP_CONFIRM_FAILED',
      'This order could not be confirmed here. Write to us on WhatsApp.',
    );
  }
}

/** Compared with how the order stands, so the same answer sent twice has lost nothing. */
function missed(
  o: LoadedOrder,
  { answer, address }: Pick<ShopConfirmAnswer, 'answer' | 'address'>,
): ShopConfirmView['missed'] {
  if (o.status === 'CANCELLED') return null;
  if (answer === 'CANCEL') return 'CANCEL';
  const kept =
    !address ||
    (address.city === o.city &&
      address.line === o.addressLine &&
      (address.notes || null) === o.addressNotes);
  return kept ? null : 'ADDRESS';
}
