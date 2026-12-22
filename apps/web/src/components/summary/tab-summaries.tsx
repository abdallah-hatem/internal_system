'use client';

import { useTranslations } from 'next-intl';
import { Banknote, Boxes, DollarSign, HandCoins, Package, RotateCcw, ShoppingCart, TrendingUp, Users, Wallet } from '@/components/ui/icons';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Money } from '@/components/ui/money';
import { SummaryStrip, SUMMARY_MAX, type SummaryCard } from '@/components/ui/summary-strip';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { mostProfitableCycles } from '@/components/analytics/analytics-top';
import { useToCollect } from '@/components/dashboard/to-collect';
import { useNumberFormat } from '@/lib/numbers';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { profitRowHref, profitRowLabel, useRemainderLabel } from '@/lib/cycle-options';

/**
 * The summary at the top of Cycles, Products, Inventory, Sales, Customers and
 * Payments (owner 2026-10-18, reshaped 2026-10-22). Each reads an analytics
 * endpoint and shows its figures as given — cycle profitability, the
 * dashboard's product and stock counts, top orders, the customer and payment
 * summaries — so a figure here is the figure there (rule 11). Every card is
 * drawn as the dashboard's tiles are, its chip in the tone of what it counts
 * (stat-head.tsx): money in emerald, stock violet, customers cobalt as the
 * dashboard's To collect.
 */

/** One line of GET /analytics/cycle-profitability. */
export interface CycleProfitRow {
  cycleId: string;
  cycleCode: string;
  /** A remainder's own row names its parent (§8, 2026-12-01). */
  kind?: 'MAIN' | 'REMAINDER';
  parent?: { id: string; code: string } | null;
  profit: number;
  roiPct: number | null;
}


/** One side of GET /analytics/top-orders. */
export interface TopOrder {
  orderId: string;
  orderNo: string;
  customer: { id: string; displayName: string; isWalkIn?: boolean } | null;
  revenueEgp: number;
  units: number;
  lines: number;
  /** Kinds of product on the order; absent from an API before 2026-10-22. */
  products?: number;
}
export interface TopOrders {
  mostRevenue: TopOrder | null;
  mostUnits: TopOrder | null;
}

/** The API's `{ data }` envelope, unwrapped as the other screens do. */
const rows = <T,>(r: { data: { data?: unknown } }) => (r.data.data ?? r.data) as T;
const UNITS = { maximumFractionDigits: 3 } as const;

/**
 * The three most profitable cycles. A cycle that has not made money is not
 * "top-earning", so a loss or a zero never takes a card (GUESS, as the
 * zero-sales rule on Top products).
 */
export function topEarningCycles<T extends CycleProfitRow>(list: readonly T[]): T[] {
  return mostProfitableCycles(list.filter((c) => c.profit > 0)).slice(0, SUMMARY_MAX);
}

/** Cycles: the most profitable, from the list's own profitability query (same key, one request). */
export function CyclesSummary() {
  const t = useTranslations('tabSummary');
  const { formatNumber } = useNumberFormat();
  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'cycle-profitability'],
    queryFn: () => api.get('/analytics/cycle-profitability').then(rows<CycleProfitRow[]>),
  });
  const remainderLabel = useRemainderLabel();
  const cards: SummaryCard[] = topEarningCycles(Array.isArray(data) ? data : []).map((c, i) => ({
    key: c.cycleId,
    label: t('cycleRank', { rank: formatNumber(i + 1) }),
    // A remainder's own row (§8, 2026-12-01): its parent's code, its parent's page.
    subject: profitRowLabel(c, remainderLabel),
    value: <Money value={c.profit} className="text-success" currencyClassName={STAT_CURRENCY} />,
    sub: c.roiPct == null ? undefined : t('roi', { pct: formatNumber(c.roiPct, { maximumFractionDigits: 1 }) }),
    href: profitRowHref(c),
    icon: TrendingUp,
    tone: 'profit',
  }));
  return <SummaryStrip cards={cards} isLoading={isLoading} label={t('cyclesLabel')} testId="cycles-summary" />;
}

