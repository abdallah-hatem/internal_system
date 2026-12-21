'use client';

import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EGYPT_GOVERNORATES, type OfficeShopActionResult, type OfficeShopOrder } from '@/shared-contract/shop';
import { Dialog } from '@/components/ui/dialog';
import { CustomerLink } from '@/components/ui/entity-link';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText, SkeletonRegion, repeat } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { Link } from '@/i18n/navigation';
import { Mail, MapPin, Phone } from '@/components/ui/icons';
import { localName } from '@/lib/localized-name';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useApiError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import {
  SHOP_ORDERS_KEY,
  allowedActions,
  fetchShopOrder,
  shopOrderKey,
  type ShopAction,
} from '@/lib/shop-orders';
import { ShopStatusPill } from './shop-status-pill';
import { ShopActionDialog } from './shop-action-dialog';
import { WhatsappResult } from './whatsapp-result';
import { HoldLeft } from './hold-left';
import { actionLabelKey } from './action-labels';
import { PaymentProof } from './payment-proof';

export function governorateName(code: string, locale: string): string {
  const g = EGYPT_GOVERNORATES.find((x) => x.code === code);
  if (!g) return code;
  return locale === 'ar' ? g.ar : g.en;
}

/** A tel: link keeps digits and a leading +. */
const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground rtl:normal-case rtl:tracking-normal">
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * One rider's order, opened from the list (or a notification's link): who and
 * where, what they bought at what price, the transfer screenshots beside the
 * amount due, the sale it became, how it got here — and the buttons its status
 * allows, each behind a dialog that says what the money does.
 */
