'use client';
import { LatinText } from '@/components/ui/latin-text';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';

import { Suspense } from 'react';
import { useTranslations } from 'next-intl';
import { useLocalName } from '@/lib/localized-name';
import { useQuery } from '@tanstack/react-query';
import { useCan } from '@/lib/can';
import { api } from '../../../lib/api';
import { useNumberFormat } from '@/lib/numbers';
import { useDateFormat } from '@/lib/dates';
import { useAuth } from '../../../lib/auth-context';
import { EmptyState } from '../../../components/ui/empty-state';
import { QuickActions } from '../../../components/dashboard/quick-actions';
import { StatTile, StatTileSkeleton, type StatTileBadge, type StatTone } from '../../../components/dashboard/stat-tile';
import { FigureRow, FigureRowSkeleton } from '../../../components/dashboard/figure-row';
import { DashboardGreeting } from '../../../components/dashboard/greeting';
import { NeedsAttention, type AttentionSlot } from '../../../components/dashboard/needs-attention';
import { signTone } from '../../../components/ui/stat-head';
import { useProfitPill } from '../../../components/dashboard/profit-pill';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '../../../components/ui/skeleton';
import {
  ATTENTION_TILES,
  HEADLINE_TILES,
  RIGHT_NOW_ROWS,
  THIS_MONTH_ROWS,
  dashboardView,
  tileHref,
  PNL_THIS_MONTH_HREF,
  type TileKey,
} from '../../../components/dashboard/dashboard-model';
import { ToCollect, isOverdue, useToCollect } from '../../../components/dashboard/to-collect';
import { ComingPayments, openBillHere } from '../../../components/dashboard/coming-payments';
import { BillWindows } from '../../../components/bills/bill-windows';
import { billHref, daysUntil, useComingPayments } from '../../../components/bills/bills';
import { Button } from '../../../components/ui/button';
import { Money } from '../../../components/ui/money';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import {
  TrendingUp, Package, AlertTriangle, DollarSign,
  Activity, PackageSearch, Route, CalendarClock, Wallet, Clock, Receipt, Banknote, HandCoins, Store,
  type IconComponent, ArrowRight } from '@/components/ui/icons';

// ─── Types ────────────────────────────────────────────────────────────
/** This calendar month in Cairo — Analytics' profit and loss This month, figure for figure. */
interface MonthFigures {
  from: string;
  to: string;
  revenue: number;
  collected: number;
  netProfit: number;
  expenses: number;
}

interface DashboardData {
  totalRevenue: number;
  totalExpenses: number;
  totalCashIn?: number;
  /**
   * Paid by customers less cash refunded, all time (owner 2026-11-06,
   * api `common/cash-from-sales.ts`). The API still sends `cashOnHand`, for
   * the assistant and the invariant tests; the dashboard no longer shows it.
   */
  cashFromSalesEgp?: number;
  /** What of that cash is still customers' own: their balances with us (§7c, owner 2026-12-30). */
  customersMoneyEgp?: number;
  /** Pieces marked missing that nobody has said the fate of, and the one missing longest (§1, owner 2026-12-30). */
  missingGoods?: {
    pieces: number;
    records: number;
    first: { cycleId: string; cycleCode: string; product: string; productAr?: string | null } | null;
  };
  /** Samples at shops longer than the server's limit, and the order out longest (§12, owner 2026-12-30). */
  samplesTooLong?: {
    units: number;
    orders: number;
    moreThanDays: number;
    first: { orderId: string; shop: string; days: number } | null;
  };
  /**
   * The profit inside that cash, and the rest still to come with what is owed
   * (owner 2026-11-06, api `common/profit-on-collected.ts`).
   */
  profitOnCollectedEgp?: number;
  profitToCollectEgp?: number;
  /** Absent from an API older than 2026-10-23: This month then reads zeros, never all time. */
  month?: MonthFigures;
  netProfit: number;
  activeCycles: number;
  inventoryValue: number;
  unitsInStock?: number;
  /** Units out at shops as samples and their landed cost: off the shelf, so not in the two above. Absent from an older API. */
  atShopsUnits?: number;
  atShopsValueEgp?: number;
  receivables: number;
  collected: number;
  lowStockAlerts: number;
  totalCustomers: number;
  totalProducts: number;
  /** What friends who paid suppliers are still owed (§18). */
  owedToLenders?: {
    lines: { currency: string; owed: string; rateToEgp: string | null; owedEgp: string | null }[];
    totalEgp: string;
    missingRate: boolean;
  };
}

