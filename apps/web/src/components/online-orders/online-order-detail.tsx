'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OfficeShopActionResult, OfficeShopDetailsResult, OfficeShopOrder, ShopChangedDetails } from '@/shared-contract/shop';
import { Dialog } from '@/components/ui/dialog';
import { CustomerLink } from '@/components/ui/entity-link';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText, SkeletonRegion, repeat } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { Link } from '@/i18n/navigation';
import { ExternalProductImage } from '@/components/products/product-image';
import { Mail, MapPin, Phone, User, Package, Wallet, Receipt, History, ImagePlus, PencilLine, Undo2, type IconComponent } from '@/components/ui/icons';
import { useRefreshMoney } from '@/lib/customer-balance';
import { localName } from '@/lib/localized-name';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useApiError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import {
  ENDING,
  SHOP_ORDERS_KEY,
  allowedActions,
  askedState,
  detailsOpen,
  fetchShopOrder,
  governorateName,
  partReturned,
  shopOrderKey,
  type ShopAction,
} from '@/lib/shop-orders';
import { PaidLatePill, PartReturnedPill, ShopStatusPill, useShopStatusLabel } from './shop-status-pill';
import { KindMark } from '@/components/store-customers/kind-mark';
import { PhonePast } from './phone-past';
import { ShopActionDialog } from './shop-action-dialog';
import { ShopReturnDialog } from './shop-return-dialog';
import { DetailsSaved, EditDetailsDialog } from './edit-details-dialog';
import { WhatsappResult } from './whatsapp-result';
import { AskToConfirm } from './ask-to-confirm';
import { HoldLeft } from './hold-left';
import { actionLabelKey } from './action-labels';
import { PaymentProof } from './payment-proof';

/** What the partner answered about money as the order ended, in the history. */
const MONEY_ANSWER = {
  SENT_BACK: 'moneySentBack',
  NOT_ARRIVED: 'moneyNotArrived',
  FEE_PAID: 'feePaid',
  FEE_NOT_OWED: 'feeNotOwed',
  FEE_NOT_PAID: 'feeNotPaid',
  FEE_GIVEN_BACK: 'feeGivenBack',
} as const;

/** A tel: link keeps digits and a leading +. */
const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

function LinePhoto({ image }: { image: string | null }) {
  const t = useTranslations('products');
  const empty = <span role="img" aria-label={t('noPhoto')} title={t('noPhoto')}><ImagePlus className="size-5 text-muted-foreground" /></span>;
  return (
    <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-background [&_img]:object-contain">
      {image ? <ExternalProductImage src={image} alt="" fallback={empty} /> : empty}
    </span>
  );
}

