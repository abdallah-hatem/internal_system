import { BUSINESS_TIMEZONE } from '../../common/dates';
import {
  EGYPT_GOVERNORATES,
  SHOP_CONFIRM_DAYS,
  type PublicShopOrder,
  type ShopOrderStatus,
  type ShopPaymentMethod,
} from '../../shared-contract/shop';

/**
 * What the buyer is told when their order changes (BUSINESS_LOGIC §24, plan
 * §5a). One message per status, in the order's language — the same words go in
 * the email and in the WhatsApp text the office sends with one tap.
 *
 * Pure: no Nest, no Prisma, so the tests read it directly.
 */

export type ShopLocale = 'ar' | 'en';

export interface MessageOrder {
  number: string;
  status: ShopOrderStatus;
  paymentMethod: ShopPaymentMethod;
  locale: string;
  buyerName: string;
  buyerPhone: string;
  total: string;
  reason: string | null;
  /** While AWAITING_PAYMENT: the time to pay runs out then. */
  payBy?: Date | null;
  /** The transfer's picture came after the time to pay ran out (§24, 2026-12-24). */
  paidLate?: boolean;
  /** While CANCELLED: what happened to their transfer (`shop-cancel-money.ts`). */
  cancelMoney?: PublicShopOrder['cancelMoney'];
  /** While RETURNED: the fee, when the courier took it at the door. */
  refusedFeeEgp?: string | null;
  /** While RETURNED: refused at the door, lost by the courier, or brought back. */
  returnedAs?: PublicShopOrder['returnedAs'];
  /** What this step brought back, and the money sent back for it. On a DELIVERED order: part of it. */
  cameBack?: PublicShopOrder['cameBack'];
}

export interface MessageContext {
  /** Null when no InstaPay address is set. */
  instapay: { address: string; accountName: string } | null;
  brandEn: string;
  brandAr: string;
}

/** Why the clock cancelled a cash order, as the buyer reads it. The office reads the same words. */
export const notConfirmedReason = (locale: string): string =>
  locale === 'en'
    ? `It was not confirmed within ${SHOP_CONFIRM_DAYS} days.`
    : `لم يتم تأكيده خلال ${SHOP_CONFIRM_DAYS} أيام.`;

const localeOf = (o: { locale: string }): ShopLocale =>
  o.locale === 'en' ? 'en' : 'ar';

function money(value: string, locale: ShopLocale): string {
  const n = Number(value);
  const text = n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return locale === 'ar' ? `${text} جنيه` : `${text} EGP`;
}

/** A day and time in Cairo with Latin digits, as the order page writes it. */
function cairoTime(at: Date, locale: ShopLocale): string {
  return new Intl.DateTimeFormat(
    locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB',
    {
      timeZone: BUSINESS_TIMEZONE,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    },
  ).format(at);
}

/** What came back, and what was sent back for it (§24, 2026-12-27): the same words for part of an order and for all of it. */
function cameBackText(order: MessageOrder, l: ShopLocale): string {
  const n = order.number;
  const back = order.cameBack;
  const paid = !!back && Number(back.sentBackEgp) > 0;
  const lost = order.returnedAs === 'LOST';
  const items = (back?.lines ?? [])
    .map((i) => `${(l === 'ar' && i.nameAr) || i.name} × ${i.qty}`)
    .join(l === 'ar' ? '، ' : ', ');
  if (l === 'ar') {
    const what = lost
      ? `فقدت شركة الشحن طلبك ${n}، ولن يصل إليك.`
      : items
        ? `عاد إلينا من طلبك ${n}: ${items}.`
        : `عاد إلينا طلبك ${n}.`;
    if (paid) {
      return `${what} أعدنا إليك ${money(back.sentBackEgp, l)}${back.feeSentBack ? '، شاملةً رسوم التوصيل' : ''}.`;
    }
    return lost ? `${what} لا يلزمك دفع أي مبلغ.` : what;
  }
  const what = lost
    ? `The courier lost your order ${n}, so it will not reach you.`
    : items
      ? `Returned from your order ${n}: ${items}.`
      : `Your order ${n} has come back to us.`;
  if (paid) {
    return `${what} We sent ${money(back.sentBackEgp, l)} back to you${back.feeSentBack ? ', the delivery fee included' : ''}.`;
  }
  return lost ? `${what} You have nothing to pay.` : what;
}