interface TopProduct {
  productId: string;
  name: string;
  /** Shown on /ar when entered (BUSINESS_LOGIC §3); the API sends both names. */
  nameAr?: string | null;
  sku: string;
  totalQuantitySold: number;
  /** What it brought in, net of returns — the order the list is in. */
  revenueEgp: number;
  /** Profit over what the units sold cost (§12); null when nothing sold cost anything. */
  roiPct?: number | null;
}

// ─── Skeletons ────────────────────────────────────────────────────────

/** Three headlines across once their group has the room, the first a little wider; one under another below that; on a phone they swipe sideways in the dark cluster. */
const HEADLINE_GRID =
  'phone-swipe grid gap-3 sm:gap-4 @[44rem]:grid-cols-[1.25fr_1fr_1fr]';
/**
 * From a laptop up: what to act on over who to chase, beside the figures. The
 * last card of each side grows, so the two end level and a short card never
 * leaves a gap beside a tall one (owner 2026-12-22). One column before that,
 * with the figures ahead of who to chase.
 */
const BRIEFING_GRID = 'flex flex-col gap-4 @[56rem]:grid @[56rem]:grid-cols-[1.4fr_1fr]';
const ACT_ON_COLUMN = 'contents @[56rem]:flex @[56rem]:min-w-0 @[56rem]:flex-col @[56rem]:gap-4';

/**
 * One headed group of rows. The heading is what tells a reader whether a
 * figure is today's or this month's (owner 2026-10-23: "are the data
 * filtered or all time?"); This month's carries the way to its full account.
 */
function RowGroup({
  testId,
  title,
  withPnlLink = false,
  skeleton = false,
  children,
}: {
  testId: string;
  title: string;
  withPnlLink?: boolean;
  /** The figures have not arrived: the heading is real, the rows a skeleton. */
  skeleton?: boolean;
  children: React.ReactNode;
}) {
  const ta = useTranslations('analytics');
  return (
    <section data-testid={testId} aria-labelledby={`${testId}-title`}>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 id={`${testId}-title`} className="apex-heading text-lg font-extrabold text-card-foreground">
          {title}
        </h2>
        {withPnlLink && (
          <Link
            href={PNL_THIS_MONTH_HREF}
            data-testid="dashboard-pnl-link"
            className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-info hover:underline"
          >
            {ta('pnl.title')}
            <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Link>
        )}
      </div>
      {skeleton ? <SkeletonGroup>{children}</SkeletonGroup> : children}
    </section>
  );
}

const ROWS_CARD = 'min-w-0 space-y-4 rounded-[10px] border border-border bg-card p-4 sm:p-5';

/** The headline figures before they arrive, in the same grid. The page renders the one "Loading" announcement. */
function HeadlinesSkeleton() {
  return (
    <div className="@container">
      <SkeletonGroup className={HEADLINE_GRID}>
        {HEADLINE_TILES.map((key) => (
          <StatTileSkeleton key={key} size="headline" sub badge={key === 'netProfit' ? false : 'wide'} />
        ))}
      </SkeletonGroup>
    </div>
  );
}

/** The rows before they arrive, under their real headings. */
function RowsSkeleton() {
  const t = useTranslations('dashboard');
  return (
    <div className={ROWS_CARD}>
      <RowGroup testId="dashboard-right-now" title={t('rightNow')} skeleton>
        {RIGHT_NOW_ROWS.map((key) => <FigureRowSkeleton key={key} sub={key === 'stock'} />)}
      </RowGroup>
      <RowGroup testId="dashboard-this-month" title={t('thisMonth')} withPnlLink skeleton>
        {THIS_MONTH_ROWS.map((key) => <FigureRowSkeleton key={key} />)}
      </RowGroup>
    </div>
  );
}