function Section({ title, children, testId, icon: Icon, action }: { icon: IconComponent; title: string; children: ReactNode; testId?: string; action?: ReactNode }) {
  return (
    <section data-testid={testId} className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-card-foreground">
          <Icon className="size-5 text-primary" />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** What a partner corrected, each as it was before. */
function ChangedFrom({ was }: { was: ShopChangedDetails }) {
  const t = useTranslations('onlineOrders.editDetails');
  return (
    <ul data-testid="changed-from" className="mt-1 space-y-0.5 text-xs text-foreground [overflow-wrap:anywhere]">
      {(['name', 'phone', 'city', 'line', 'notes'] as const)
        .filter((k) => was[k] !== undefined)
        .map((k) => (
          <li key={k}>
            <span className="text-muted-foreground">{t(`before.${k}`)}</span> {was[k] === null ? t('none') : <bdi>{was[k]}</bdi>}
          </li>
        ))}
    </ul>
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
  onShowPhone,
}: {
  id: string;
  /** The list's row, shown while the full order loads. */
  placeholder?: OfficeShopOrder;
  onClose: () => void;
  /** Closes the order and lists everything this phone ordered. */
  onShowPhone: (phone: string) => void;
}) {
  const t = useTranslations('onlineOrders');
  const tp = useTranslations('deliveryPin');
  const td = useTranslations('onlineOrders.detail');
  const te = useTranslations('errors');
  const tk = useTranslations('storeCustomers');
  const locale = useLocale();
  const qc = useQueryClient();
  const refreshMoney = useRefreshMoney();
  const apiError = useApiError();
  const codeLabel = useCodeLabel();
  const statusLabel = useShopStatusLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  /** With the order as it was when they pressed: the buyer may answer meanwhile, and the partner never saw that. */
  const [pending, setPending] = useState<{ action: ShopAction; order: OfficeShopOrder } | null>(null);
  const [result, setResult] = useState<OfficeShopActionResult | null>(null);
  /** The order as it was when they pressed Edit details, and what saving it did. */
  const [editing, setEditing] = useState<OfficeShopOrder | null>(null);
  const [saved, setSaved] = useState<OfficeShopDetailsResult | null>(null);

  const query = useQuery({
    queryKey: shopOrderKey(id),
    queryFn: () => fetchShopOrder(id),
    placeholderData: placeholder,
    // Asked on WhatsApp, the buyer answers while the partner is looking.
    refetchInterval: (q) => (q.state.data && askedState(q.state.data) ? 15_000 : false),
  });
  const order = query.data;

  const refreshLists = async () => {
    // Every page of the list, the counts and the sidebar's badge share the key's head.
    await qc.cancelQueries({ queryKey: [SHOP_ORDERS_KEY] });
    await qc.invalidateQueries({ queryKey: [SHOP_ORDERS_KEY], refetchType: 'all' });
    // The order may have become a sale, or a sale been paid or returned.
    refreshMoney();
  };

  // The buyer answered with the order open: the list behind it still says it waits.
  const read = query.isPlaceholderData ? undefined : order?.status;
  const listed = placeholder?.status;
  useEffect(() => {
    if (read && listed && read !== listed) void refreshLists();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the two part, and only then
  }, [read, listed]);

  const onDone = (r: OfficeShopActionResult) => {
    qc.setQueryData(shopOrderKey(id), r.order);
    setPending(null);
    // Said inside the drawer, at the top of the result, not as a toast: on a
    // phone the toast lay over the drawer's own header — the order number and
    // its × (UI audit 2026-12-17, 24).
    setResult(r);
    setSaved(null);
    void refreshLists();
  };

  const onSaved = (r: OfficeShopDetailsResult) => {
    qc.setQueryData(shopOrderKey(id), r.order);
    setEditing(null);
    setSaved(r);
    // The message under it was written to the number before.
    setResult(null);
    void refreshLists();
    void qc.invalidateQueries({ queryKey: ['customers'] });
  };

  const onStale = (message: string) => {
    setPending(null);
    setEditing(null);
    toast.error(message);
    void query.refetch();
    void refreshLists();
  };

  if (!order) {
    return (
      <Dialog title={t('title')} onClose={onClose} size="xl">
        {query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {apiError(query.error, td('loadFailed'))}
          </p>
        ) : (
          <SkeletonRegion testId="online-order-skeleton" className="space-y-4">
            <Skeleton className="h-20 rounded-xl" />
            <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
              {repeat(2, (i) => (
                <div key={i} className="space-y-4">
                  {repeat(2, (j) => (
                    <div key={j} className="space-y-4 rounded-xl border border-border p-4">
                      <SkeletonText className="w-28" />
                      {repeat(i || j ? 2 : 3, (k) => (
                        <div key={k} className="flex items-center gap-3">
                          {!i && !j && <Skeleton className="size-11 rounded-lg" />}
                          <SkeletonText className="w-2/3" />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </SkeletonRegion>
        )}
      </Dialog>
    );
  }

  const actions = allowedActions(order);
  const instapay = order.paymentMethod === 'INSTAPAY';
  const fee = Number(order.deliveryFeeEgp);
  /** Answered by the buyer from the link in our WhatsApp message: nobody else moves a cash order to these unnamed. */
  const byBuyer = (h: OfficeShopOrder['history'][number]) => !h.by && !h.byClock && !instapay && (h.status === 'CONFIRMED' || h.status === 'CANCELLED');
  /** Subtotal, delivery, total: the table's footer from md up, the stack's below it. */
  const totals = [
    { key: 'subtotal', label: td('subtotal'), value: <Money value={order.subtotalEgp} />, strong: false },
    { key: 'delivery', label: td('delivery'), value: fee > 0 ? <Money value={order.deliveryFeeEgp} /> : td('free'), strong: false },
    { key: 'total', label: td('total'), value: <Money value={order.totalEgp} />, strong: true },
  ];

  return (
    <>
      <Dialog
        title={
          <span className="flex flex-wrap items-center gap-2">
            <LatinText className="font-mono font-bold">{order.number}</LatinText>
            <ShopStatusPill status={order.status} returnedAs={order.returnedAs} />
            {partReturned(order) && <PartReturnedPill />}
            <PaidLatePill order={order} />
          </span>
        }
        onClose={onClose}
        size="xl"
        bodyClassName="mx-0 bg-background p-3 sm:p-5"
        cardProps={{ 'data-testid': 'online-order-detail', className: 'overflow-hidden' }}
        footer={actions.length ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2" data-testid="online-order-actions">
            <span className="me-auto hidden text-sm font-bold text-muted-foreground sm:block">{td('actions')}</span>
            {actions.map((a) => {
              // Asking the buyer on WhatsApp is the way; confirming for them is for an answer by phone.
              const quiet = a === 'confirm' && !!order.confirmAsk;
              const ending = ENDING.has(a);
              return (
                <button
                  key={a}
                  type="button"
                  data-action={a}
                  onClick={() => setPending({ action: a, order })}
                  className={cn(
                    'inline-flex min-h-11 grow justify-center sm:grow-0 cursor-pointer items-center rounded-lg px-3 py-2 text-sm font-semibold sm:min-h-9',
                    ending
                      ? 'border border-destructive/40 bg-card text-destructive hover:bg-destructive/10'
                      : quiet
                        ? 'border border-border bg-card text-foreground hover:bg-muted'
                        : 'bg-primary text-primary-foreground hover:bg-primary/90',
                  )}
                >
                  {t(`action.${actionLabelKey(a, order)}`)}
                </button>
              );
            })}
          </div>
        ) : undefined}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <div>
              <div className="text-xs font-semibold text-muted-foreground">{td('total')}</div>
              <Money value={order.totalEgp} className="font-display text-3xl font-extrabold leading-tight tabular-nums" currencyClassName="font-sans text-sm text-muted-foreground" />
            </div>
            <div className="flex flex-wrap items-center gap-x-7 gap-y-2 text-sm">
              <div><p className="text-xs text-muted-foreground">{td('method')}</p><p className="font-semibold">{codeLabel('shopPaymentMethod', order.paymentMethod)}</p></div>
              <div><p className="text-xs text-muted-foreground">{td('placedAt')}</p><p className="font-semibold">{formatDate(order.createdAt, { includeTime: true })}</p></div>
              {order.cashDueEgp && order.cashDueEgp !== order.totalEgp && (
                <div data-testid="cash-due"><p className="text-xs text-muted-foreground">{td('cashDue')}</p><p className="font-semibold"><Money value={order.cashDueEgp} /></p></div>
              )}
              {order.cameBack && Number(order.cameBack.sentBackEgp) > 0 && (
                <div data-testid="sent-back"><p className="text-xs text-muted-foreground">{td('sentBack')}</p><p className="font-semibold"><Money value={order.cameBack.sentBackEgp} /></p></div>
              )}
              <HoldLeft order={order} withLabel />
            </div>
          </div>

          {order.paidLate && order.status === 'PAYMENT_SUBMITTED' && (
            <p data-testid="late-payment" className="rounded-lg bg-warning/15 px-3 py-2 text-sm text-foreground">
              {td(order.unitsHeld ? 'lateHeld' : 'lateNotHeld')}
            </p>
          )}

          {/* The words "Delivered" would be refused with, before it is pressed: the button is not offered. */}
          {order.cashRefusal && (
            <p data-testid="cash-refusal" className="rounded-lg bg-warning/15 px-3 py-2 text-sm text-foreground">
              {te(order.cashRefusal, { order: order.number })}
            </p>
          )}

          {order.reason && (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
              {/* Starts with "Reason:" in the reader's language, so its direction is theirs. */}
              {td('reason', { reason: order.reason ?? '' })}
            </p>
          )}

          {result && (
            <WhatsappResult
              result={result}
              done={t('actionDone', { number: result.order.number, status: partReturned(result.order) ? t('partReturned') : statusLabel(result.order) })}
              onDismiss={() => setResult(null)}
            />
          )}

          {saved && <DetailsSaved customer={saved.customer} onDismiss={() => setSaved(null)} />}

          <AskToConfirm order={order} loading={query.isPlaceholderData} onStale={onStale} />

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-4">
              <Section icon={Package} title={td('lines')} testId="order-lines">
                {/* On a phone, one block per line and the totals under them: the
                    four-column table needed 30rem in a 308px drawer and hid its
                    prices and totals behind a sideways scroll (UI audit
                    2026-12-17, 4). The office's lists do the same: a table from
                    md up, cards below it. */}
                <div data-testid="order-lines-stacked" className="divide-y divide-border rounded-[10px] border border-border md:hidden">
                  <ul className="divide-y divide-border">
                    {order.lines.map((l) => (
                      <li key={l.productId} data-testid="order-line" className="space-y-1 px-3 py-2.5 text-sm">
                        <div className="flex items-center gap-2 font-semibold text-foreground [overflow-wrap:anywhere]">
                          <LinePhoto image={l.image} />{localName(l, locale)}
                        </div>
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
                  <dl className="space-y-1 bg-muted/30 px-3 py-2.5 text-sm">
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
                          <td className="px-3 py-3 font-semibold text-foreground">
                              <div className="flex items-center gap-2 [overflow-wrap:anywhere]"><LinePhoto image={l.image} />{localName(l, locale)}</div>
                            </td>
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
                    <tfoot className="border-t border-border bg-muted/30 text-sm">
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
              {!!order.returns?.length && order.cameBack && (
                <Section icon={Undo2} title={td('cameBack')} testId="came-back-list">
                  <ul className="divide-y divide-border rounded-[10px] border border-border text-sm">
                    {order.returns.map((r) => (
                      <li key={r.id} data-testid="came-back-return" className="space-y-1.5 px-3 py-2.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                          <span>
                            <LatinText className="font-mono">{r.reference}</LatinText> · {formatDate(r.at, { includeTime: true })}
                          </span>
                          <span>
                            {td('sentBack')}: <Money value={r.sentBackEgp} className="font-semibold text-foreground" />
                          </span>
                        </div>
                        <ul className="space-y-0.5">
                          {r.lines.map((l, i) => (
                            <li key={i} className="flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
                              <span className="font-semibold text-foreground">
                                <span className="tabular-nums">{formatNumber(l.qty)}</span> × <bdi>{localName(l, locale)}</bdi>
                              </span>
                              <span className={l.condition === 'GOOD' ? 'text-muted-foreground' : 'text-destructive'}>
                                {t(`cameBack.condition.${l.condition}`)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                  {order.cameBack.feeSentBack && <p className="text-xs text-muted-foreground">{td('feeSentBackToo')}</p>}
                </Section>
              )}
              {instapay && (
                <Section icon={Wallet} title={td('proofs')} testId="payment-proofs">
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
              <Section icon={Receipt} title={td('sale')}>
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
                  <p className="text-sm text-muted-foreground">
                    {td(['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'AWAITING_CONFIRMATION'].includes(order.status) ? 'noSale' : 'noLinkedSale')}
                  </p>
                )}
              </Section>
            </div>
            <div className="min-w-0 space-y-4">
              <Section
                icon={User}
                title={td('buyer')}
                action={
                  detailsOpen(order) && (
                    <button
                      type="button"
                      data-testid="edit-details"
                      disabled={query.isPlaceholderData}
                      onClick={() => setEditing(order)}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9"
                    >
                      <PencilLine className="size-4" />
                      {t('editDetails.title')}
                    </button>
                  )
                }
              >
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
                  {order.buyerKind && (
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <KindMark kind={order.buyerKind} />
                      <Link
                        href={`/store-customers?person=${order.id}`}
                        className="inline-flex min-h-11 items-center text-sm font-semibold text-info hover:underline sm:min-h-0"
                      >
                        {tk('see')}
                      </Link>
                    </p>
                  )}
                  <PhonePast past={order.phonePast} onShow={() => onShowPhone(order.buyerPhone)} />
                  {order.buyerEmail && (
                    <p className="flex min-w-0 items-center gap-2 text-muted-foreground">
                      <Mail className="size-4 shrink-0" />
                      <LatinText truncate>{order.buyerEmail}</LatinText>
                    </p>
                  )}
                </div>
              </Section>
              <Section icon={MapPin} title={td('address')}>
                <div className="flex gap-2 text-sm text-foreground">
                  <div className="min-w-0 flex-1 space-y-0.5 [overflow-wrap:anywhere]">
                    <p className="font-semibold">
                      {governorateName(order.governorate, locale)} · <bdi>{order.city}</bdi>
                    </p>
                    <p>
                      <bdi>{order.addressLine}</bdi>
                    </p>
                    {order.deliveryPin && (
                      <div className="my-3 rounded-lg bg-muted/60 p-3 text-xs">
                        <p className="font-semibold">{tp('title')}</p>
                        <bdi dir="ltr">{order.deliveryPin.lat}, {order.deliveryPin.lng}</bdi>
                        <a className="mt-2 flex min-h-9 items-center justify-center rounded-lg border border-border bg-card px-2 text-sm font-semibold text-primary hover:bg-background"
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
              <Section icon={History} title={td('history')}>
                <ol className="ms-1 space-y-4 border-s border-border ps-4">
                  {[...order.history].reverse().map((h, i) => (
                    <li key={`${h.status}-${h.at}-${i}`} className="relative text-sm">
                      <span aria-hidden="true" className={cn('absolute -start-[1.35rem] top-1.5 size-2.5 rounded-full ring-4 ring-card', i === 0 ? 'bg-primary' : 'bg-border')} />
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {h.changedFrom ? (
                          <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-foreground">
                            {t('editDetails.corrected')}
                          </span>
                        ) : h.returnId && h.status === 'DELIVERED' ? (
                          <PartReturnedPill />
                        ) : (
                          <ShopStatusPill status={h.status} returnedAs={order.returnedAs} />
                        )}
                        <span className="text-xs text-muted-foreground">{formatDate(h.at, { includeTime: true })}</span>
                        <span className="text-xs text-muted-foreground">
                          {h.by ? td('historyBy', { name: h.by }) : td(h.byClock ? 'byClock' : byBuyer(h) ? 'byBuyer' : 'byShop')}
                        </span>
                      </div>
                      {h.note && (
                        <p className="mt-1 text-xs text-foreground">
                          {/* The buyer corrected the address as they confirmed: this is the one it replaced. */}
                          {byBuyer(h) && `${td('addressBefore')} `}
                          <bdi>{h.note}</bdi>
                        </p>
                      )}
                      {h.changedFrom && <ChangedFrom was={h.changedFrom} />}
                      {h.money && (
                        <p data-testid="history-money" className="mt-1 text-xs font-semibold text-foreground">
                          {td(MONEY_ANSWER[h.money])}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </Section>
            </div>
          </div>
          {actions.length === 0 && <p data-testid="online-order-actions" className="text-center text-xs text-muted-foreground">{td('noActions')}</p>}
        </div>
      </Dialog>

      {editing && <EditDetailsDialog order={editing} onClose={() => setEditing(null)} onDone={onSaved} onStale={onStale} />}
      {pending?.action === 'return' && (
        <ShopReturnDialog order={pending.order} onClose={() => setPending(null)} onDone={onDone} onStale={onStale} />
      )}
      {pending && pending.action !== 'return' && (
        <ShopActionDialog
          order={pending.order}
          action={pending.action}
          onClose={() => setPending(null)}
          onDone={onDone}
          onStale={onStale}
        />
      )}
    </>
  );
}