/** GET /analytics/stock-summary: the dashboard's product count and units in stock. */
export interface StockSummaryData {
  totalProducts: number;
  unitsInStock: number;
}

/** The two stock cards: a count of products and the units they hold, in the dashboard's Stock tone. */
function stockCards(
  t: (key: 'products' | 'unitsInStock') => string,
  formatNumber: ReturnType<typeof useNumberFormat>['formatNumber'],
  figures: { products: number; unitsInStock: number; productsSub: string; unitsSub: string },
): SummaryCard[] {
  return [
    {
      key: 'products',
      label: t('products'),
      value: formatNumber(figures.products),
      sub: figures.productsSub,
      href: '/products',
      icon: Package,
      tone: 'stock',
    },
    {
      key: 'units-in-stock',
      label: t('unitsInStock'),
      value: formatNumber(figures.unitsInStock, UNITS),
      sub: figures.unitsSub,
      href: '/inventory',
      icon: Boxes,
      tone: 'stock',
    },
  ];
}

/**
 * Inventory: how many products there are and how many units are on the shelf
 * (owner 2026-10-22, replacing the best sellers) — the dashboard's Units in
 * stock, in its icon and colour.
 */
export function StockSummary({ testId = 'stock-summary' }: { testId?: string }) {
  const t = useTranslations('tabSummary');
  const { formatNumber } = useNumberFormat();
  const { data, isLoading } = useQuery({
    queryKey: ['inventory', 'stock-summary'],
    queryFn: () => api.get('/analytics/stock-summary').then(rows<StockSummaryData>),
  });
  const cards: SummaryCard[] = data
    ? stockCards(t, formatNumber, {
        products: data.totalProducts,
        unitsInStock: data.unitsInStock,
        productsSub: t('productsSub'),
        unitsSub: t('unitsInStockSub'),
      })
    : [];
  return (
    <SummaryStrip
      cards={cards}
      isLoading={isLoading}
      label={t('stockLabel')}
      testId={testId}
      skeletonCount={2}
      skeletonSubject={false}
    />
  );
}

/** GET /products/summary: the products the list's filters match, and their units in stock. */
export interface ProductsSummaryData {
  products: number;
  unitsInStock: number;
}

/**
 * Products: how many products the list's search, category and status match,
 * and how many units they hold on the shelf (owner 2026-10-28: "cards that
 * respond to filter") — worked out by the server for the whole filtered set,
 * never summed from the page on screen (LEARNINGS).
 *
 * `filters` are the API parameters the table sends, without its page
 * (`list.exportParams`), so both ask for the same products. The cards are
 * keyed by them alone. Keep the card frames mounted while a filter loads,
 * masking only the previous counts. A change to any product (the `products` key)
 * refreshes them with the table.
 */
export function ProductsSummary({
  filters,
  testId = 'products-summary',
}: {
  filters: Record<string, string | number>;
  testId?: string;
}) {
  const t = useTranslations('tabSummary');
  const { formatNumber } = useNumberFormat();
  const { data, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['products', 'summary', filters],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/products/summary', { params: filters }).then(rows<ProductsSummaryData>),
    // Read again on every visit, as the table is (useServerList).
    staleTime: 0,
  });
  // A count of 0 is shown, not hidden: "nothing matches" is the answer.
  const cards: SummaryCard[] = data
    ? stockCards(t, formatNumber, {
        products: data.products,
        unitsInStock: data.unitsInStock,
        productsSub: t('productsMatchSub'),
        unitsSub: t('unitsHeldSub'),
      })
    : [];
  return (
    <SummaryStrip
      cards={isPlaceholderData ? cards.map((card) => ({ ...card, value: '—' })) : cards}
      isLoading={isLoading}
      label={t('stockLabel')}
      testId={testId}
      skeletonCount={2}
      skeletonSubject={false}
    />
  );
}