/** The two figures beside a top product's bar keep their width, so the bars all end at one line. */
const TOP_REVENUE = 'min-w-[5.75rem] flex-shrink-0 text-end text-xs tabular-nums text-muted-foreground';
const TOP_ROI = 'min-w-[4.75rem] flex-shrink-0 text-end text-xs tabular-nums text-muted-foreground';

/** One top-product line, traced: name and the ranked figure, then the bar, the revenue and the ROI. */
function TopProductRowSkeleton() {
  return (
    <li data-testid="skeleton-row" className="py-2.5">
      <div className="flex items-center justify-between gap-3">
        <SkeletonText className="w-40" />
        <SkeletonText className="w-16" />
      </div>
      <div className="mt-1.5 flex items-center gap-3">
        <Skeleton className="h-1.5 flex-1 rounded-full" />
        <SkeletonText size="xs" className="w-[5.75rem]" />
        <SkeletonText size="xs" className="w-[4.75rem]" />
      </div>
    </li>
  );
}

/** "ROI 62.0%", green for a gain and red for a loss; a dash when there is no cost to measure against. */
function TopProductRoi({ roiPct }: { roiPct?: number | null }) {
  const t = useTranslations('dashboard');
  const { formatNumber } = useNumberFormat();
  return (
    <span data-testid="top-product-roi" className={TOP_ROI}>
      {t('roi')}{' '}
      {roiPct == null ? (
        '—'
      ) : (
        <bdi
          dir="ltr"
          className={cn('font-semibold', roiPct > 0 ? 'text-success' : roiPct < 0 ? 'text-destructive' : 'text-card-foreground')}
        >
          {formatNumber(roiPct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
        </bdi>
      )}
    </span>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────

export default function DashboardPage() {
  const t = useTranslations('dashboard');
  const ta = useTranslations('dashboard.attention');
  // Money tiles read as money: two decimals, grouped thousands, Latin digits.
  const { formatMoney: egp, formatNumber } = useNumberFormat();
  const { formatDate } = useDateFormat();
  const { user } = useAuth();
  const role = user?.role;
  // Only the roles the business-wide figures let in fetch them (dashboardView).
  const view = dashboardView(role);
  const { data: dashData, isPending: loadingDash, refetch: refetchDash } = useQuery<DashboardData>({
    queryKey: ['analytics', 'dashboard'],
    queryFn: () => api.get('/analytics/dashboard').then((r) => r.data.data ?? r.data),
    enabled: view === 'business',
  });

  // Units or revenue, as the person last chose (units by default).
  const nameOf = useLocalName();
  const { data: topProducts, isPending: loadingProducts } = useQuery({
    queryKey: ['analytics', 'top-products', 'dashboard'],
    queryFn: () => api.get('/analytics/top-products?limit=5&by=units').then((r) => r.data.data ?? r.data),
    enabled: view === 'business',
  });
  const collect = useToCollect(view === 'business');
  const seesPayments = useCan('comingPayments.read') && view === 'business';
  const coming = useComingPayments(seesPayments);

  // Read only once the figures are in: without them the page says so (below)
  // and draws none of these zeros.
  const data: DashboardData = dashData ?? {
    totalRevenue: 0,
    totalExpenses: 0,
    totalCashIn: 0,
    cashFromSalesEgp: 0,
    netProfit: 0,
    activeCycles: 0,
    inventoryValue: 0,
    receivables: 0,
    collected: 0,
    lowStockAlerts: 0,
    totalCustomers: 0,
    totalProducts: 0,
  };
  // The month's own figures from the server, never the all-time ones under a
  // This month heading, and never summed here (LEARNINGS).
  const month: Omit<MonthFigures, 'from' | 'to'> = data.month ?? { revenue: 0, collected: 0, netProfit: 0, expenses: 0 };

  const productList: TopProduct[] = Array.isArray(topProducts) ? topProducts : [];

  // Overdue comes from To collect's own totals. Null until it is known: a
  // request on its way or failed is not "nothing overdue".
  const overdueTotal = Number(collect.data?.totalOverdue ?? NaN);
  const overdue = Number.isFinite(overdueTotal) ? overdueTotal : null;

  const owedLines = data.owedToLenders?.lines ?? [];

  // Units can be fractional (metres, kilos), as everywhere else stock is counted.
  const units = formatNumber(Number(data.unitsInStock ?? 0), { maximumFractionDigits: 3 });
  // Samples out at shops are not on the shelf, so the Stock figure leaves them
  // out; they show beneath it, at landed cost, only while there are some
  // (owner 2026-12-01).
  const atShopsUnits = Number(data.atShopsUnits ?? 0);
  const atShopsLine =
    atShopsUnits > 0
      ? t('stockAtShops', {
          amount: egp(Number(data.atShopsValueEgp ?? 0)),
          count: atShopsUnits,
          n: formatNumber(atShopsUnits, { maximumFractionDigits: 3 }),
        })
      : null;
  const profitPill = useProfitPill();
  /** Customers' balances with us, inside Cash from sales; 0 when there are none, or it is not said. */
  const customersMoney = Math.max(0, Number(data.customersMoneyEgp ?? 0)) || 0;

  const figures: Record<
    TileKey,
    { label: string; value: string; icon: IconComponent; tone: StatTone; sub?: React.ReactNode; badge?: StatTileBadge }
  > = {
    // ── Right now ──
    // What customers paid, less the cash handed back for returns, all time —
    // the server's figure (owner 2026-11-06). It replaced Cash on hand, which
    // mixed the partners' funding, lender money and supplier payments with
    // sales. The second line says what it is; the pill beside the title, the
    // profit inside it (owner 2026-11-06, option B).
    cashFromSales: {
      label: t('cashFromSales'),
      value: egp(data.cashFromSalesEgp ?? 0),
      icon: Banknote,
      // Money in; more refunded than paid in reads as a loss.
      tone: signTone(data.cashFromSalesEgp ?? 0, 'money', 'loss'),
      // One line, as its skeleton: on a phone the words wrapped to two and the
      // first row came out taller than the skeleton traced. Cut at the edge,
      // the whole of it a hover away.
      // While some of it is still customers' own (§7c, owner 2026-12-30), that is
      // what the line says instead: it is not the partners' to share yet. The
      // same one line, so the row is as tall as its skeleton either way.
      sub: customersMoney ? (
        <span
          data-testid="cash-customers-money"
          className="block truncate"
          title={t.markup('customersMoney', { amount: () => egp(customersMoney) })}
        >
          {t.rich('customersMoney', { amount: () => <Money value={customersMoney} /> })}
        </span>
      ) : (
        <span data-testid="cash-from-sales-sub" className="block truncate" title={t('cashFromSalesSub')}>
          {t('cashFromSalesSub')}
        </span>
      ),
      badge: profitPill(data.profitOnCollectedEgp, 'collected'),
    },
    // What customers owe today: confirmed sales not fully paid. The pill is the
    // profit in it, as on Analytics' Sales cash; the second line, what of it is
    // behind on a payment plan.
    receivables: {
      label: t('toCollect'),
      value: egp(data.receivables),
      icon: Clock,
      tone: 'owed',
      badge: profitPill(data.profitToCollectEgp, 'toCome'),
      sub: (
        <span data-testid="receivables-overdue" className="block truncate">
          {overdue !== null ? (
            overdue > 0 ? t.rich('overdueOfIt', { amount: () => <Money value={overdue} /> }) : t('overdueNone')
          ) : collect.isPending ? (
            <Skeleton className="h-2.5 w-28 rounded" />
          ) : (
            t('overdueUnknown')
          )}
        </span>
      ),
    },
    // In each friend's currency — the debt itself — and in pounds at today's
    // rate, which is what paying it all today would cost (§18).
    owedToLenders: {
      label: t('owedToLenders'),
      value: egp(Number(data.owedToLenders?.totalEgp ?? 0)),
      icon: HandCoins,
      tone: 'debt',
      // One line, as its skeleton (2026-11-02). It wrapped — a line per two
      // currencies, two more for the no-rate note — and a full run's friends
      // (111,482.31 AED, 1,000.00 HKD with no rate) made the whole first row
      // 34px taller than its skeleton on the Mac and 50px on Linux, pushing
      // everything under it down when the figures landed. The currencies run
      // on one line and are cut at the tile's edge; all of them, and the note,
      // are a hover away and read out in full; a missing rate shows as a
      // warning sign in front. Each friend's own amounts are on Lenders, where
      // the tile leads.
      sub:
        owedLines.length === 0 ? (
          t('owedToLendersNone')
        ) : (
          <span
            className="flex min-w-0 items-center gap-1"
            title={[
              owedLines.map((l) => egp(l.owed, l.currency)).join(' · '),
              data.owedToLenders?.missingRate ? t('owedToLendersNoRate') : null,
            ].filter(Boolean).join('\n')}
          >
            {data.owedToLenders?.missingRate && (
              <>
                <AlertTriangle data-testid="owed-to-lenders-no-rate" className="size-3.5 shrink-0 text-short" aria-hidden="true" />
                <span className="sr-only">{t('owedToLendersNoRate')}</span>
              </>
            )}
            <span className="min-w-0 truncate" data-testid="owed-to-lenders-lines">
              {owedLines.map((l, i) => (
                <span key={l.currency}>
                  {i > 0 && ' · '}
                  <Money value={l.owed} currency={l.currency} />
                </span>
              ))}
            </span>
          </span>
        ),
    },
    // One Stock figure (owner 2026-11-06): its value at landed cost
    // (common/stock-value.ts, the product page's Stock value), and every unit
    // on the shelf, all products together, in words under it — the only place
    // the count shows on the dashboard. Samples at shops under that.
    stock: {
      label: t('stock'),
      value: egp(data.inventoryValue),
      icon: Package,
      tone: 'stock',
      sub: (
        <>
          <span data-testid="stock-units" className="block">{t('stockUnits', { units })}</span>
          {atShopsLine && <span data-testid="stock-at-shops" className="block">{atShopsLine}</span>}
        </>
      ),
    },
    lowStockAlerts: { label: t('lowStockAlerts'), value: data.lowStockAlerts?.toString() ?? '0', icon: AlertTriangle, tone: 'warning' },
    activeCycles: { label: t('activeCycles'), value: data.activeCycles?.toString() ?? '0', icon: Activity, tone: 'cycle' },
    // ── This month ──
    // Net profit is a headline, away from the This month heading, so its label
    // names the month and its second line is the revenue it is worked out from.
    revenue: { label: t('revenue'), value: egp(month.revenue), icon: DollarSign, tone: 'money' },
    collected: { label: t('collected'), value: egp(month.collected), icon: Wallet, tone: 'money' },
    netProfit: {
      label: t('netProfitThisMonth'),
      value: egp(month.netProfit),
      icon: TrendingUp,
      tone: signTone(month.netProfit),
      sub: (
        <span data-testid="net-profit-sold" className="block truncate">
          {t.rich('netProfitSold', { amount: () => <Money value={month.revenue} /> })}
        </span>
      ),
    },
    expenses: { label: t('expenses'), value: egp(month.expenses), icon: Receipt, tone: 'debt' },
  };

  const renderRow = (key: TileKey) => {
    const f = figures[key];
    return (
      <FigureRow
        key={key}
        testId={`tile-${key}`}
        label={f.label}
        value={f.value}
        icon={f.icon}
        tone={f.tone}
        href={tileHref(key, role)}
        sub={f.sub}
      />
    );
  };

  // ── Needs attention ──
  // Each figure is here while there is something to act on, and a Right now
  // row reading its zero when there is not. A friend's currency with no rate
  // is owed though it adds nothing to the pounds.
  const active: Record<(typeof ATTENTION_TILES)[number], boolean> = {
    lowStockAlerts: Number(data.lowStockAlerts) > 0,
    owedToLenders: Number(data.owedToLenders?.totalEgp ?? 0) > 0 || owedLines.some((l) => Number(l.owed) > 0),
  };
  const attentionItem = (key: (typeof ATTENTION_TILES)[number], title: React.ReactNode, sub: React.ReactNode, action: string): AttentionSlot =>
    active[key]
      ? { testId: `tile-${key}`, icon: figures[key].icon, tone: figures[key].tone, title, sub, action, href: tileHref(key, role) }
      : null;

  const overdueItem = (): AttentionSlot => {
    if (overdue === null) return collect.isPending ? 'loading' : { problem: ta('overdueUnknown') };
    if (overdue <= 0) return null;
    const rows = collect.data?.rows ?? [];
    // Overdue customers come first in the list, so they are all in it unless
    // every row is overdue and more customers owe than it holds.
    const count = rows.filter(isOverdue).length;
    const all = count < rows.length || (collect.data?.customers ?? 0) <= rows.length;
    const amount = () => <Money value={overdue} className="whitespace-nowrap" />;
    const first = rows[0];
    return {
      testId: 'attention-overdue',
      icon: Clock,
      tone: 'debt',
      title: ta.rich(all ? 'overdue' : 'overdueAtLeast', { count, n: formatNumber(count), amount }),
      sub: first && (
        // The name is cut at its own end, never the words before it.
        <span className="flex min-w-0 items-center gap-1 [&>*]:min-w-0">
          {ta.rich('overdueFirst', { name: () => <LatinText truncate>{first.customer}</LatinText> })}
        </span>
      ),
      action: ta('overdueAction'),
      href: tileHref('receivables', role),
    };
  };

  /**
   * Pieces marked missing, waiting for a partner to say what became of them
   * (§1, owner 2026-12-30). It opens the cycle of the one missing longest, on
   * the tab its Missing card is on: there is no list of them across cycles.
   */
  const missingItem = (): AttentionSlot => {
    const { pieces = 0, records = 0, first = null } = data.missingGoods ?? {};
    if (!first || !(pieces > 0)) return null;
    // The name and the code are each their own run, whichever way the page reads.
    const what = () => (
      <>
        <LatinText>{nameOf({ name: first.product, nameAr: first.productAr })}</LatinText> · <LatinText>{first.cycleCode}</LatinText>
      </>
    );
    return {
      testId: 'attention-missing',
      icon: PackageSearch,
      tone: 'warning',
      title: ta('missing', { count: pieces, n: formatNumber(pieces, { maximumFractionDigits: 3 }) }),
      sub: records > 1 ? ta.rich('missingFirst', { what }) : what(),
      action: ta('missingAction'),
      href: `/cycles/${first.cycleId}/details?tab=shipment`,
    };
  };

  /**
   * Samples at shops too long: somebody should ask what the shop decided
   * (§12, owner 2026-12-30). One order opens itself; several open the Sales
   * list on Samples.
   */
  const samplesItem = (): AttentionSlot => {
    const { units = 0, orders = 0, moreThanDays = 0, first = null } = data.samplesTooLong ?? {};
    if (!first || !(units > 0)) return null;
    const what = () => (
      <>
        <LatinText>{first.shop}</LatinText> · {ta('samplesDays', { count: first.days, n: formatNumber(first.days) })}
      </>
    );
    const href = orders > 1 ? '/sales?status=SAMPLES' : `/sales?order=${encodeURIComponent(first.orderId)}`;
    return {
      testId: 'attention-samples',
      icon: Store,
      tone: 'warning',
      title: ta('samples', { count: units, n: formatNumber(units, { maximumFractionDigits: 3 }), days: formatNumber(moreThanDays) }),
      sub: orders > 1 ? ta.rich('samplesFirst', { what }) : what(),
      action: ta('samplesAction'),
      href: tileHref('revenue', role) ? href : null,
    };
  };

  /**
   * A repeating bill whose notice has started, until it is marked paid (§9,
   * owner 2027-01-01). Freight left and what is only expected stay on the
   * Coming payments card: they are to plan for, not to act on today.
   */
  const billsItem = (): AttentionSlot => {
    if (!seesPayments) return null;
    if (!coming.data) return coming.isPending ? 'loading' : { problem: ta('billsUnknown') };
    const due = coming.data.rows.filter((r) => r.kind === 'BILL' && r.due);
    const first = due[0];
    if (!first?.dueOn) return null;
    const away = daysUntil(first.dueOn);
    const count = Math.abs(away);
    const name = first.name ?? '';
    const one = due.length === 1;
    return {
      testId: 'attention-bills',
      icon: CalendarClock,
      tone: away < 0 ? 'debt' : 'warning',
      title: one
        ? ta(away > 0 ? 'billSoon' : away === 0 ? 'billToday' : 'billLate', { name, count, n: formatNumber(count) })
        : ta('bills', { count: due.length, n: formatNumber(due.length) }),
      sub: one ? (
        <>
          <Money value={first.amount} currency={first.currency} /> · {formatDate(first.dueOn)}
        </>
      ) : (
        ta.rich('billsFirst', { name: () => <LatinText>{name}</LatinText> })
      ),
      action: ta('billAction'),
      href: billHref(first.id),
      onClick: openBillHere(first.id),
    };
  };

  const slots: AttentionSlot[] = dashData
    ? [
        billsItem(),
        missingItem(),
        samplesItem(),
        attentionItem(
          'lowStockAlerts',
          ta('lowStock', { count: Number(data.lowStockAlerts), n: formatNumber(data.lowStockAlerts) }),
          figures.lowStockAlerts.label,
          ta('lowStockAction'),
        ),
        overdueItem(),
        attentionItem(
          'owedToLenders',
          ta.rich('lenders', { amount: () => <Money value={data.owedToLenders?.totalEgp} className="whitespace-nowrap" /> }),
          figures.owedToLenders.sub,
          ta('lendersAction'),
        ),
      ]
    : [{ problem: ta('figuresUnknown') }, billsItem(), overdueItem()];

  if (view !== 'business') {
    return (
      <div className="space-y-6">
        {view === 'loading' ? (
          <>
            <PhoneCluster>
              <DashboardGreeting />
              <LoadingStatus />
              <HeadlinesSkeleton />
            </PhoneCluster>
            <PhoneSheet className="@container">
              <div className={BRIEFING_GRID}>
                <NeedsAttention slots={[]} loading />
                <RowsSkeleton />
              </div>
            </PhoneSheet>
          </>
        ) : (
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Four actions do not fit beside the title until the screen is wide; below
          that they take their own row rather than leave one button alone on a second line. */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <DashboardGreeting name={user?.displayName || user?.partner?.displayName} />
        <div className="max-md:hidden lg:shrink-0">
          <QuickActions role={role} />
        </div>
      </div>

      {(loadingDash || loadingProducts) && <LoadingStatus />}

      {/* The briefing (option B, owner 2026-12-22): three headline figures, what
          needs doing, then the rest as rows — each a link to its list. */}
      {loadingDash ? (
        <HeadlinesSkeleton />
      ) : dashData ? (
        <div className="@container">
          <div data-testid="dashboard-headlines" className={HEADLINE_GRID}>
            {HEADLINE_TILES.map((key) => {
              const f = figures[key];
              return (
                <StatTile
                  key={key}
                  size="headline"
                  testId={`tile-${key}`}
                  label={f.label}
                  value={f.value}
                  icon={f.icon}
                  tone={f.tone}
                  href={tileHref(key, role)}
                  sub={f.sub}
                  badge={f.badge}
                />
              );
            })}
          </div>
        </div>
      ) : (
        <div
          role="alert"
          data-testid="dashboard-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border bg-card p-4 text-sm text-destructive sm:p-5"
        >
          {t('figuresError')}
          <Button type="button" variant="outline" className="min-h-11 cursor-pointer bg-card" onClick={() => void refetchDash()}>
            {t('tryAgain')}
          </Button>
        </div>
      )}

      </PhoneCluster>
      <PhoneSheet>
      {/* What to act on and who to chase beside the figures, what sells across the full width below. */}
      <div className="@container">
        <div className={BRIEFING_GRID}>
          <div className={ACT_ON_COLUMN}>
            <div className="order-1 min-w-0 @[56rem]:order-none">
              <NeedsAttention slots={slots} loading={loadingDash} />
            </div>
            <div className="order-3 min-w-0 @[56rem]:order-none @[56rem]:flex-1 *:h-full">
              <ToCollect />
            </div>
          </div>
          {(loadingDash || dashData) && (
            <div className="order-2 min-w-0 @[56rem]:order-none *:h-full">
              {loadingDash ? (
                <RowsSkeleton />
              ) : (
                <div data-testid="dashboard-figures" className={ROWS_CARD}>
                  <RowGroup testId="dashboard-right-now" title={t('rightNow')}>
                    {[...RIGHT_NOW_ROWS, ...ATTENTION_TILES.filter((key) => !active[key])].map(renderRow)}
                  </RowGroup>
                  <RowGroup testId="dashboard-this-month" title={t('thisMonth')} withPnlLink>
                    {THIS_MONTH_ROWS.map(renderRow)}
                  </RowGroup>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {seesPayments && (
        <>
          <ComingPayments />
          {/* What is open is read from the address, in the browser only. */}
          <Suspense fallback={null}>
            <BillWindows />
          </Suspense>
        </>
      )}

      <section data-testid="top-products" className="relative rounded-[10px] border border-border bg-card p-5 sm:p-6">
        <h2 className="apex-heading mb-4 flex items-center gap-2 text-lg font-extrabold text-card-foreground">
          <Route aria-hidden="true" className="size-5 text-primary" />
          {t('topProducts')}
        </h2>
        {loadingProducts ? (
          <SkeletonGroup as="ul" className="divide-y divide-border">
            {repeat(5, (i) => <TopProductRowSkeleton key={i} />)}
          </SkeletonGroup>
        ) : !topProducts ? (
          <p role="alert" className="text-sm text-destructive">{t('topProductsError')}</p>
        ) : productList.length === 0 ? (
          <EmptyState icon={Package} title={t('topProductsEmpty')} className="py-6" />
        ) : (
          <ul className="divide-y divide-border">
            {productList.map((item) => {
              // Ranked by units sold, which come first and set the bar; the
              // revenue sits beside it, smaller (owner 2026-10-18: "top 5
              // sold products, as in qty not revenue"). The Units/Revenue
              // toggle was removed 2026-12-01 (owner: "the toggle is useless
              // since it shows the same details").
              const measure = (p: TopProduct) => p.totalQuantitySold;
              const top = Math.max(...productList.map(measure), 0);
              const share = top > 0 ? Math.round((measure(item) / top) * 100) : 0;
              const units = <span data-testid="top-product-units">{t('sold', { count: item.totalQuantitySold })}</span>;
              const revenue = <span data-testid="top-product-revenue"><Money value={item.revenueEgp} /></span>;
              return (
                <li key={item.productId} data-testid="top-product" className="py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <LatinText truncate className="min-w-0 text-sm font-medium text-card-foreground">{nameOf(item)}</LatinText>
                    <span className="flex-shrink-0 text-sm font-semibold text-card-foreground">{units}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div
                      role="progressbar"
                      aria-label={item.name}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={share}
                      className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
                    >
                      <div data-testid="top-product-bar" className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                    </div>
                    <span className={TOP_REVENUE}>{revenue}</span>
                    <TopProductRoi roiPct={item.roiPct} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      </PhoneSheet>
    </div>
  );
}
