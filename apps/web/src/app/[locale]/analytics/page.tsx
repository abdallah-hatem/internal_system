'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { useLocale, useTranslations } from 'next-intl';
import { useTopProductsBy } from '@/components/dashboard/top-products-by';
import { Segmented } from '@/components/ui/segmented';
import { localName } from '@/lib/localized-name';
import { Suspense } from 'react';
import { ProfitAndLossSection, ProfitAndLossSkeleton } from '@/components/analytics/profit-and-loss-section';
import { SalesCashSection } from '@/components/analytics/sales-cash-section';
import { Money } from '../../../components/ui/money';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { Package, Route } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { useCodeLabel } from '@/lib/labels';
import { profitRowLabel, useRemainderLabel } from '@/lib/cycle-options';
import { useNumberFormat } from '@/lib/numbers';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { ANALYTICS_TOP, mostProfitableCycles, topSoldProducts } from '@/components/analytics/analytics-top';

// ─── Types ────────────────────────────────────────────────────────────
interface TopProduct {
  productId: string;
  name: string;
  sku: string;
  totalQuantitySold: number;
  revenueEgp: number;
  cogsEgp: number;
  profitEgp: number;
  marginPct: number | null;
}

interface CycleProfit {
  cycleCode: string;
  /** A remainder's own row names its parent (§8, 2026-12-01). */
  kind?: 'MAIN' | 'REMAINDER';
  parent?: { id: string; code: string } | null;
  status: string;
  originType: string;
  investment: number;
  totalCost: number;
  totalRevenue: number;
  profit: number;
  roiPct: number | null;
  unitsSold: number;
  unitsRemaining: number;
  unsoldValueEgp: number;
}

// ─── Ranked rows ──────────────────────────────────────────────────────
// Analytics C (owner 2026-12-22): both lists are ranked bars, the same rows on
// a phone and a desktop, side by side from lg.

/** A row's bar: its share of the longest one. */
function RankBar({ value, max, className }: { value: number; max: number; className: string }) {
  return (
    <span aria-hidden="true" className="block h-2 w-full overflow-hidden rounded-[4px] bg-muted">
      <span
        data-bar=""
        className={cn('block h-full rounded-[4px]', className)}
        style={{ width: `${max > 0 && value !== 0 ? Math.max(1, (Math.abs(value) / max) * 100) : 0}%` }}
      />
    </span>
  );
}

const RANK_ROW = 'grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2 border-t border-border py-3';

/** One row while its list loads: the rank, the name and figure, the bar, the line under it. */
function RankRowSkeleton() {
  return (
    <li data-testid="skeleton-row" className={RANK_ROW}>
      <SkeletonText className="w-5" />
      <div>
        <div className="flex justify-between gap-3">
          <SkeletonText className="w-2/5" />
          <SkeletonText className="w-24" />
        </div>
        <Skeleton className="my-2 h-2 w-full rounded-[4px]" />
        <SkeletonText size="xs" className="w-3/5" />
      </div>
    </li>
  );
}

const rankSkeleton = (
  <SkeletonGroup as="ul">{repeat(ANALYTICS_TOP, (i) => <RankRowSkeleton key={i} />)}</SkeletonGroup>
);

