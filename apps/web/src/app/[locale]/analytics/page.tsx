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
import {
  TrendingUp, TrendingDown, Package, Route,
} from '@/components/ui/icons';
import { useCodeLabel } from '@/lib/labels';
import { profitRowLabel, useRemainderLabel } from '@/lib/cycle-options';
import { useNumberFormat } from '@/lib/numbers';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { DataTable, type Column } from '@/components/ui/data-table';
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

// ─── Skeletons ────────────────────────────────────────────────────────
// Traced from the sections below: each section keeps its frame and heading
// while its own figures load, and only the body becomes a placeholder.

/** A top product's name over its SKU, as the real cell. */
function TopProductNameSkeleton() {
  return (
    <>
      <SkeletonText className="w-2/3" />
      <SkeletonText size="xs" className="w-1/3" />
    </>
  );
}

/** One phone row of Top Products: the name and SKU, three figures under them. */
function TopProductPhoneRowSkeleton() {
  return (
    <li data-testid="skeleton-card" className="py-2.5">
      <TopProductNameSkeleton />
      <div className="mt-1.5 flex justify-between gap-4">
        {repeat(3, (i) => (
          <div key={i} className="w-16">
            <SkeletonText size="xs" className="w-full" />
            <SkeletonText size="xs" className="w-2/3" />
          </div>
        ))}
      </div>
    </li>
  );
}