/**
 * Sales: the sale that brought in the most and the one that sent out the
 * most units, all time and whatever the list is filtered to (owner
 * 2026-12-01). Under the `sales` key so every change to a sale (confirm,
 * cancel, return) refreshes it with the list.
 */
export function SalesSummary({ onOpen }: { onOpen: (orderId: string) => void }) {
  const t = useTranslations('tabSummary');
  const ts = useTranslations('sales');
  const { formatNumber } = useNumberFormat();
  const { data, isLoading } = useQuery({
    // No filter of the list is sent: the cards are all time (owner 2026-12-01).
    queryKey: ['sales', 'top-orders'],
    queryFn: () => api.get('/analytics/top-orders').then(rows<TopOrders>),
  });
  const buyer = (o: TopOrder) => (o.customer?.isWalkIn ? ts('walkInCustomer') : o.customer?.displayName ?? '—');
  const cards: SummaryCard[] = [];
  if (data?.mostRevenue) {
    const o = data.mostRevenue;
    cards.push({
      key: 'most-revenue',
      label: t('mostRevenue'),
      subject: o.orderNo,
      value: <Money value={o.revenueEgp} currencyClassName={STAT_CURRENCY} />,
      sub: <bdi>{buyer(o)}</bdi>,
      onClick: () => onOpen(o.orderId),
      icon: DollarSign,
      tone: 'money',
    });
  }
  if (data?.mostUnits) {
    const o = data.mostUnits;
    cards.push({
      key: 'most-units',
      label: t('mostUnits'),
      subject: o.orderNo,
      value: t('units', { units: formatNumber(o.units, UNITS) }),
      // Kinds of product, not order lines (owner 2026-10-22: "products instead").
      sub: t('productKinds', { count: o.products ?? o.lines, products: formatNumber(o.products ?? o.lines) }),
      onClick: () => onOpen(o.orderId),
      icon: ShoppingCart,
      tone: 'stock',
    });
  }
  return (
    <SummaryStrip cards={cards} isLoading={isLoading} label={t('salesLabel')} testId="sales-summary" skeletonCount={2} />
  );
}

/** GET /analytics/customer-summary. */
export interface CustomerSummaryData {
  totalCustomers: number;
  topPayer: { customerId: string; displayName: string; paidEgp: number } | null;
}

/**
 * Customers: how many there are, and the one who has paid the most, all time
 * (owner 2026-10-22). Under the `customers` key so a new customer refreshes it.
 */
export function CustomersSummary() {
  const t = useTranslations('tabSummary');
  const { formatNumber } = useNumberFormat();
  const { data, isLoading } = useQuery({
    queryKey: ['customers', 'customer-summary'],
    queryFn: () => api.get('/analytics/customer-summary').then(rows<CustomerSummaryData>),
  });
  const cards: SummaryCard[] = [];
  if (data) {
    cards.push({
      key: 'customers',
      label: t('customers'),
      value: formatNumber(data.totalCustomers),
      sub: t('customersSub'),
      icon: Users,
      tone: 'owed',
    });
    if (data.topPayer) {
      cards.push({
        key: 'top-payer',
        label: t('topPayer'),
        subject: data.topPayer.displayName,
        value: <Money value={data.topPayer.paidEgp} currencyClassName={STAT_CURRENCY} />,
        sub: t('allTime'),
        href: `/customers/${data.topPayer.customerId}`,
        icon: HandCoins,
        tone: 'money',
      });
    }
  }
  return (
    <SummaryStrip
      cards={cards}
      isLoading={isLoading}
      label={t('customersLabel')}
      testId="customers-summary"
      skeletonCount={2}
      skeletonSubject={[false, true]}
    />
  );
}