// ─── Main Page ────────────────────────────────────────────────────────
export default function AnalyticsPage() {
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const t = useTranslations('analytics');
  const td = useTranslations('dashboard');
  const { formatNumber } = useNumberFormat();
  const remainderLabel = useRemainderLabel();
  const pct = (v: number) => `${formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

  // Units or revenue — the same choice the dashboard's card keeps (owner 2026-10-18).
  const [topBy, setTopBy] = useTopProductsBy();
  const { data: topProducts = [], isLoading: loadingProducts } = useQuery({
    queryKey: ['analytics', 'top-products', topBy],
    queryFn: () => api.get(`/analytics/top-products?limit=${ANALYTICS_TOP}&by=${topBy}`).then((r) => r.data.data ?? r.data),
  });

  const { data: cycleProfitability = [], isLoading: loadingCycles } = useQuery({
    queryKey: ['analytics', 'cycle-profitability'],
    queryFn: () => api.get('/analytics/cycle-profitability').then((r) => r.data.data ?? r.data),
  });

  // The top five of each (owner 2026-10-19): products that sold, in the API's
  // ranking; cycles by profit, highest first.
  const productList: TopProduct[] = topSoldProducts(Array.isArray(topProducts) ? (topProducts as TopProduct[]) : []);
  const cycleList: CycleProfit[] = mostProfitableCycles(
    Array.isArray(cycleProfitability) ? (cycleProfitability as CycleProfit[]) : [],
  );

  const isLoading = loadingProducts || loadingCycles;

  const maxProfit = Math.max(0, ...cycleList.map((c) => Math.abs(c.profit)));
  const ranked = (p: TopProduct) => (topBy === 'revenue' ? p.revenueEgp : p.totalQuantitySold);
  const maxRanked = Math.max(0, ...productList.map(ranked));

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{t('title')}</h1>
      </div>
      </PhoneCluster>
      <PhoneSheet>
      {/* Loading: every section keeps its frame and heading; its body is traced. */}
      {isLoading && <LoadingStatus />}

      {/* Sales cash, all time — top of Analytics (kept as a card by the owner, 2026-12-22) */}
      <SalesCashSection />

      {/* Profit and loss for a period */}
      <Suspense
        fallback={
          <section className="rounded-[10px] border border-border bg-card p-5 sm:p-6">
            <ProfitAndLossSkeleton />
          </section>
        }
      >
        <ProfitAndLossSection />
      </Suspense>

      <div className="grid items-start gap-6 lg:grid-cols-2">
      {/* Cycle Profitability — the five most profitable, by profit */}
      <section className="min-w-0 rounded-[10px] border border-border bg-card p-5 sm:p-6">
        <h2 className="apex-heading mb-4 flex min-h-9 items-center gap-2 text-lg font-extrabold text-card-foreground">
          <Route className="h-5 w-5 text-primary" />
          {t('cycleProfitability')}
        </h2>
        {loadingCycles ? (
          rankSkeleton
        ) : cycleList.length === 0 ? (
          <EmptyState size="compact" icon={Route} title={t('noData')} description={t('noCycleProfitHint')} />
        ) : (
          <ol data-testid="cycle-profitability-list">
            {cycleList.map((c, i) => (
              <li key={c.cycleCode} data-testid="cycle-profit-row" className={RANK_ROW}>
                <span className="font-display text-lg font-extrabold leading-tight tabular-nums text-primary">{formatNumber(i + 1)}</span>
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-foreground">{profitRowLabel(c, remainderLabel)}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                        {codeLabel('cycleStatus', c.status)}
                      </span>
                    </span>
                    <span className={cn('ms-auto flex items-center gap-2 whitespace-nowrap font-extrabold tabular-nums', c.profit < 0 ? 'text-destructive' : 'text-success')}>
                      <Money value={c.profit} />
                      {c.roiPct !== null && (
                        <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold', c.roiPct < 0 ? 'bg-destructive/12' : 'bg-success/12')}>
                          ROI <bdi dir="ltr">{pct(c.roiPct)}</bdi>
                        </span>
                      )}
                    </span>
                  </div>
                  <RankBar value={c.profit} max={maxProfit} className={c.profit < 0 ? 'bg-destructive' : 'bg-success'} />
                  <dl className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs">
                    <div>
                      <dt className="text-muted-foreground">{t('revenue')}</dt>
                      <dd className="whitespace-nowrap font-semibold tabular-nums text-foreground"><Money value={c.totalRevenue} /></dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t('totalCost')}</dt>
                      <dd className="whitespace-nowrap font-semibold tabular-nums text-foreground"><Money value={c.totalCost} /></dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t('unsoldStock')}</dt>
                      <dd className="whitespace-nowrap font-semibold tabular-nums text-foreground"><Money value={c.unsoldValueEgp} /></dd>
                    </div>
                  </dl>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Top Products — the five best by the switch that is on */}
      <section className="min-w-0 rounded-[10px] border border-border bg-card p-5 sm:p-6">
        <div className="mb-4 flex min-h-9 flex-wrap items-center justify-between gap-3">
          <h2 className="apex-heading flex items-center gap-2 text-lg font-extrabold text-card-foreground">
            <Package className="h-5 w-5 text-primary" />
            {t('topProducts')}
          </h2>
          <Segmented
            testId="analytics-top-products-by"
            label={td('topProductsRankedBy')}
            value={topBy}
            onChange={setTopBy}
            options={[
              { value: 'units', label: td('byUnits') },
              { value: 'revenue', label: td('byRevenue') },
            ]}
          />
        </div>
        {loadingProducts ? (
          rankSkeleton
        ) : productList.length === 0 ? (
          <EmptyState size="compact" icon={Package} title={t('noData')} description={t('noTopProductsHint')} />
        ) : (
          <ol data-testid="top-products-list">
            {productList.map((p, i) => (
              <li key={p.productId} data-testid="top-product-row" className={RANK_ROW}>
                <span className="font-display text-lg font-extrabold leading-tight tabular-nums text-primary">{formatNumber(i + 1)}</span>
                <div className="min-w-0 space-y-2">
                  <div>
                    <p className="line-clamp-2 break-words text-sm font-semibold text-foreground" title={localName(p, locale)}>{localName(p, locale)}</p>
                    <p className="truncate font-mono text-xs text-muted-foreground" title={p.sku}><bdi dir="ltr">{p.sku}</bdi></p>
                  </div>
                  <RankBar value={ranked(p)} max={maxRanked} className="bg-stock" />
                  <dl className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs">
                    <div>
                      <dt className="text-muted-foreground">{t('quantitySold')}</dt>
                      <dd className="whitespace-nowrap font-semibold tabular-nums text-foreground">{formatNumber(p.totalQuantitySold)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t('revenue')}</dt>
                      <dd data-testid="top-product-revenue" className="whitespace-nowrap font-semibold tabular-nums text-foreground"><Money value={p.revenueEgp} /></dd>
                    </div>
                    <div className="text-end">
                      <dt className="text-muted-foreground">{t('margin')}</dt>
                      <dd className={cn('whitespace-nowrap font-bold tabular-nums', p.marginPct === null ? 'text-muted-foreground' : p.marginPct < 0 ? 'text-destructive' : 'text-success')}>
                        {p.marginPct === null ? '—' : <bdi dir="ltr">{pct(p.marginPct)}</bdi>}
                      </dd>
                    </div>
                  </dl>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>
      </PhoneSheet>
    </div>
  );
}