/** Every order status must have a buyer notification. */
export function buyerMessage(
  order: MessageOrder,
  ctx: MessageContext,
): { subject: string; text: string } {
  const l = localeOf(order);
  const total = money(order.total, l);
  const n = order.number;
  const brand = l === 'ar' ? ctx.brandAr : ctx.brandEn;
  const hi =
    l === 'ar' ? `مرحبًا ${order.buyerName}،` : `Hi ${order.buyerName},`;
  const reason = order.reason ?? '';
  // Read later than it was sent, a "20 minutes" says nothing: the time does.
  const by = order.payBy
    ? l === 'ar'
      ? ` قبل ${cairoTime(order.payBy, l)}`
      : ` before ${cairoTime(order.payBy, l)}`
    : '';

  const lines = ((): [string, string] => {
    switch (order.status) {
      case 'AWAITING_PAYMENT': {
        const pay = ctx.instapay
          ? l === 'ar'
            ? `ادفع ${total}${by} عبر إنستاباي إلى ${ctx.instapay.address} (${ctx.instapay.accountName})، واكتب رقم الطلب ${n} في ملاحظة التحويل، ثم ارفع صورة التحويل من صفحة الطلب.`
            : `Pay ${total}${by} by InstaPay to ${ctx.instapay.address} (${ctx.instapay.accountName}), write ${n} in the transfer's note, then upload the screenshot on the order page.`
          : '';
        // Sent again after "payment not found", with the office's reason.
        const again = reason
          ? l === 'ar'
            ? `لم نجد تحويلك: ${reason}. راجع التحويل وارفع الإيصال الصحيح${by}. لا تدفع مرة أخرى إذا تم التحويل.`
            : `We could not find your transfer: ${reason}. Check your transfer and upload the correct receipt${by}. If you already paid, do not pay again.`
          : '';
        return l === 'ar'
          ? [
              `طلبك ${n} في انتظار الدفع`,
              again || pay || `طلبك ${n} في انتظار الدفع.`,
            ]
          : [
              `Your order ${n} — awaiting payment`,
              again || pay || `Your order ${n} is awaiting payment.`,
            ];
      }
      case 'AWAITING_CONFIRMATION':
        return l === 'ar'
          ? [
              `استلمنا طلبك ${n}`,
              `استلمنا طلبك ${n} بإجمالي ${total} (الدفع عند الاستلام). سنرسل إليك رسالة على واتساب لتأكيده: افتح الرابط فيها واضغط «تأكيد الطلب».`,
            ]
          : [
              `We received your order ${n}`,
              `We received your order ${n} for ${total} (cash on delivery). We will send you a WhatsApp message to confirm it: open the link in it and press Confirm order.`,
            ];
      case 'PAYMENT_SUBMITTED':
        if (order.paidLate) {
          return l === 'ar'
            ? [
                `استلمنا صورة التحويل للطلب ${n}`,
                `استلمنا صورة التحويل للطلب ${n} بعد انتهاء مهلة الدفع. نراجع وصول المبلغ الآن وسنبلغك بالنتيجة. لا تدفع مرة أخرى.`,
              ]
            : [
                `We got your payment proof for ${n}`,
                `We received the transfer screenshot for ${n} after the time to pay ran out. We are checking the money has arrived and will let you know. Do not pay again.`,
              ];
        }
        return l === 'ar'
          ? [
              `استلمنا صورة التحويل للطلب ${n}`,
              `استلمنا صورة التحويل للطلب ${n}. سنتأكد من وصول المبلغ ونبلغك.`,
            ]
          : [
              `We got your payment proof for ${n}`,
              `We received the transfer screenshot for ${n}. We will check the money has arrived and let you know.`,
            ];
      case 'PAID':
        return l === 'ar'
          ? [
              `وصلنا المبلغ للطلب ${n}`,
              `وصلنا مبلغ ${total} للطلب ${n}، ونجهّز طلبك الآن.`,
            ]
          : [
              `Payment received for ${n}`,
              `We received ${total} for order ${n}. We are preparing it now.`,
            ];
      case 'CONFIRMED':
        return l === 'ar'
          ? [
              `تم تأكيد طلبك ${n}`,
              `تم تأكيد طلبك ${n}، ونجهّزه الآن. تدفع ${total} عند الاستلام.`,
            ]
          : [
              `Your order ${n} is confirmed`,
              `Your order ${n} is confirmed and being prepared. You pay ${total} on delivery.`,
            ];
      case 'SHIPPED':
        return l === 'ar'
          ? [`تم شحن طلبك ${n}`, `طلبك ${n} في الطريق إليك.`]
          : [`Your order ${n} has shipped`, `Your order ${n} is on its way.`];
      case 'DELIVERED':
        if (order.cameBack) {
          return [
            l === 'ar'
              ? `عاد إلينا جزء من طلبك ${n}`
              : `Part of your order ${n} came back`,
            cameBackText(order, l),
          ];
        }
        return l === 'ar'
          ? [
              `تم توصيل طلبك ${n}`,
              `تم توصيل طلبك ${n}. شكرًا لشرائك من ${brand}.`,
            ]
          : [
              `Your order ${n} was delivered`,
              `Your order ${n} was delivered. Thank you for buying from ${brand}.`,
            ];
      case 'RETURNED': {
        if (order.returnedAs === 'LOST' || order.returnedAs === 'RETURNED') {
          const lost = order.returnedAs === 'LOST';
          return [
            l === 'ar'
              ? lost
                ? `فُقد طلبك ${n} أثناء الشحن`
                : `عاد إلينا طلبك ${n}`
              : lost
                ? `Your order ${n} was lost on the way`
                : `Your order ${n} came back`,
            cameBackText(order, l),
          ];
        }
        const fee = order.refusedFeeEgp ? money(order.refusedFeeEgp, l) : null;
        return l === 'ar'
          ? [
              `عاد إلينا طلبك ${n}`,
              `لم يُستلَم طلبك ${n} وعاد إلينا.${fee ? ` دفعت رسوم التوصيل فقط: ${fee}.` : ''}`,
            ]
          : [
              `Your order ${n} came back`,
              `Your order ${n} was not accepted on delivery and has come back to us.${fee ? ` You paid only the delivery fee: ${fee}.` : ''}`,
            ];
      }
      case 'CANCELLED': {
        // Their money, on its own line: the reason is the office's words, with
        // or without a full stop.
        const about = {
          REFUNDED: {
            ar: `أعدنا إليك ${total} عبر إنستاباي.`,
            en: `We sent ${total} back to you by InstaPay.`,
          },
          SENT_BACK: {
            ar: 'أعدنا إليك المبلغ الذي حوّلته عبر إنستاباي.',
            en: 'We sent the money you transferred back to you by InstaPay.',
          },
          IF_SENT: {
            ar: `إذا كنت قد حوّلت المبلغ، فأرسل لنا رقم الطلب ${n} على واتساب وسنعيده إليك.`,
            en: `If you already transferred, send us the order number ${n} on WhatsApp and we will send your money back.`,
          },
        };
        const money = order.cancelMoney
          ? `\n${about[order.cancelMoney][l]}`
          : '';
        return l === 'ar'
          ? [
              `تم إلغاء طلبك ${n}`,
              `تم إلغاء طلبك ${n}${reason ? `: ${reason}` : '.'}${money}`,
            ]
          : [
              `Your order ${n} was cancelled`,
              `Your order ${n} was cancelled${reason ? `: ${reason}` : '.'}${money}`,
            ];
      }
      case 'EXPIRED': {
        // A cash order is not expired by the clock any more; those that were
        // had no transfer to speak of.
        if (order.paymentMethod === 'COD') {
          return l === 'ar'
            ? [
                `انتهت مهلة طلبك ${n}`,
                `انتهت مهلة طلبك ${n} قبل تأكيده، فأُلغي الطلب. يمكنك الطلب من جديد في أي وقت.`,
              ]
            : [
                `Your order ${n} expired`,
                `Your order ${n} expired before it was confirmed, so it was cancelled. You can order again any time.`,
              ];
        }
        // With a reason, the office looked for the money and did not find it.
        const notFound = reason
          ? l === 'ar'
            ? `لم نجد تحويلك للطلب ${n}: ${reason}.\n`
            : `We could not find your transfer for ${n}: ${reason}.\n`
          : '';
        return l === 'ar'
          ? [
              `انتهت مهلة الدفع للطلب ${n}`,
              `${notFound}انتهت مهلة الدفع للطلب ${n}، فأُلغي الطلب. إذا كنت قد حوّلت المبلغ فلا تدفع مرة أخرى: أرسل صورة التحويل من صفحة الطلب، أو أرسل لنا رقم الطلب على واتساب. وإذا لم تدفع، يمكنك الطلب من جديد في أي وقت.`,
            ]
          : [
              `The time to pay for ${n} ran out`,
              `${notFound}The time to pay for order ${n} ran out, so it was cancelled. If you already transferred, do not pay again: send the picture of the transfer on the order page, or send us the order number on WhatsApp. If you did not pay, you can order again any time.`,
            ];
      }
    }
  })();
  const sign = `— ${brand}`;
  return { subject: lines[0], text: `${hi}\n${lines[1]}\n${sign}` };
}