/** GET /analytics/payment-summary. */
export interface PaymentSummaryData {
  largest: {
    paymentId: string;
    amount: number;
    currency: string;
    receivedOn: string;
    reference: string | null;
    method: string | null;
    customer: { id: string; displayName: string; isWalkIn?: boolean } | null;
  } | null;
  /** This calendar month in Cairo, by the day received. */
  month: { from: string; to: string; received: MonthOfPayments; reversed: MonthOfPayments };
}

interface MonthOfPayments {
  count: number;
  totals: { currency: string; amount: string }[];
}

/** The first currency big, any other beside it in words: dirhams are never added to pounds. */
function bigFirst(totals: readonly { currency: string; amount: string }[]) {
  const [first = { currency: 'EGP', amount: '0' }, ...rest] = totals;
  return { first, rest };
}

/**
 * Payments (owner 2026-12-22, design B): what came in this month, the largest
 * payment standing and who paid it (owner 2026-10-22), what is still owed — the
 * dashboard's To collect, one query — and what was received this month and
 * reversed. Under the `payments` key so a payment recorded or reversed refreshes it.
 */
export function PaymentsSummary() {
  const t = useTranslations('tabSummary');
  const ts = useTranslations('sales');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const { data, isLoading } = useQuery({
    queryKey: ['payments', 'payment-summary'],
    queryFn: () => api.get('/analytics/payment-summary').then(rows<PaymentSummaryData>),
  });
  const owed = useToCollect();
  const figure = (amount: number | string, currency = 'EGP') => ({
    value: <Money value={amount} currency={currency} currencyClassName={STAT_CURRENCY} />,
    fit: { text: formatNumber(Number(amount), { minimumFractionDigits: 2 }), currency: true },
  });
  const day = (d: string) => formatDate(`${d}T12:00:00Z`);
  const p = data?.largest;
  const month = data?.month;
  const cards: SummaryCard[] = [];
  if (month) {
    const { first, rest } = bigFirst(month.received.totals);
    cards.push({
      key: 'in-this-month',
      label: t('inThisMonth'),
      ...figure(first.amount, first.currency),
      sub: (
        <>
          {t('sinceDay', { day: day(month.from) })}
          {rest.map((r) => <span key={r.currency}> + <Money value={r.amount} currency={r.currency} /></span>)}
        </>
      ),
      icon: Banknote,
      tone: 'money',
    });
  }
  if (p) {
    cards.push({
      key: 'largest-payment',
      label: t('largestPayment'),
      ...figure(p.amount, p.currency),
      sub: (
        <>
          <bdi>{p.customer?.isWalkIn ? ts('walkInCustomer') : (p.customer?.displayName ?? '—')}</bdi>
          {' · '}
          <bdi>{day(p.receivedOn)}</bdi>
          {p.method && ` · ${codeLabel('paymentMethod', p.method)}`}
        </>
      ),
      href: p.customer && !p.customer.isWalkIn ? `/customers/${p.customer.id}` : undefined,
      icon: Wallet,
      tone: 'money',
    });
  }
  if (owed.data) {
    cards.push({
      key: 'still-owed',
      label: t('stillOwed'),
      ...figure(owed.data.totalOwed),
      sub: t('acrossCustomers', { count: owed.data.customers, n: formatNumber(owed.data.customers) }),
      icon: HandCoins,
      tone: 'owed',
    });
  }
  if (month) {
    const { first, rest } = bigFirst(month.reversed.totals);
    cards.push({
      key: 'reversed',
      label: t('reversed'),
      ...figure(first.amount, first.currency),
      sub: (
        <>
          {t('reversedCount', { count: month.reversed.count, n: formatNumber(month.reversed.count) })}
          {rest.map((r) => <span key={r.currency}> + <Money value={r.amount} currency={r.currency} /></span>)}
        </>
      ),
      icon: RotateCcw,
      tone: 'loss',
    });
  }
  return (
    <SummaryStrip
      cards={cards}
      isLoading={isLoading || owed.isLoading}
      label={t('paymentsLabel')}
      testId="payments-summary"
      max={4}
      skeletonCount={4}
      skeletonSubject={false}
    />
  );
}
