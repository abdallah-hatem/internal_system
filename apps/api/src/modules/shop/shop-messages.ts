import type {
  ShopOrderStatus,
  ShopPaymentMethod,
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
}

export interface MessageContext {
  /** Null when no InstaPay address is set. */
  instapay: { address: string; accountName: string } | null;
  brandEn: string;
  brandAr: string;
}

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

/** The body for this status. Statuses the buyer is not told about return null. */
export function buyerMessage(
  order: MessageOrder,
  ctx: MessageContext,
): { subject: string; text: string } | null {
  const l = localeOf(order);
  const total = money(order.total, l);
  const n = order.number;
  const brand = l === 'ar' ? ctx.brandAr : ctx.brandEn;
  const hi =
    l === 'ar' ? `أهلاً ${order.buyerName}،` : `Hi ${order.buyerName},`;
  const reason = order.reason ?? '';

  const lines = ((): [string, string] | null => {
    switch (order.status) {
      case 'AWAITING_PAYMENT': {
        const pay = ctx.instapay
          ? l === 'ar'
            ? `ادفع ${total} عن طريق InstaPay إلى ${ctx.instapay.address} (${ctx.instapay.accountName}) واكتب رقم الطلب ${n} في ملاحظة التحويل، ثم ارفع صورة التحويل من صفحة الطلب.`
            : `Pay ${total} by InstaPay to ${ctx.instapay.address} (${ctx.instapay.accountName}), write ${n} in the transfer's note, then upload the screenshot on the order page.`
          : '';
        // Sent again after "payment not found", with the office's reason.
        const again = reason
          ? l === 'ar'
            ? `لم نجد التحويل: ${reason}. `
            : `We could not find your transfer: ${reason}. `
          : '';
        return l === 'ar'
          ? [
              `طلبك ${n} — في انتظار الدفع`,
              `${again}${pay}`.trim() || `طلبك ${n} في انتظار الدفع.`,
            ]
          : [
              `Your order ${n} — awaiting payment`,
              `${again}${pay}`.trim() || `Your order ${n} is awaiting payment.`,
            ];
      }
      case 'AWAITING_CONFIRMATION':
        return l === 'ar'
          ? [
              `استلمنا طلبك ${n}`,
              `استلمنا طلبك ${n} بإجمالي ${total} (الدفع عند الاستلام). سنتصل بك قريباً لتأكيده.`,
            ]
          : [
              `We received your order ${n}`,
              `We received your order ${n} for ${total} (cash on delivery). We will call you shortly to confirm it.`,
            ];
      case 'PAYMENT_SUBMITTED':
        return l === 'ar'
          ? [
              `استلمنا صورة التحويل للطلب ${n}`,
              `استلمنا صورة التحويل للطلب ${n}. سنراجع وصول المبلغ ونبلغك.`,
            ]
          : [
              `We got your payment proof for ${n}`,
              `We received the transfer screenshot for ${n}. We will check the money has arrived and let you know.`,
            ];
      case 'PAID':
        return l === 'ar'
          ? [
              `تم استلام الدفع للطلب ${n}`,
              `وصلنا مبلغ ${total} للطلب ${n}. نجهز طلبك الآن.`,
            ]
          : [
              `Payment received for ${n}`,
              `We received ${total} for order ${n}. We are preparing it now.`,
            ];
      case 'CONFIRMED':
        return l === 'ar'
          ? [
              `تم تأكيد طلبك ${n}`,
              `تم تأكيد طلبك ${n}. نجهزه الآن، والدفع ${total} عند الاستلام.`,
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
        return l === 'ar'
          ? [
              `تم توصيل طلبك ${n}`,
              `تم توصيل طلبك ${n}. شكراً لشرائك من ${brand}.`,
            ]
          : [
              `Your order ${n} was delivered`,
              `Your order ${n} was delivered. Thank you for buying from ${brand}.`,
            ];
      case 'RETURNED':
        return l === 'ar'
          ? [`تم إرجاع طلبك ${n}`, `لم يتم استلام طلبك ${n} وعاد إلينا.`]
          : [
              `Your order ${n} came back`,
              `Your order ${n} was not accepted on delivery and has come back to us.`,
            ];
      case 'CANCELLED':
        return l === 'ar'
          ? [
              `تم إلغاء طلبك ${n}`,
              `تم إلغاء طلبك ${n}${reason ? `: ${reason}` : '.'}`,
            ]
          : [
              `Your order ${n} was cancelled`,
              `Your order ${n} was cancelled${reason ? `: ${reason}` : '.'}`,
            ];
      case 'EXPIRED':
        return l === 'ar'
          ? [
              `انتهت مهلة طلبك ${n}`,
              `انتهت مهلة طلبك ${n} قبل الدفع أو التأكيد، فأعدنا المنتجات للمخزون. يمكنك الطلب من جديد في أي وقت.`,
            ]
          : [
              `Your order ${n} expired`,
              `Your order ${n} expired before it was paid or confirmed, so its items went back on sale. You can order again any time.`,
            ];
      default:
        return null;
    }
  })();
  if (!lines) return null;
  const sign = l === 'ar' ? `— ${brand}` : `— ${brand}`;
  return { subject: lines[0], text: `${hi}\n${lines[1]}\n${sign}` };
}

/** `https://wa.me/20…` with the text already written: the partner only presses send. */
export function whatsappUrl(buyerPhone: string, text: string): string {
  // 01XXXXXXXXX → 201XXXXXXXXX
  const intl = `20${buyerPhone.replace(/^0/, '')}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}