/** One cycle card: code and origin, the profit and ROI at the end, three figures under a rule. */
function CycleProfitCardSkeleton() {
  return (
    <div data-testid="skeleton-row" className="rounded-lg bg-muted/50 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <SkeletonText size="base" className="w-24" />
          <SkeletonText size="xs" className="w-32" />
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <SkeletonText className="w-20" />
          <SkeletonText size="xs" className="w-14" />
        </div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 border-t border-border pt-2">
        {repeat(3, (i) => (
          <div key={i}>
            <SkeletonText size="xs" className="w-14" />
            <SkeletonText size="xs" className="w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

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

  // The margin, green or red; the table's column and the phone row both show it.
  const margin = (p: TopProduct) =>
    p.marginPct === null ? (
      <span className="text-gray-400">—</span>
    ) : (
      <span className={p.marginPct >= 0 ? 'text-green-600' : 'text-red-600'}>{pct(p.marginPct)}</span>
    );

  // Top products: the name (its SKU under it), quantity sold, revenue,
  // margin. The revenue fits "99,999,999.00 EGP" ("23,685,158.93 EGP" is 124px).
  //
  // Sized to fit its half of the page at 1280 (2026-11-02): it was 28.5rem,
  // 456px in a 426px card, so it scrolled sideways and Margin was cut off at
  // the right edge. The figures keep their room; the name gives up the rest
  // (two lines, then cut, the whole of it on hover), 26.25rem in all. Margin is
  // 4.5rem since v2's Arabic face, Cairo: "هامش الربح" is 61px, 4rem held 56
  // and the title ran out of the table (2026-12-17).
  const topProductColumns: Column<TopProduct>[] = [
    {
      key: 'product', header: t('product'), width: 'auto', title: (p) => localName(p, locale),
      skeleton: { kind: 'custom', render: () => <TopProductNameSkeleton /> },
      cell: (p) => (
        <>
          <p className="font-medium text-gray-900 line-clamp-2 break-words" title={localName(p, locale)}>{localName(p, locale)}</p>
          <p className="truncate font-mono text-xs text-gray-500" title={p.sku}><bdi dir="ltr">{p.sku}</bdi></p>
        </>
      ),
    },
    {
      key: 'quantity', header: t('quantitySold'), width: '6.25rem', kind: 'value', align: 'end', className: 'text-gray-900',
      skeleton: { kind: 'text', share: 'w-1/4' }, cell: (p) => formatNumber(p.totalQuantitySold),
    },
    {
      key: 'revenue', header: t('revenue'), width: '9rem', kind: 'value', align: 'end', className: 'text-gray-900',
      skeleton: { kind: 'text', share: 'w-2/3' }, cell: (p) => <Money value={p.revenueEgp} />,
    },
    {
      key: 'margin', header: t('margin'), width: '4.5rem', kind: 'value', align: 'end',
      skeleton: { kind: 'text', share: 'w-1/2' },
      cell: margin,
    },
  ];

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

      {/* Sales cash, all time — top of Analytics (Apex Tab 2 layout) */}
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

      {/* Cycle Profitability — full-width Apex table on desktop, cards on phone */}
      <section className="rounded-[10px] border border-border bg-card p-5 sm:p-6">
        <h2 className="apex-heading mb-4 flex items-center gap-2 text-lg font-extrabold text-card-foreground">
          <Route className="h-5 w-5 text-primary" />
          {t('cycleProfitability')}
        </h2>
        {loadingCycles ? (
          <SkeletonGroup className="space-y-3">
            {repeat(ANALYTICS_TOP, (i) => <CycleProfitCardSkeleton key={i} />)}
          </SkeletonGroup>
        ) : cycleList.length === 0 ? (
          <EmptyState size="compact" icon={Route} title={t('noData')} description={t('noCycleProfitHint')} />
        ) : (
          <>
            <div className="scrollbar-clean hidden overflow-x-auto md:block">
              <table data-testid="cycle-profitability-table" className="w-full text-start text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pe-3 text-start font-bold">{t('cycleProfitability')}</th>
                    <th className="px-3 py-2.5 text-end font-bold">{t('revenue')}</th>
                    <th className="px-3 py-2.5 text-end font-bold">{t('totalCost')}</th>
                    <th className="px-3 py-2.5 text-end font-bold">{t('unsoldStock')}</th>
                    <th className="px-3 py-2.5 text-end font-bold">{t('pnl.netProfit')}</th>
                    <th className="py-2.5 ps-3 text-end font-bold">ROI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {cycleList.map((c) => (
                    <tr key={c.cycleCode} className="hover:bg-muted/30">
                      <td className="py-3 pe-3">
                        <span className="font-mono text-sm font-bold text-foreground">
                          {profitRowLabel(c, remainderLabel)}
                        </span>
                        <span className="ms-2 inline-flex rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                          {codeLabel('cycleStatus', c.status)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-end font-semibold tabular-nums">
                        <Money value={c.totalRevenue} />
                      </td>
                      <td className="px-3 py-3 text-end font-semibold tabular-nums text-muted-foreground">
                        <Money value={c.totalCost} />
                      </td>
                      <td className="px-3 py-3 text-end font-semibold tabular-nums text-muted-foreground">
                        <Money value={c.unsoldValueEgp} />
                      </td>
                      <td className={`px-3 py-3 text-end font-extrabold tabular-nums ${c.profit >= 0 ? 'text-success' : 'text-destructive'}`}>
                        <Money value={c.profit} />
                      </td>
                      <td className="py-3 ps-3 text-end">
                        {c.roiPct !== null ? (
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                            c.roiPct >= 0 ? 'bg-success/12 text-success' : 'bg-destructive/12 text-destructive'
                          }`}>
                            {pct(c.roiPct)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div data-testid="cycle-profitability-cards" className="space-y-3 md:hidden">
              {cycleList.map((c) => (
                <div key={c.cycleCode} className="rounded-[8px] border border-border bg-background px-4 py-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-bold text-foreground">{profitRowLabel(c, remainderLabel)}</p>
                      <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                        {codeLabel('originType', c.originType)} · {codeLabel('cycleStatus', c.status)}
                      </p>
                    </div>
                    <div className="text-end shrink-0">
                      <p className={`text-sm font-extrabold flex items-center gap-1 justify-end tabular-nums ${c.profit >= 0 ? 'text-success' : 'text-destructive'}`}>
                        {c.profit >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                        <Money value={c.profit} />
                      </p>
                      {c.roiPct !== null && (
                        <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                          c.roiPct >= 0 ? 'bg-success/12 text-success' : 'bg-destructive/12 text-destructive'
                        }`}>
                          ROI {pct(c.roiPct)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-2.5 text-xs">
                    <div>
                      <span className="block text-muted-foreground">{t('revenue')}</span>
                      <Money value={c.totalRevenue} className="font-bold text-foreground" />
                    </div>
                    <div>
                      <span className="block text-muted-foreground">{t('totalCost')}</span>
                      <Money value={c.totalCost} className="font-bold text-foreground" />
                    </div>
                    <div>
                      <span className="block text-muted-foreground">{t('unsoldStock')}</span>
                      <Money value={c.unsoldValueEgp} className="font-bold text-foreground" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Top Products — full-width Apex table */}
      <section className="rounded-[10px] border border-border bg-card p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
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
        {!loadingProducts && productList.length === 0 ? (
          <EmptyState size="compact" icon={Package} title={t('noData')} description={t('noTopProductsHint')} />
        ) : (
          <>
            <DataTable
              className="hidden md:block"
              tableTestId="top-products-table"
              frame="none"
              density="compact"
              autoMin="7rem"
              isLoading={loadingProducts}
              skeletonRows={ANALYTICS_TOP}
              rows={productList}
              rowKey={(p) => p.productId}
              columns={topProductColumns}
            />
            {loadingProducts ? (
              <SkeletonGroup as="ul" className="divide-y divide-border md:hidden">
                {repeat(ANALYTICS_TOP, (i) => <TopProductPhoneRowSkeleton key={i} />)}
              </SkeletonGroup>
            ) : (
              <ul data-testid="top-products-cards" className="divide-y divide-border md:hidden">
                {productList.map((p) => (
                  <li key={p.productId} data-testid="top-product-card" className="py-2.5">
                    <p className="text-sm font-medium text-foreground line-clamp-2 break-words" title={localName(p, locale)}>
                      {localName(p, locale)}
                    </p>
                    <p className="truncate font-mono text-xs text-muted-foreground" title={p.sku}><bdi dir="ltr">{p.sku}</bdi></p>
                    <dl className="mt-1.5 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs">
                      <div>
                        <dt className="text-muted-foreground">{t('quantitySold')}</dt>
                        <dd className="whitespace-nowrap tabular-nums text-foreground">{formatNumber(p.totalQuantitySold)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{t('revenue')}</dt>
                        <dd data-testid="top-product-card-revenue" className="whitespace-nowrap tabular-nums text-foreground"><Money value={p.revenueEgp} /></dd>
                      </div>
                      <div className="text-end">
                        <dt className="text-muted-foreground">{t('margin')}</dt>
                        <dd className="whitespace-nowrap tabular-nums">{margin(p)}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      </PhoneSheet>
    </div>
  );
}
