'use client';

import { useId, useRef, useState, type ComponentType, type ReactNode } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { useCan } from '@/lib/can';
import { fromBalanceCents, toCents, useCustomerBalance, useMoneyText } from '@/lib/customer-balance';
import { useDateFormat } from '@/lib/dates';
import { localName } from '@/lib/localized-name';
import { useNumberFormat } from '@/lib/numbers';
import { usePriceCheck } from '@/lib/price-check';
import { isSamplesStatus } from '@/lib/samples';
import { cn } from '@/lib/utils';
import { canTakePayment } from '@/components/payments/RecordPaymentDialog';
import { AdjustPriceButton, canOfferPriceAdjustment } from '@/components/sales/adjust-price';
import { BelowCostSummary } from '@/components/sales/below-cost';
import { ContractButton, canAgreeContract, type ContractSale } from '@/components/sales/contract-plan';
import { OrderHistory, useOrderHistory, type HistoryProduct } from '@/components/sales/order-history';
import { OrderStatusBadge } from '@/components/sales/order-status-badge';
import { PayFromBalance } from '@/components/sales/pay-from-balance';
import { LineHeldNote, LineTotalNow } from '@/components/sales/value-now';
import { BatchRef } from '@/components/ui/batch-ref';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Ban, CheckCircle, ChevronDown, FileText, Loader2, Package, PackageCheck, PackageOpen, PackageX, Undo2, Wallet,
} from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { statLabelFace } from '@/components/ui/stat-head';

// ─── The order, as `GET /sales/orders` and `/:id` send it ─────────────
export interface SaleOrder {
  /** The branch it was sold to (§7, 2026-10-25); null on the owner. */
  branch?: { id: string; name: string } | null;
  id: string;
  orderNo: string;
  customerId: string;
  /** `isWalkIn`: the shared walk-in record (§4) — shown as "Walk-in", never as a name. */
  customer?: { displayName: string; isWalkIn?: boolean };
  channel: string;
  status: string;
  total: number;
  /** What it is worth now: sold less returns less price cuts (§4, 2026-10-22), the API's figure. */
  valueNowEgp?: string;
  outstanding: number;
  currency: string;
  version: number;
  createdAt: string;
  /** When it was ordered — what the date filter reads (BUSINESS_LOGIC §4). */
  orderedAt?: string;
  items?: SaleOrderItem[];
  paymentAllocations?: PaymentAllocation[];
  /** Pieces he already had before he bought them: a cancel leaves them with him (§4, owner 2026-12-30). From the detail. */
  heldBeforeSale?: string;
  /** The sale's instalment plan, from the detail (§7, 2026-10-16). */
  contractPlan?: ContractSale['contractPlan'];
  /**
   * Samples left at a shop (§4, samples at shops), worked out by the API:
   * units out, the day left, days since, the reminder day. Null for an order
   * that never was samples.
   */
  samples?: {
    open: boolean;
    unitsOut: string;
    leftOn: string;
    daysAtShop: number;
    reminderOn: string;
    remindedAt: string | null;
    decidedAt: string | null;
    /** The sales its units went into (§4, owner 2026-10-27), from the detail. */
    soldInto?: { id: string; orderNo: string }[];
  } | null;
}

interface PaymentAllocation {
  id: string;
  paymentId: string;
  amount: number;
  /** The day it was paid from his balance (§7c); null when it was paid as the money came in. */
  appliedOn?: string | null;
  payment?: PaymentRecord;
}

export interface SaleOrderItem {
  id: string;
  productId: string;
  product?: { name: string; nameAr?: string | null; sku: string };
  quantity: number;
  unitPrice: number;
  discount: number;
  lineTotal?: number | string;
  /** Bought from this samples order (§4, owner 2026-10-27), from the detail. */
  fromSamplesOrder?: { id: string; orderNo: string } | null;
  /** The line now (§4, 2026-10-22), from the API: units back and held, price and worth now. */
  returnedQty?: string;
  heldQty?: string;
  soldUnitPrice?: string;
  unitPriceNow?: string;
  priceCut?: boolean;
  lineValueNow?: string;
  allocatedQty: number;
  allocations?: {
    id: string;
    inventoryBatchId?: string;
    qty: number;
    unitCostEgp?: number | string;
    cogsEgp?: number | string;
    batch?: { batchNo: string };
    /** The batch as a person knows it: its cycle and the day it was checked in. */
    inventoryBatch?: { createdAt?: string; cycle?: { code: string } | null } | null;
  }[];
}

