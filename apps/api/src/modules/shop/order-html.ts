import type {
  PublicShopOrder,
  ShopOrderStatus,
} from '../../shared-contract/shop';

export type Receipt = Pick<
  PublicShopOrder,
  | 'number'
  | 'status'
  | 'paymentMethod'
  | 'lines'
  | 'deliveryFeeEgp'
  | 'totalEgp'
  | 'reason'
  | 'returnedAs'
> & {
  locale: string;
  /** This email is about part of a delivered order coming back (§24, 2026-12-27). */
  partReturn?: boolean;
};

const headings: Record<ShopOrderStatus, [string, string, number]> = {
  AWAITING_PAYMENT: ['Complete your payment', 'أكمل الدفع', 1],
  PAYMENT_SUBMITTED: ['We have your receipt', 'استلمنا الإيصال', 1],
  PAID: ['Payment received', 'استلمنا المبلغ', 2],
  AWAITING_CONFIRMATION: ['We have your order', 'استلمنا طلبك', 1],
  CONFIRMED: ['Order confirmed', 'تم تأكيد الطلب', 2],
  SHIPPED: ['Your order is on the way', 'طلبك في الطريق', 3],
  DELIVERED: ['Order delivered', 'تم تسليم طلبك', 4],
  RETURNED: ['Order returned', 'عاد إلينا طلبك', 0],
  CANCELLED: ['Order cancelled', 'أُلغي طلبك', 0],
  EXPIRED: ['Order expired', 'انتهت مهلة الطلب', 0],
};
/** The heading of the email: the order's status, except where that says the wrong thing. */
function headingOf(order: Receipt): [string, string] {
  if (order.partReturn) {
    return ['Part of your order came back', 'عاد إلينا جزء من طلبك'];
  }
  if (order.returnedAs === 'LOST') {
    return ['Order lost on the way', 'فُقد طلبك أثناء الشحن'];
  }
  const [en, ar] = headings[order.status];
  return [en, ar];
}
const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/** The shop's own address (`STORE_ORIGIN`): HTTPS, or this machine. Empty when it is neither. */
export function storeOrigin(site: string | undefined): string {
  if (!site) return '';
  try {
    const url = new URL(site);
    const local =
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(url.hostname);
    return url.protocol === 'https:' || local ? url.origin : '';
  } catch {
    return '';
  }
}

function trackingLink(
  site: string | undefined,
  locale: string,
  number: string,
) {
  const origin = storeOrigin(site);
  return origin
    ? escapeHtml(`${origin}/${locale}/order/${encodeURIComponent(number)}`)
    : '';
}

export function orderText(order: Receipt, message: string, site?: string) {
  const ar = order.locale !== 'en';
  const currency = ar ? 'جنيه' : 'EGP';
  const link = trackingLink(site, ar ? 'ar' : 'en', order.number);
  return [
    message,
    '',
    ...order.lines.map(
      (item) =>
        `${ar && item.nameAr ? item.nameAr : item.name} × ${item.qty} — ${item.lineTotalEgp} ${currency}`,
    ),
    `${ar ? 'التوصيل' : 'Delivery'} — ${order.deliveryFeeEgp} ${currency}`,
    `${ar ? 'إجمالي الطلب' : 'Order total'} — ${order.totalEgp} ${currency}`,
    ...(link ? ['', link] : []),
    '',
    ar
      ? 'لديك سؤال عن طلبك؟ رد على هذه الرسالة للتواصل مع S&F موتو.'
      : 'Questions about this order? Reply to this email to contact S&F Moto.',
  ].join('\n');
}

export function orderHtml(order: Receipt, message: string, site?: string) {
  const ar = order.locale !== 'en';
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  const [en, arabic] = headingOf(order);
  const step = headings[order.status][2];
  const payment = order.status === 'AWAITING_PAYMENT';
  const retry = payment && order.reason;
  const head = retry ? t('Check your transfer', 'راجع التحويل') : t(en, arabic);
  const cta = retry
    ? t('Review payment', 'مراجعة الدفع')
    : payment
      ? t('Upload receipt', 'رفع الإيصال')
      : step === 0 || step === 4
        ? t('View order', 'عرض الطلب')
        : t('Track order', 'تتبّع الطلب');
  const pay =
    order.paymentMethod === 'COD'
      ? t('Cash on delivery', 'الدفع عند الاستلام')
      : t('InstaPay', 'إنستاباي');
  const id = escapeHtml(order.number);
  const href = trackingLink(site, t('en', 'ar'), order.number);
  const money = (n: string) =>
    Number(n).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) +
    ' ' +
    t('EGP', 'جنيه');
  const row = (label: string, amount: string) =>
    `<tr><td style="padding:6px 0;overflow-wrap:anywhere">${escapeHtml(label)}</td><td dir="ltr" style="padding:6px 8px;text-align:right;white-space:nowrap">${money(amount)}</td></tr>`;
  const items = order.lines.map((item) =>
    row(
      `${ar && item.nameAr ? item.nameAr : item.name} × ${item.qty}`,
      item.lineTotalEgp,
    ),
  );
  const link = href
    ? `<p><a href="${href}" style="color:#b41929">${cta} <bdi>${id}</bdi></a></p>`
    : '';
  return `<!doctype html>
<html lang="${t('en', 'ar')}" dir="${t('ltr', 'rtl')}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font:16px/1.55 Arial,sans-serif;margin:0">
<div style="max-width:540px;margin:auto;padding:24px;border-top:4px solid #e12132">
<h1 style="font-size:22px;margin:0">${head} · <bdi>${id}</bdi></h1>
<p>${escapeHtml(message).replaceAll('\n', '<br>')}</p>
<table style="width:100%;font:inherit;border-collapse:collapse">
<tbody>${items.join('')}${row(t('Delivery', 'التوصيل'), order.deliveryFeeEgp)}</tbody>
<tfoot style="font-weight:bold;border-top:1px solid #aaa">${row(t('Order total', 'إجمالي الطلب'), order.totalEgp)}</tfoot>
</table>
<p>${pay}</p>${link}
<p style="font-size:14px">${t('Questions about this order? Reply to this email to contact S&amp;F Moto.', 'لديك سؤال عن طلبك؟ رد على هذه الرسالة للتواصل مع S&amp;F موتو.')}</p>
</div></body></html>`;
}