export function OnlineOrderDetail({
  id,
  placeholder,
  onClose,
}: {
  id: string;
  /** The list's row, shown while the full order loads. */
  placeholder?: OfficeShopOrder;
  onClose: () => void;
}) {
  const t = useTranslations('onlineOrders');
  const tp = useTranslations('deliveryPin');
  const td = useTranslations('onlineOrders.detail');
  const locale = useLocale();
  const qc = useQueryClient();
  const apiError = useApiError();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const [pending, setPending] = useState<ShopAction | null>(null);
  const [result, setResult] = useState<OfficeShopActionResult | null>(null);

  const query = useQuery({
    queryKey: shopOrderKey(id),
    queryFn: () => fetchShopOrder(id),
    placeholderData: placeholder,
  });
  const order = query.data;

  const refreshLists = async () => {
    // Every page of the list, the counts and the sidebar's badge share the key's head.
    await qc.cancelQueries({ queryKey: [SHOP_ORDERS_KEY] });
    await qc.invalidateQueries({ queryKey: [SHOP_ORDERS_KEY], refetchType: 'all' });
    // The order may have become a sale, or a sale been paid or returned.
    void qc.invalidateQueries({ queryKey: ['sales'] });
    void qc.invalidateQueries({ queryKey: ['payments'] });
  };

  const onDone = (r: OfficeShopActionResult) => {
    qc.setQueryData(shopOrderKey(id), r.order);
    setPending(null);
    // Said inside the drawer, at the top of the result, not as a toast: on a
    // phone the toast lay over the drawer's own header — the order number and
    // its × (UI audit 2026-12-17, 24).
    setResult(r);
    void refreshLists();
  };

  const onStale = (message: string) => {
    setPending(null);
    toast.error(message);
    void query.refetch();
    void refreshLists();
  };

  if (!order) {
    return (
      <Dialog title={t('title')} onClose={onClose} size="lg">
        {query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {apiError(query.error, td('loadFailed'))}
          </p>
        ) : (
          <SkeletonRegion testId="online-order-skeleton" className="space-y-6">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              <Skeleton className="h-5 w-24 rounded-full" /><SkeletonText className="w-36" /><SkeletonText className="w-44" />
            </div>
            <div className="space-y-2">
              <SkeletonText size="xs" className="w-20" />
              <div className="flex gap-2"><Skeleton className="h-11 w-32" /><Skeleton className="h-11 w-28" /></div>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
              {repeat(2, (i) => (
                <div key={i} className="space-y-2">
                  <SkeletonText size="xs" className="w-24" />
                  <SkeletonText className="w-36" />
                  <Skeleton className={i ? 'h-5 w-3/4' : 'h-11 w-36 sm:h-9'} />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <SkeletonText size="xs" className="w-28" />
              <div className="divide-y divide-border rounded-[10px] border border-border">
                {repeat(3, (i) => (
                  <div key={i} className="grid grid-cols-2 gap-1 px-3 py-2.5 md:grid-cols-[2fr_1fr_1fr]">
                    <SkeletonText className="w-3/4" lineClassName="col-span-2 md:col-span-1" />
                    <SkeletonText className="w-16" /><SkeletonText className="w-20" lineClassName="justify-end" />
                  </div>
                ))}
              </div>
            </div>
          </SkeletonRegion>
        )}
      </Dialog>
    );
  }

  const actions = allowedActions(order);
  const instapay = order.paymentMethod === 'INSTAPAY';
  const fee = Number(order.deliveryFeeEgp);
  /** Subtotal, delivery, total: the table's footer from md up, the stack's below it. */
  const totals = [
    { key: 'subtotal', label: td('subtotal'), value: <Money value={order.subtotalEgp} />, strong: false },
    { key: 'delivery', label: td('delivery'), value: fee > 0 ? <Money value={order.deliveryFeeEgp} /> : td('free'), strong: false },
    { key: 'total', label: td('total'), value: <Money value={order.totalEgp} />, strong: true },
  ];

  return (
    <>
      <Dialog
        title={<LatinText>{order.number}</LatinText>}
        onClose={onClose}
        size="lg"
        cardProps={{ 'data-testid': 'online-order-detail' }}
      >
        <div className="space-y-6">
          {/* Where it stands, and the next step. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <ShopStatusPill status={order.status} />
            <span className="text-muted-foreground">
              {td('method')}: <span className="font-semibold text-foreground">{codeLabel('shopPaymentMethod', order.paymentMethod)}</span>
            </span>
            <span className="text-muted-foreground">
              {td('placedAt')}: <span className="text-foreground">{formatDate(order.createdAt, { includeTime: true })}</span>
            </span>
            <HoldLeft order={order} withLabel />
          </div>

          {order.reason && (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
              {/* Starts with "Reason:" in the reader's language, so its direction is theirs. */}
              {td('reason', { reason: order.reason ?? '' })}
            </p>
          )}

          {result && (
            <WhatsappResult
              result={result}
              done={t('actionDone', { number: result.order.number, status: codeLabel('shopOrderStatus', result.order.status) })}
              onDismiss={() => setResult(null)}
            />
          )}

          <Section title={td('actions')} testId="online-order-actions">
            {actions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{td('noActions')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {actions.map((a) => {
                  const ending = a === 'cancel' || a === 'returned' || a === 'payment-not-found';
                  return (
                    <button
                      key={a}
                      type="button"
                      data-action={a}
                      onClick={() => setPending(a)}
                      className={cn(
                        'inline-flex min-h-11 cursor-pointer items-center rounded-lg px-4 py-2 text-sm font-semibold sm:min-h-9',
                        ending
                          ? 'border border-destructive/40 bg-card text-destructive hover:bg-destructive/10'
                          : 'bg-primary text-primary-foreground hover:bg-primary/90',
                      )}
                    >
                      {t(`action.${actionLabelKey(a, order)}`)}
                    </button>
                  );
                })}
              </div>
            )}
          </Section>

          <div className="grid gap-6 md:grid-cols-2">
            <Section title={td('buyer')}>
              <div className="space-y-1.5 text-sm">
                <p className="font-bold text-foreground">
                  <bdi>{order.buyerName}</bdi>
                </p>
                <a
                  href={telHref(order.buyerPhone)}
                  aria-label={td('call', { phone: order.buyerPhone })}
                  data-testid="call-buyer"
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 font-mono text-sm font-semibold text-info hover:bg-muted sm:min-h-9"
                >
                  <Phone className="size-4" />
                  <LatinText>{order.buyerPhone}</LatinText>
                </a>
                {order.buyerEmail && (
                  <p className="flex min-w-0 items-center gap-2 text-muted-foreground">
                    <Mail className="size-4 shrink-0" />
                    <LatinText truncate>{order.buyerEmail}</LatinText>
                  </p>
                )}
              </div>
            </Section>
            <Section title={td('address')}>
              <div className="flex gap-2 text-sm text-foreground">
                <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
                  <p className="font-semibold">
                    {governorateName(order.governorate, locale)} · <bdi>{order.city}</bdi>
                  </p>
                  <p>
                    <bdi>{order.addressLine}</bdi>
                  </p>
                  {order.deliveryPin && (
                    <div className="my-2 rounded-lg border border-border bg-muted/30 p-3">
                      <p className="font-semibold">{tp('title')}</p>
                      <bdi dir="ltr">{order.deliveryPin.lat}, {order.deliveryPin.lng}</bdi>
                      <a className="mt-2 block font-semibold text-primary underline underline-offset-4"
                        href={`https://www.google.com/maps/search/?api=1&query=${order.deliveryPin.lat},${order.deliveryPin.lng}`}
                        target="_blank" rel="noopener noreferrer">{tp('maps')} ↗</a>
                    </div>
                  )}
                  {order.addressNotes && (
                    <p className="text-muted-foreground">
                      {td('notes')}: <bdi>{order.addressNotes}</bdi>
                    </p>
                  )}
                </div>
              </div>
            </Section>
          </div>

          <Section title={td('lines')} testId="order-lines">
            {/* On a phone, one block per line and the totals under them: the
                four-column table needed 30rem in a 308px drawer and hid its
                prices and totals behind a sideways scroll (UI audit
                2026-12-17, 4). The office's lists do the same: a table from
                md up, cards below it. */}
            <div data-testid="order-lines-stacked" className="divide-y divide-border rounded-[10px] border border-border md:hidden">
              <ul className="divide-y divide-border">
                {order.lines.map((l) => (
                  <li key={l.productId} data-testid="order-line" className="space-y-1 px-3 py-2.5 text-sm">
                    <p className="font-medium text-foreground [overflow-wrap:anywhere]">{localName(l, locale)}</p>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="text-muted-foreground">
                        <span className="sr-only">{td('qty')} </span>
                        <span className="tabular-nums text-foreground">{formatNumber(l.qty)}</span>
                        <span aria-hidden="true"> × </span>
                        <span className="sr-only">{td('unitPrice')} </span>
                        <Money value={l.unitPriceEgp} />
                      </span>
                      <Money value={l.lineTotalEgp} className="ms-auto font-semibold text-foreground" />
                    </div>
                  </li>
                ))}
              </ul>
              <dl className="space-y-1 px-3 py-2.5 text-sm">
                {totals.map((row) => (
                  <div key={row.key} className="flex items-baseline justify-between gap-3">
                    <dt className={row.strong ? 'font-bold text-foreground' : 'text-muted-foreground'}>{row.label}</dt>
                    <dd
                      data-testid={row.strong ? 'order-total-stacked' : undefined}
                      className={cn('whitespace-nowrap', row.strong && 'font-bold text-foreground')}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="hidden overflow-hidden rounded-[10px] border border-border md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">{td('product')}</th>
                    <th className="px-3 py-2 text-end font-medium">{td('qty')}</th>
                    <th className="px-3 py-2 text-end font-medium">{td('unitPrice')}</th>
                    <th className="px-3 py-2 text-end font-medium">{td('lineTotal')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {order.lines.map((l) => (
                    <tr key={l.productId}>
                      <td className="px-3 py-2 font-medium text-foreground">{localName(l, locale)}</td>
                      <td className="px-3 py-2 text-end tabular-nums">{formatNumber(l.qty)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-end">
                        <Money value={l.unitPriceEgp} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-end font-semibold">
                        <Money value={l.lineTotalEgp} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-border text-sm">
                  {totals.map((row, i) => (
                    <tr key={row.key}>
                      <td
                        colSpan={3}
                        className={cn(
                          'px-3 text-end',
                          i === 0 && 'pt-2',
                          i === totals.length - 1 && 'pb-2',
                          row.strong ? 'font-bold text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {row.label}
                      </td>
                      <td
                        data-testid={row.strong ? 'order-total' : undefined}
                        className={cn(
                          'whitespace-nowrap px-3 text-end',
                          i === 0 && 'pt-2',
                          i === totals.length - 1 && 'pb-2',
                          row.strong && 'font-bold text-foreground',
                        )}
                      >
                        {row.value}
                      </td>
                    </tr>
                  ))}
                </tfoot>
              </table>
            </div>
          </Section>

          {instapay && (
            <Section title={td('proofs')} testId="payment-proofs">
              <div className="flex flex-wrap items-baseline gap-2 text-sm">
                <span className="text-muted-foreground">{td('amountDue')}:</span>
                <Money value={order.totalEgp} className="font-display text-2xl font-extrabold text-foreground" />
              </div>
              {order.proofs.length === 0 ? (
                <p className="text-sm text-muted-foreground">{td('noProofs')}</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {order.proofs.map((p) => (
                    <PaymentProof key={p.id} proof={p} />
                  ))}
                </div>
              )}
            </Section>
          )}

          <Section title={td('sale')}>
            {order.saleOrderId ? (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
                <Link
                  href={`/sales?order=${order.saleOrderId}`}
                  data-testid="linked-sale"
                  className="cursor-pointer font-mono font-semibold text-primary hover:underline"
                >
                  {order.saleOrderNo ?? order.saleOrderId}
                </Link>
                <span className="text-muted-foreground">
                  {td('customer')}: <CustomerLink id={order.customerId} name={order.buyerName} />
                </span>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{td('noSale')}</p>
            )}
          </Section>

          <Section title={td('history')}>
            <ol className="space-y-2 border-s border-border ps-4">
              {[...order.history].reverse().map((h, i) => (
                <li key={`${h.status}-${h.at}-${i}`} className="relative text-sm">
                  <span aria-hidden="true" className="absolute -start-[1.3rem] top-1.5 size-2 rounded-full bg-border" />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <ShopStatusPill status={h.status} />
                    <span className="text-xs text-muted-foreground">{formatDate(h.at, { includeTime: true })}</span>
                    <span className="text-xs text-muted-foreground">
                      {h.by ? td('historyBy', { name: h.by }) : td('byShop')}
                    </span>
                  </div>
                  {h.note && (
                    <p className="mt-1 text-xs text-foreground">
                      <bdi>{h.note}</bdi>
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </Dialog>

      {pending && (
        <ShopActionDialog
          order={order}
          action={pending}
          onClose={() => setPending(null)}
          onDone={onDone}
          onStale={onStale}
        />
      )}
    </>
  );
}
