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
> & { locale: string; supportPhone?: string };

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
const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

function trackingLink(
  site: string | undefined,
  locale: string,
  number: string,
) {
  if (!site) return '';
  try {
    const url = new URL(site);
    if (
      url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(url.hostname)
      )
    )
      return '';
    return escapeHtml(
      url.origin + '/' + locale + '/order/' + encodeURIComponent(number),
    );
  } catch {
    return '';
  }
}

export function orderHtml(order: Receipt, message: string, site?: string) {
  const ar = order.locale !== 'en';
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  const [en, arabic, step] = headings[order.status];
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
  const fg = '#f6f8ff',
    mut = '#b3bed0',
    line = '#343c4b',
    accent = '#ff525f',
    base = '#0b0e15';
  const table = (rows: string, style = '') =>
    '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;' +
    style +
    '">' +
    rows +
    '</table>';
  const cell = (txt: string, style = '') =>
      '<td style="' + style + '">' + txt + '</td>',
    row = (txt: string, style?: string) => '<tr>' + cell(txt, style) + '</tr>',
    duo = (a: string, b: string, style = '') =>
      '<tr>' +
      cell(a, style) +
      cell(
        b,
        style + ';text-align:' + t('right', 'left') + ';white-space:nowrap',
      ) +
      '</tr>';
  const logo =
    '<span dir="ltr" style="display:inline-block;font:italic 900 22px Arial,sans-serif;letter-spacing:-1px;color:white' +
    '"><span style="color:#ff3545;letter-spacing:-2px">///</span>&nbsp; S&amp;F</span>';
  const small =
      'font-size:11px;font-weight:bold;letter-spacing:' +
      (ar ? '0' : '1px') +
      ';line-height:18px;',
    ref =
      '<span dir="ltr" style="font:bold 13px monospace;letter-spacing:.4px">' +
      id +
      '</span>';
  const steps = [
    t('Placed', 'استلام'),
    t('Preparing', 'تجهيز'),
    t('Shipped', 'شحن'),
    t('Delivered', 'تسليم'),
  ];
  const progress = step
    ? table(
        '<tr>' +
          steps
            .map((l, k) =>
              cell(
                table(
                  row(
                    '&nbsp;',
                    'background:' +
                      (k < step ? accent : line) +
                      ';font-size:1px;height:5px;line-height:5px;',
                  ) +
                    row(
                      l,
                      'padding-top:7px;font-size:11px;text-align:center;font-weight:' +
                        (k === step - 1 ? 700 : 500) +
                        ';color:' +
                        (k === step - 1 ? fg : mut),
                    ),
                ),
                'padding:0 2px;width:25%',
              ),
            )
            .join('') +
          '</tr>',
      )
    : '';
  const title =
    '<h1 style="font-family:Arial,sans-serif;font-size:32px;line-height:' +
    (ar ? 1.45 : 1.1) +
    ';font-weight:900;letter-spacing:' +
    (ar ? '0' : '-1px') +
    ';color:' +
    fg +
    ';margin:0;' +
    (!ar ? 'font-style:italic;text-transform:uppercase;' : '') +
    '">' +
    head +
    '</h1>';
  const text =
    '<div style="font-size:15px;line-height:1.6;overflow-wrap:anywhere;color:' +
    fg +
    '">' +
    escapeHtml(message).replaceAll('\n', '<br>') +
    '</div>';
  const button = table(
    row(
      '<a href="' +
        href +
        '" style="display:block;padding:15px 10px;font:bold 15px Arial,sans-serif;text-align:center;color:#fff;text-decoration:none">' +
        cta +
        '&nbsp; ' +
        t('→', '←') +
        '</a>',
      'background:#e12132;border-radius:10px;',
    ),
  );

  const money = (n: string) =>
    '<span dir="ltr">' +
    Number(n).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) +
    ' ' +
    t('EGP', 'جنيه') +
    '</span>';
  const summary = table(
    order.lines
      .map((l) =>
        duo(
          escapeHtml(ar && l.nameAr ? l.nameAr : l.name) + ' × ' + l.qty,
          money(l.lineTotalEgp),
          'font-size:14px;font-weight:bold;overflow-wrap:anywhere;color:' + fg,
        ),
      )
      .join('') +
      duo(
        t('Delivery', 'التوصيل'),
        money(order.deliveryFeeEgp),
        'font-size:13px;color:' + mut + ';padding:8px 0 13px',
      ) +
      duo(
        t('Order total', 'إجمالي الطلب'),
        money(order.totalEgp),
        'border-top:1px solid' +
          ' ' +
          line +
          ';font-weight:bold;font-size:17px;padding:12px 0 0;color:' +
          fg,
      ) +
      duo(pay, '', 'font-size:12px;color:' + mut + ';padding-top:4px'),
  );
  const pad = 'padding:0 6.5%;',
    bar = table(duo(logo, ref, 'color:#fff;vertical-align:middle;'));
  const support = order.supportPhone?.replace(/\D/g, '').replace(/^0/, '20');
  const footer =
    support && /^\d{8,15}$/.test(support)
      ? row(
          t('Questions?', 'لديك سؤال؟') +
            ' <a style="color:' +
            fg +
            '" href="https://wa.me/' +
            support +
            '">' +
            t('Contact S&amp;F Moto', 'تواصل مع S&amp;F موتو') +
            '</a>',
          'border-top:1px solid ' +
            line +
            ';color:' +
            mut +
            ';padding:18px;text-align:center;font-size:12px;',
        )
      : '';
  const rows =
    row(
      bar,
      pad +
        'padding-top:20px;padding-bottom:20px;border-top:4px solid #f62e39;border-bottom:1px solid ' +
        line,
    ) +
    row(
      table(
        row(
          t('ORDER UPDATE', 'تحديث الطلب') + ' &nbsp; / &nbsp; ' + pay,
          small + 'color:' + accent + ';padding-bottom:9px;',
        ) +
          row(title) +
          row(progress, step ? 'padding-top:22px;' : ''),
      ),
      pad + 'padding-top:24px;padding-bottom:22px;background:#121722;',
    ) +
    row(text, pad + 'padding-top:21px;padding-bottom:20px;') +
    (href ? row(button, pad) : '') +
    row(summary, pad + 'padding-top:24px;padding-bottom:21px;') +
    footer;
  return (
    '<!doctype html><html lang="' +
    t('en', 'ar') +
    '" dir="' +
    t('ltr', 'rtl') +
    '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#05060a"><div style="max-width:600px;margin:auto;background:' +
    base +
    ';font:15px/1.5 Arial,sans-serif;color:' +
    fg +
    ';text-align:' +
    t('left', 'right') +
    '">' +
    table(rows, 'background:' + base + ';') +
    '</div></body></html>'
  );
}