/**
 * What a stranger typed at checkout, said from the shop's own number: on one line, and with nothing WhatsApp would make
 * a link or a heading of. An address that says "to confirm, open evil.com" must not look like ours.
 */
const typed = (s: string) =>
  s
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[*_~`]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/:\/\//g, ': //')
    .replace(/([\p{L}\p{N}-])\.(?=\p{L})/gu, '$1. ')
    .trim();

/** A long order is not read out in full: WhatsApp's links have a limit, and the page behind this one lists it all. */
const LINES_SAID = 6;

/**
 * The message that asks a cash order's buyer to confirm (§24, owner 2026-12-25), with their private link. The link
 * stands on a line of its own, so nothing in an Arabic sentence can stick to it, and it is the only one: WhatsApp draws
 * the picture of the first link it finds. `*bold*` and `_italic_` are WhatsApp's own.
 */
export function confirmAskText(
  order: Pick<MessageOrder, 'number' | 'locale' | 'buyerName' | 'total'> & {
    governorate: string;
    city: string;
    addressLine: string;
    lines: readonly { name: string; nameAr: string | null; qty: number }[];
  },
  brand: { brandEn: string; brandAr: string },
  link: string,
): string {
  const l = localeOf(order);
  const ar = l === 'ar';
  const gov = EGYPT_GOVERNORATES.find((g) => g.code === order.governorate);
  const place = [
    (ar ? gov?.ar : gov?.en) ?? order.governorate,
    typed(order.city),
    typed(order.addressLine),
  ].join(ar ? '، ' : ', ');
  // WhatsApp sets each line by its first letter: one that starts in Latin letters is told it is Arabic.
  const rtl = ar ? '\u200f' : '';
  const items = order.lines
    .slice(0, LINES_SAID)
    .map((i) => `${rtl}• ${(ar && i.nameAr) || i.name} × ${i.qty}`);
  const more = order.lines.length - LINES_SAID;
  if (more > 0) items.push(ar ? `• وغيرها (${more})` : `• and ${more} more`);
  const total = money(order.total, l);
  return (
    ar
      ? [
          `${rtl}*${brand.brandAr}* 🏍️`,
          '',
          `مرحبًا ${typed(order.buyerName)}، طلبك في انتظار تأكيدك.`,
          '',
          `🧾 *طلب رقم ${order.number}*`,
          ...items,
          '',
          `💵 *${total}* نقدًا عند الاستلام`,
          `📍 ${place}`,
          '',
          '✅ *اضغط على الرابط لتأكيد الطلب:*',
          link,
          '',
          '_يمكنك من الرابط نفسه تصحيح العنوان أو إلغاء الطلب._',
        ]
      : [
          `*${brand.brandEn}* 🏍️`,
          '',
          `Hi ${typed(order.buyerName)}, your order is waiting for you to confirm it.`,
          '',
          `🧾 *Order ${order.number}*`,
          ...items,
          '',
          `💵 *${total}* in cash on delivery`,
          `📍 ${place}`,
          '',
          '✅ *Press the link to confirm your order:*',
          link,
          '',
          '_You can also correct the address or cancel the order there._',
        ]
  ).join('\n');
}

/**
 * WhatsApp opened on the buyer with the text already written: the partner only presses send. Not `wa.me`, which leads to
 * the same place but turns every emoji into "�" on the way (checked 2026-12-25); phones open the app from either.
 */
export function whatsappUrl(buyerPhone: string, text: string): string {
  // 01XXXXXXXXX → 201XXXXXXXXX
  const intl = `20${buyerPhone.replace(/^0/, '')}`;
  return `https://api.whatsapp.com/send?phone=${intl}&text=${encodeURIComponent(text)}`;
}