interface PaymentRecord {
  id: string;
  amount: number;
  method: string;
  reference: string;
  receivedOn: string;
  /** RECORDED, or REVERSED: money taken back pays nothing. */
  status?: string;
}

/** Statuses an order's balance is counted in (§7a); a returned or cancelled one owes nothing. */
const OWED = ['CONFIRMED', 'PARTIALLY_PAID', 'PAID'];

const cents = toCents;

export interface OrderActions {
  /** `payFromBalance`: use the money he has with us first (§7c). */
  onConfirm: (payFromBalance: boolean) => void;
  onConfirmPaid: (payFromBalance: boolean) => void;
  onCancel: () => void;
  onRecordReturn: () => void;
  onRecordPayment: () => void;
  onContract: () => void;
  onAdjustPrice: () => void;
  onSamplesBuying: () => void;
  onSamplesReturned: () => void;
  onSamplesWriteOff: () => void;
}

/**
 * One order (§4), money first (owner's pick 2026-12-22): what it is worth,
 * what was paid and what is still owed across the top; its items on one side,
 * each opening on its stock and cost, and everything that happened on the
 * other; one main button, a second beside it, the rest under More.
 *
 * It draws the order and names what may be done; the page does it.
 */
export function OrderDetailsDialog({
  order,
  loaded,
  saving,
  onClose,
  ...actions
}: {
  /** The whole order once it has arrived, the list's row until then. */
  order: SaleOrder;
  /** `order` is the whole order: only it knows its payments and its plan. */
  loaded: boolean;
  /** A confirm in flight, and which: both buttons wait, so one click cannot follow the other. */
  saving: 'confirm' | 'paid' | null;
  onClose: () => void;
} & OrderActions) {
  const t = useTranslations('sales');
  const { formatDate } = useDateFormat();
  const history = useOrderHistory(order.id);
  const samples = isSamplesStatus(order.status);
  const draft = order.status === 'DRAFT';
  // His money with us, for a draft about to be confirmed (§7c, owner 2026-12-30).
  const canUseBalance = draft && !order.customer?.isWalkIn && order.currency === 'EGP';
  const { balance, isFirstLoad } = useCustomerBalance(order.customerId, canUseBalance);
  const [useBalance, setUseBalance] = useState(true);
  const creditCents = canUseBalance ? toCents(balance?.balance) : 0;
  const offersBalance = creditCents > 0 && cents(order.total) > 0;
  const footer = useOrderFooter({ order, loaded, saving, waiting: isFirstLoad, payFromBalance: offersBalance && useBalance, ...actions });

  return (
    <Dialog
      title={order.orderNo}
      titleEnd={<OrderStatusBadge status={order.status} order={order} />}
      description={
        <span className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="font-semibold text-foreground">
            {order.customer?.isWalkIn ? t('walkInCustomer') : <LatinText>{order.customer?.displayName ?? '—'}</LatinText>}
          </span>
          {order.branch && <span>· <LatinText>{order.branch.name}</LatinText></span>}
          <span>· {formatDate(order.orderedAt ?? order.createdAt)}</span>
          <span>· {order.channel === 'B2B' ? t('b2b') : t('b2c')}</span>
        </span>
      }
      onClose={onClose}
      size="xl"
      sheet="full"
      cardProps={{ 'data-testid': 'order-details' }}
      footer={footer}
    >
      <div className="space-y-5">
        {/* Samples at a shop (§4): where they are, since when, the reminder. */}
        {order.samples && <SamplesPanel order={order} />}
        {!samples && <MoneyStrip order={order} loaded={loaded} />}
        {/* Below cost (§4, 2026-10-11): the confirm step says it again, and Confirm still goes through. */}
        {draft && <DraftBelowCost order={order} />}
        {offersBalance && (
          <PayFromBalance
            totalCents={cents(order.total)}
            balanceCents={creditCents}
            on={useBalance}
            onChange={setUseBalance}
            canPayRest
            disabled={saving !== null}
          />
        )}

        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section>
            <h3 className="mb-1 text-sm font-semibold text-foreground">
              {t('items')} <span className="text-xs font-normal text-muted-foreground">· {t('details.openHint')}</span>
            </h3>
            {(order.items ?? []).length === 0 ? (
              <EmptyState size="compact" icon={Package} title={t('noItemsTitle')} description={t('noItemsHint')} />
            ) : (
              <ul className="divide-y divide-border border-b border-border">
                {order.items!.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    order={order}
                    past={history.data?.products.find((p) => p.saleItemId === item.id)}
                  />
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="mb-3 text-sm font-semibold text-foreground">{t('details.happened')}</h3>
            <OrderHistory orderId={order.id} currency={order.currency} draft={draft} />
          </section>
        </div>
      </div>
    </Dialog>
  );
}

/** Total, paid, still owed. Every figure is the API's; the bar is only their share. */
function MoneyStrip({ order, loaded }: { order: SaleOrder; loaded: boolean }) {
  const t = useTranslations('sales');
  const tb = useTranslations('customerBalance');
  const moneyText = useMoneyText();
  const { formatAmount } = useNumberFormat();
  const locale = useLocale();
  const now = order.valueNowEgp ?? order.total;
  // Money still standing on the order; a reversed payment no longer pays it —
  // the invoice's own rule (`SalesService.invoice`).
  const paidCents = (order.paymentAllocations ?? [])
    .filter((a) => a.payment?.status !== 'REVERSED')
    .reduce((s, a) => s + cents(a.amount), 0);
  const balanceCents = fromBalanceCents(order.paymentAllocations);
  const owedCents = cents(order.outstanding);
  const counted = OWED.includes(order.status) && !order.customer?.isWalkIn;
  const share = paidCents + owedCents > 0 ? (paidCents / (paidCents + owedCents)) * 100 : 0;
  /** Why an order has no balance to show, in words. */
  const noBalance = order.customer?.isWalkIn
    ? t('walkInNoBalance')
    : order.status === 'DRAFT'
      ? t('notConfirmed')
      : t('details.closed');

  const figure = (value: number | string, tone = 'text-foreground') => (
    <p className={cn('flex flex-wrap items-baseline gap-x-1.5 tabular-nums', tone)} dir="ltr">
      <span className="apex-heading text-[clamp(0.875rem,4.4vw,1.25rem)] leading-tight font-extrabold sm:text-3xl">{formatAmount(value)}</span>
      <span className="text-xs text-muted-foreground">{order.currency}</span>
    </p>
  );
  const label = cn(statLabelFace(locale === 'ar'), 'text-muted-foreground');
  const cell = 'min-w-0 px-2 py-3 sm:px-4 rtl:[&>p[dir=ltr]]:justify-end';

  return (
    <div data-testid="order-money">
      <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-card">
        <div className={cell} data-testid="order-worth">
          <p className={label}>{t('total')}</p>
          {figure(now)}
        </div>
        <div className={cell} data-testid="order-paid">
          <p className={label}>{t('details.paid')}</p>
          {loaded ? figure(paidCents / 100, paidCents > 0 ? 'text-success' : undefined) : <Skeleton className="mt-1 h-6 w-20 max-w-full" />}
        </div>
        <div className={cell} data-testid="outstanding">
          <p className={label}>{counted ? t('details.stillOwed') : t('outstanding')}</p>
          {counted ? (
            figure(order.outstanding, owedCents > 0 ? 'text-info' : undefined)
          ) : (
            <p className="mt-1 text-sm font-semibold text-muted-foreground">{noBalance}</p>
          )}
        </div>
      </div>
      {counted && (
        <div aria-hidden="true" className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
          {loaded && <div className="h-full rounded-full bg-success" style={{ width: `${share}%` }} />}
        </div>
      )}
      {loaded && balanceCents > 0 && (
        <p data-testid="order-from-balance" className="mt-2 text-xs font-medium text-success">
          {tb('onOrder', { amount: moneyText(balanceCents) })}
        </p>
      )}
      {cents(now) !== cents(order.total) && (
        <p data-testid="sold-at" className="mt-2 text-xs text-muted-foreground">
          {t.rich('details.worthNow', { amount: () => <Money value={order.total} currency={order.currency} /> })}
        </p>
      )}
    </div>
  );
}

/**
 * One line: what it is and what it is worth now; open, what the shop started
 * with, sent back and holds, the price then and now, and the stock it was
 * filled from with what that cost.
 */
function ItemRow({ item, order, past }: { item: SaleOrderItem; order: SaleOrder; past?: HistoryProduct }) {
  const t = useTranslations('sales');
  const th = useTranslations('sales.history');
  const tsm = useTranslations('sales.samples');
  const locale = useLocale();
  const { formatAmount, formatNumber } = useNumberFormat();
  const [open, setOpen] = useState(false);
  const panel = useId();
  const name = localName(item.product, locale);
  const samples = isSamplesStatus(order.status);
  // Samples with no price noted: the quantity alone, not "× 0.00" (§4).
  const unpriced = samples && !(Number(item.unitPrice) > 0);
  const allocations = item.allocations ?? [];

  const facts: [key: string, label: string, value: ReactNode][] = [
    ['startedWith', th('startedWith'), formatNumber(past?.startedWith ?? item.quantity)],
    ['returned', th('returned'), formatNumber(past?.returned ?? item.returnedQty ?? 0)],
    ['holds', th('holds'), formatNumber(past?.holds ?? item.heldQty ?? item.quantity)],
  ];
  if (!unpriced) {
    facts.push(
      ['sold-at', th('soldAt'), <Money key="s" value={past?.soldAt ?? item.soldUnitPrice ?? item.unitPrice} currency={order.currency} />],
      ['price-now', th('priceNow'), <Money key="n" value={past?.priceNow ?? item.unitPriceNow ?? item.unitPrice} currency={order.currency} />],
    );
  }

  return (
    <li data-testid="order-item" data-item-id={item.id}>
      <div className="relative grid grid-cols-[minmax(0,1fr)_auto_1.25rem] items-start gap-x-3 py-3">
        {/* The whole row opens it, its name included; the product's page is a link inside. */}
        <button
          type="button"
          data-testid="order-item-toggle"
          aria-expanded={open}
          aria-controls={panel}
          aria-label={name}
          onClick={() => setOpen((o) => !o)}
          className="absolute -inset-x-2 inset-y-0 cursor-pointer rounded-lg hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
        />
        <div className="pointer-events-none relative min-w-0">
          <p className="line-clamp-3 text-sm font-semibold sm:line-clamp-2 break-words text-foreground" title={name}>
            <LatinText>{name}</LatinText>
          </p>
          <p data-testid="item-figures" className="text-xs text-muted-foreground tabular-nums">
            <LatinText dir="ltr" className="whitespace-nowrap">
              {unpriced ? item.quantity : `${item.quantity} × ${formatAmount(item.unitPrice)}`}
              {/* Lowered after the sale (§4): the price now follows, in the same
                  left-to-right run so the arrow points the same way in Arabic. */}
              {item.priceCut && item.unitPriceNow != null && ` → ${formatAmount(item.unitPriceNow)}`}
            </LatinText>
            {item.discount > 0 && (
              <>
                {' · '}
                <span className="whitespace-nowrap">
                  {t('discount')} <LatinText dir="ltr">- {formatAmount(item.discount)}</LatinText>
                </span>
              </>
            )}
          </p>
          <LineHeldNote line={item} />
          {item.fromSamplesOrder && (
            <p data-testid="item-from-sample" className="text-xs font-medium text-warning">
              {tsm('fromSampleTag', { orderNo: item.fromSamplesOrder.orderNo })}
            </p>
          )}
        </div>
        <div className="pointer-events-none relative text-end text-sm font-semibold text-foreground">
          {samples ? (
            <span className="text-xs font-normal text-muted-foreground">{tsm('noChargeCell')}</span>
          ) : (
            <LineTotalNow line={item} currency={order.currency} />
          )}
        </div>
        <ChevronDown
          aria-hidden="true"
          className={cn('pointer-events-none relative mt-0.5 h-5 w-5 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')}
        />
      </div>
      {open && (
        <div id={panel} data-testid="order-item-open" className="space-y-2 pb-4">
          <p className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <LatinText dir="ltr" truncate>{item.product?.sku}</LatinText>
            <Link
              href={`/${locale}/products/${item.productId}`}
              aria-label={`${t('details.openProduct')}: ${name}`}
              className="inline-flex min-h-11 shrink-0 items-center font-medium text-info underline-offset-2 hover:underline sm:min-h-0"
            >
              {t('details.openProduct')}
            </Link>
          </p>
          <dl className="grid grid-cols-3 gap-x-3 gap-y-2 rounded-lg bg-muted/50 px-3 py-2 text-xs sm:grid-cols-5 lg:grid-cols-3 xl:grid-cols-5">
            {facts.map(([key, label, value]) => (
              <div key={key} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium text-foreground tabular-nums" data-testid={`item-${key}`}>{value}</dd>
              </div>
            ))}
          </dl>
          {allocations.length === 0 ? (
            <EmptyState
              size="compact"
              icon={Package}
              title={t('noAllocationsTitle')}
              description={order.status === 'DRAFT' ? t('noAllocationsDraftHint') : undefined}
            />
          ) : (
            allocations.map((alloc) => <AllocationRow key={alloc.id} alloc={alloc} />)
          )}
        </div>
      )}
    </li>
  );
}

/**
 * The batch units came from and what they cost. That cost is the whole point
 * of tracking batches: it is the COGS this sale is charged and can never be
 * recomputed from today's prices.
 *
 * On a phone the row stacks: beside each other the text column was about 60px
 * at 320 and split "استُلمت" mid-word (UI re-check H1). The cost and the cycle
 * code each stay whole; the batch line itself wraps, between words only.
 */
function AllocationRow({ alloc }: { alloc: NonNullable<SaleOrderItem['allocations']>[number] }) {
  const t = useTranslations('sales');
  const { formatDate } = useDateFormat();
  const batch = alloc.inventoryBatch;
  return (
    <div
      data-testid="allocation-row"
      className="flex flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2.5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:gap-3"
    >
      <div className="flex min-w-0 items-start gap-2">
        <Package className="h-4 w-4 shrink-0 text-info" />
        <p className="min-w-0">
          {batch?.cycle?.code ? (
            <span data-testid="allocation-batch">
              <bdi dir="ltr" className="font-mono whitespace-nowrap text-foreground">{batch.cycle.code}</bdi>
              {batch.createdAt && <> · {t('batchCheckedIn', { date: formatDate(batch.createdAt) })}</>}
            </span>
          ) : (
            <span className="whitespace-nowrap">{t('batch')} <BatchRef id={alloc.inventoryBatchId} /></span>
          )}
          {alloc.unitCostEgp != null && (
            <>
              {' '}
              <span data-testid="allocation-unit-cost" className="whitespace-nowrap">
                · <Money value={alloc.unitCostEgp} /> {t('perUnitCost')}
              </span>
            </>
          )}
        </p>
      </div>
      <div
        data-testid="allocation-cogs"
        className="flex items-baseline justify-between gap-3 ps-6 sm:block sm:shrink-0 sm:ps-0 sm:text-end"
      >
        <p className="font-semibold text-foreground">× {alloc.qty}</p>
        {alloc.cogsEgp != null && (
          <p>
            <Money value={alloc.cogsEgp} /> {t('cogs')}
          </p>
        )}
      </div>
    </div>
  );
}

type Tone = 'main' | 'quiet' | 'danger';
interface Action {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  tone?: Tone;
  run?: () => void;
  href?: string;
  pending?: boolean;
  disabled?: boolean;
  title?: string;
}

const BUTTON: Record<Tone, string> = {
  main: 'bg-primary text-primary-foreground hover:bg-primary/90',
  quiet: 'border border-border bg-card text-foreground hover:bg-muted',
  danger: 'border border-destructive/40 bg-card text-destructive hover:bg-destructive/10',
};

function ActionButton({ action, tone, className }: { action: Action; tone: Tone; className?: string }) {
  const { icon: Icon } = action;
  const face = cn(
    'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10',
    BUTTON[tone],
    className,
  );
  if (action.href) {
    return (
      <Link href={action.href} data-testid={action.id} className={face}>
        <Icon className="h-4 w-4" />
        {action.label}
      </Link>
    );
  }
  return (
    <button
      type="button"
      data-testid={action.id}
      title={action.title}
      onClick={action.run}
      disabled={action.disabled}
      aria-busy={action.pending || undefined}
      className={face}
    >
      {action.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
      {action.label}
    </button>
  );
}

/** What this order offers: one main button, one beside it, the rest under More. Nothing to do → no bar. */
function useOrderFooter({
  order,
  loaded,
  saving,
  waiting,
  payFromBalance,
  ...on
}: {
  order: SaleOrder;
  loaded: boolean;
  saving: 'confirm' | 'paid' | null;
  /** Whether he has money with us is not known yet: confirming now would leave it unused without a word. */
  waiting: boolean;
  payFromBalance: boolean;
} & OrderActions): ReactNode {
  const t = useTranslations('sales');
  const tp = useTranslations('payments');
  const tsm = useTranslations('sales.samples');
  const locale = useLocale();
  const canWriteOff = useCan('sale.samplesWriteOff');
  const mayAgree = useCan('sale.contractPlan');
  const mayAdjust = useCan('sale.adjustPrice');
  const { status } = order;
  const more: Action[] = [];
  let main: Action | undefined;
  let second: Action | undefined;

  if (status === 'SAMPLES') {
    // Samples at the shop: what the shop decided, and nothing else (§4).
    main = { id: 'samples-buying', label: tsm('buying'), icon: PackageCheck, run: on.onSamplesBuying };
    more.push({ id: 'samples-returned', label: tsm('returned'), icon: Undo2, run: on.onSamplesReturned });
    if (canWriteOff) {
      more.push({ id: 'samples-write-off', label: tsm('writeOff'), icon: PackageX, tone: 'danger', run: on.onSamplesWriteOff });
    }
  } else if (status === 'DRAFT') {
    main = {
      id: 'order-confirm-paid', label: t('confirmAndPaid'), title: t('confirmAndPaidHint'), icon: Wallet,
      run: () => on.onConfirmPaid(payFromBalance), pending: saving === 'paid', disabled: saving !== null || waiting,
    };
    second = {
      id: 'order-confirm', label: t('confirm'), icon: CheckCircle,
      run: () => on.onConfirm(payFromBalance), pending: saving === 'confirm', disabled: saving !== null || waiting,
    };
  } else {
    if (canTakePayment(order)) {
      main = { id: 'order-record-payment', label: tp('recordPayment'), icon: Wallet, run: on.onRecordPayment };
    }
    // A confirmed sale has an invoice / delivery note; a draft is not a sale
    // yet, a cancelled order never happened, and samples are not one (§4).
    if (status !== 'CANCELLED' && !isSamplesStatus(status)) {
      second = { id: 'order-invoice', label: t('invoice.open'), icon: FileText, href: `/${locale}/sales/${order.id}/invoice` };
    }
    if (OWED.includes(status)) {
      more.push({ id: 'order-return', label: t('recordReturn'), icon: Undo2, run: on.onRecordReturn });
    }
  }
  // No cancel for a partially paid order. Money has come in against it, and
  // cancelling would leave that payment attached to a dead order — collected,
  // clearing nothing, unusable anywhere else. Record a return, which moves the
  // goods, the cost and the cash together.
  //
  // Paid only from his balance is not that (§7c, owner 2026-12-30): no cash
  // came for this order, so cancelling puts the money back on his balance.
  const standing = (order.paymentAllocations ?? []).filter((a) => a.payment?.status !== 'REVERSED');
  const onlyFromBalance =
    loaded && (status === 'PARTIALLY_PAID' || status === 'PAID') && standing.length > 0 && standing.every((a) => a.appliedOn);
  if (status === 'DRAFT' || status === 'CONFIRMED' || onlyFromBalance) {
    more.push({ id: 'order-cancel', label: t('cancel'), icon: Ban, tone: 'danger', run: on.onCancel, disabled: saving !== null });
  }
  // A menu of one with nothing beside the main button is only a detour.
  if (!second && more.length === 1) second = more.pop();
  // Only once the order has said whether it has its plan: the list's row does
  // not know, and would offer a second one.
  const contract = loaded && (Boolean(order.contractPlan) || (mayAgree && canAgreeContract(order)));
  const adjust = loaded && mayAdjust && canOfferPriceAdjustment(order);

  if (!main && !second && more.length === 0 && !contract && !adjust) return null;
  return (
    <div data-testid="order-actions" className="flex w-full flex-wrap items-center gap-2 sm:gap-3">
      {(more.length > 0 || contract || adjust) && (
        <MoreMenu>
          {contract && <ContractButton sale={order} onAgree={on.onContract} />}
          {adjust && <AdjustPriceButton sale={order} onOpen={on.onAdjustPrice} />}
          {more.map((a) => (
            <ActionButton key={a.id} action={a} tone={a.tone ?? 'quiet'} />
          ))}
        </MoreMenu>
      )}
      {second && <ActionButton action={second} tone={second.tone ?? 'quiet'} className="max-sm:flex-1 sm:ms-auto" />}
      {/* On a phone it takes the first row to itself. */}
      {main && (
        <ActionButton action={main} tone="main" className={cn('max-sm:order-first max-sm:w-full', !second && 'sm:ms-auto')} />
      )}
    </div>
  );
}

/** The rest of the order's actions. It closes as one is chosen, and hands the focus back to its own button first. */
function MoreMenu({ children }: { children: ReactNode }) {
  const t = useTranslations('sales');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const chosen = useRef(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          ref={trigger}
          type="button"
          data-testid="order-more"
          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted max-sm:flex-1 sm:min-h-10"
        >
          {t('details.more')}
          <ChevronDown aria-hidden="true" className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        data-testid="order-more-menu"
        onCloseAutoFocus={(e) => {
          // The pop-up the choice opened has the focus; do not take it back.
          if (chosen.current) e.preventDefault();
          chosen.current = false;
        }}
        // The choice's own pop-up returns the focus to whatever had it as it
        // opened, so that must be More, not a menu item that is about to go. On the way
        // up, after the choice has run: moving the focus shuts the menu at once,
        // and on the way down that took the item away before its own click.
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('button:not(:disabled)')) return;
          chosen.current = true;
          trigger.current?.focus();
          setOpen(false);
        }}
        className="flex w-60 flex-col p-1.5 [&_button]:min-h-11 [&_button]:w-full [&_button]:justify-start [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-3 [&_button]:hover:bg-muted"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Where samples are (§4, samples at shops): the shop and the day they were
 * left, how long ago, and the day the reminder is due — or, once decided,
 * what happened. A sale that began as samples says so in one line.
 */
function SamplesPanel({ order }: { order: SaleOrder }) {
  const tsm = useTranslations('sales.samples');
  const t = useTranslations('sales');
  const locale = useLocale();
  const { formatDate } = useDateFormat();
  const s = order.samples!;
  const shop = order.customer?.isWalkIn ? t('walkInCustomer') : order.customer?.displayName ?? '—';
  // The sales that bought its units (§4, owner 2026-10-27), as one list.
  const soldInto = s.soldInto?.length
    ? new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(s.soldInto.map((o) => o.orderNo))
    : null;
  if (order.status === 'SAMPLES') {
    return (
      <div
        data-testid="samples-panel"
        className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground"
      >
        <p className="flex items-center gap-2 font-medium">
          <PackageOpen className="h-4 w-4 shrink-0 text-warning" />
          <span className="min-w-0">{tsm('atShopTitle', { shop, date: formatDate(s.leftOn) })}</span>
        </p>
        <p className="mt-1" data-testid="samples-panel-figures">
          {tsm('badge', { units: Number(s.unitsOut) })} · {tsm('leftAgo', { days: s.daysAtShop })} ·{' '}
          {s.remindedAt ? tsm('reminderSent') : tsm('reminderOn', { date: formatDate(s.reminderOn) })}
        </p>
        <p className="mt-1 text-xs">{tsm('atShopHint')}</p>
        {soldInto && (
          <p data-testid="samples-panel-sold-into" className="mt-1 text-xs">
            {tsm('partSoldInto', { orders: soldInto })}
          </p>
        )}
      </div>
    );
  }
  const decided = s.decidedAt ? formatDate(s.decidedAt) : '—';
  const text =
    order.status === 'SAMPLES_RETURNED'
      ? tsm('returnedDone', { date: decided })
      : order.status === 'SAMPLES_WRITTEN_OFF'
      ? tsm('writtenOffDone', { date: decided })
      : order.status === 'SAMPLES_BOUGHT'
      ? tsm('boughtInto', { date: decided, orders: soldInto ?? '—' })
      : tsm('boughtFrom', { date: formatDate(s.leftOn) });
  return (
    <p data-testid="samples-panel" className="rounded-lg bg-muted px-4 py-2 text-xs text-muted-foreground">
      {text}
    </p>
  );
}

/**
 * A draft about to be confirmed, checked against what its goods cost now —
 * the stock may have moved since it was written. A warning above Confirm,
 * never in its way.
 */
function DraftBelowCost({ order }: { order: { currency: string; items?: SaleOrderItem[] } }) {
  const items = order.items ?? [];
  const result = usePriceCheck(items, order.currency);
  const locale = useLocale();
  return (
    <BelowCostSummary
      result={result}
      names={items.map((i) => localName(i.product, locale))}
    />
  );
}
