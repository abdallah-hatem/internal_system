'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { Suspense, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { useDateFormat } from '@/lib/dates';
import { localName } from '@/lib/localized-name';
import { isBelowMinStock } from '@/lib/low-stock';
import { useNumberFormat } from '@/lib/numbers';
import { useServerList } from '@/lib/server-list';
import { cn } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  PackageCheck,
} from '@/components/ui/icons';
import { BatchRef } from '@/components/ui/batch-ref';
import { EmptyState } from '@/components/ui/empty-state';
import { ProductLink } from '@/components/ui/entity-link';
import { Money } from '@/components/ui/money';
import { NoMatch } from '@/components/ui/no-match';
import { PAGE_SIZE, Pagination } from '@/components/ui/pagination';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { BatchMovementList, type BatchMovement } from '@/components/inventory/batch-movements';
import { INVENTORY_FILTERS, InventoryToolbar } from '@/components/inventory/inventory-toolbar';
import { ReceiveStockList } from '@/components/shipment/ReceiveStockList';
import { StockSummary } from '@/components/summary/tab-summaries';

// ─── Types ────────────────────────────────────────────────────────────
interface InventoryBatch {
  id: string;
  cycleId?: string | null;
  cycle?: { id?: string; code?: string | null } | null;
  receivedQty?: number | string | null;
  remainingQty: number | string;
  atShopsQty?: number | string | null;
  landedUnitCostEgp?: number | string | null;
  verificationStatus?: string;
  arrivedOn?: string | null;
  receivedAt?: string | null;
  createdAt?: string | null;
  product?: { minStock?: number | null; status?: string | null } | null;
}

interface InventorySummary {
  productId: string;
  productName: string;
  /** The Arabic name, null when none was entered (§3, 2026-10-14). */
  productNameAr?: string | null;
  /** On the shelf: every batch's remaining units — what low stock reads (§3). */
  totalStock: number;
  reservedStock: number;
  availableStock: number;
  /** Out at shops as samples (§4): off the shelf, not sold. */
  atShopsStock?: number;
  /** On the shelf + at shops. */
  allStock?: number;
  batches: InventoryBatch[];
}

interface BatchEntry {
  item: InventorySummary;
  batch: InventoryBatch;
}

interface InventoryGroup {
  key: string;
  cycleId: string | null;
  cycleCode: string | null;
  item: InventorySummary | null;
  entries: BatchEntry[];
  units: number;
  value: number;
}

type GroupMode = 'cycle' | 'product';

// ─── Pure helpers ─────────────────────────────────────────────────────
function num(v: number | string | null | undefined): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function receivedTimestamp(batch: InventoryBatch): number | null {
  const raw = batch.receivedAt ?? batch.createdAt;
  if (!raw) return null;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function ageDaysOf(batch: InventoryBatch): number | null {
  const ms = receivedTimestamp(batch);
  if (ms === null) return null;
  return Math.max(0, Math.round((Date.now() - ms) / 86_400_000));
}

function compareByFifo(a: BatchEntry, b: BatchEntry): number {
  const ta = receivedTimestamp(a.batch) ?? Number.MAX_SAFE_INTEGER;
  const tb = receivedTimestamp(b.batch) ?? Number.MAX_SAFE_INTEGER;
  if (ta !== tb) return ta - tb;
  return a.batch.id.localeCompare(b.batch.id);
}

function buildCycleGroups(inventory: InventorySummary[]): {
  groups: InventoryGroup[];
  noBatchItems: InventorySummary[];
} {
  const byKey = new Map<string, InventoryGroup>();
  const noBatchItems: InventorySummary[] = [];

  for (const item of inventory) {
    const batches = item.batches ?? [];
    if (batches.length === 0) {
      noBatchItems.push(item);
      continue;
    }
    for (const batch of batches) {
      const code = batch.cycle?.code?.trim() || null;
      const key = code ?? '__unassigned__';
      const existing = byKey.get(key);
      const rem = num(batch.remainingQty);
      const value = rem * num(batch.landedUnitCostEgp);
      if (existing) {
        existing.entries.push({ item, batch });
        existing.units += rem;
        existing.value += value;
        if (!existing.cycleId && (batch.cycle?.id ?? batch.cycleId)) {
          existing.cycleId = batch.cycle?.id ?? batch.cycleId ?? null;
        }
      } else {
        byKey.set(key, {
          key,
          cycleId: batch.cycle?.id ?? batch.cycleId ?? null,
          cycleCode: code,
          item: null,
          entries: [{ item, batch }],
          units: rem,
          value,
        });
      }
    }
  }

  const groups = [...byKey.values()].sort((a, b) => {
    if (!a.cycleCode && b.cycleCode) return 1;
    if (a.cycleCode && !b.cycleCode) return -1;
    return (b.cycleCode ?? '').localeCompare(a.cycleCode ?? '');
  });

  for (const g of groups) g.entries.sort(compareByFifo);
  return { groups, noBatchItems };
}

function buildProductGroups(inventory: InventorySummary[]): InventoryGroup[] {
  return inventory.map((item) => {
    const entries = (item.batches ?? []).map((batch) => ({ item, batch })).sort(compareByFifo);
    const units = entries.reduce((sum, e) => sum + num(e.batch.remainingQty), 0);
    const value = entries.reduce(
      (sum, e) => sum + num(e.batch.remainingQty) * num(e.batch.landedUnitCostEgp),
      0,
    );
    return {
      key: item.productId,
      cycleId: null,
      cycleCode: null,
      item,
      entries,
      units,
      value,
    };
  });
}

// ─── Skeletons ────────────────────────────────────────────────────────
function BatchHeader({ groupBy }: { groupBy: GroupMode }) {
  const t = useTranslations('inventory');
  return (
    <>
      <colgroup>
        <col className="w-10" />
        <col />
        <col className="w-24" />
        <col className="w-[15%]" />
        <col className="w-36" />
        <col className="w-40" />
        <col className="w-36" />
      </colgroup>
      <thead>
        <tr className="border-b border-border bg-muted/40 text-xs font-semibold text-muted-foreground">
          <th scope="col" className="w-10 py-2.5 ps-4 pe-2" aria-label={t('movements')} />
          <th scope="col" className="px-3 py-2.5 text-start whitespace-nowrap">
            {groupBy === 'cycle' ? t('product') : t('cycle')}
          </th>
          <th scope="col" className="px-3 py-2.5 text-start whitespace-nowrap">
            {t('age')}
          </th>
          <th scope="col" className="px-3 py-2.5 text-start whitespace-nowrap">
            {t('remaining')}
          </th>
          <th scope="col" className="px-3 py-2.5 text-end whitespace-nowrap">
            {t('landedCost')}
          </th>
          <th scope="col" className="px-3 py-2.5 text-end whitespace-nowrap">
            {t('value')}
          </th>
          <th scope="col" className="py-2.5 ps-3 pe-4 text-start whitespace-nowrap">
            {t('verificationStatus')}
          </th>
        </tr>
      </thead>
    </>
  );
}

function InventoryGroupSkeleton({ groupBy }: { groupBy: GroupMode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-primary bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-muted/35 px-4 py-3">
        <SkeletonText className="w-36" />
        <div className="flex items-center gap-2">
          <SkeletonText size="xl" className="w-16" /><SkeletonText size="xl" className="w-32" />
        </div>
      </div>
      <div className="hidden overflow-hidden md:block">
        <table className="w-full min-w-[55rem] table-fixed border-collapse text-sm">
          <BatchHeader groupBy={groupBy} />
          <tbody className="divide-y divide-border">
            {repeat(3, (i) => (
              <tr key={i} data-testid="skeleton-row">
                <td className="py-3 ps-4 pe-2"><Skeleton className="size-4" /></td>
                <td className="space-y-0.5 px-3 py-3">
                  <SkeletonText className="w-3/4" /><SkeletonText size="xs" className="w-1/2" />
                </td>
                {repeat(5, (j) => (
                  <td key={j} className="px-3 py-3"><Skeleton className="h-5 rounded-full" /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="divide-y divide-border md:hidden">
        {repeat(3, (i) => (
          <div key={i} data-testid="skeleton-row" className="py-3">
            <div className="flex items-start justify-between gap-3 px-4 md:hidden">
              <div className="min-w-0 flex-1 space-y-1">
                <SkeletonText className="w-1/2" /><SkeletonText size="xs" className="w-5/6" />
              </div>
              <div className="flex items-center gap-2 pt-0.5"><SkeletonText className="w-14" /><Skeleton className="size-4" /></div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
/**
 * Reads `?stock=low` (the dashboard's Low stock tile) to show only products
 * under their minimum. `useSearchParams` cannot be prerendered, so Next
 * requires a Suspense boundary or `next build` fails on this page.
 */
export default function InventoryPage() {
  return (
    <Suspense fallback={null}>
      <InventoryPageContent />
    </Suspense>
  );
}

function InventoryPageContent() {
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const t = useTranslations('inventory');
  const td = useTranslations('dashboard');
  const locale = useLocale();
  const [groupBy, setGroupBy] = useState<GroupMode>('product');
  const [showReceive, setShowReceive] = useState(false);
  const canReceive = useCan('inventory.receive');
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);

  const fmt = (v: number | string | null | undefined) =>
    formatNumber(num(v), { maximumFractionDigits: 3 });

  // ── Queries ───────────────────────────────────────────────────────
  const list = useServerList<InventorySummary>({
    queryKey: 'inventory',
    path: '/inventory',
    filters: INVENTORY_FILTERS,
  });
  const { rows: inventory, isLoading, reloading } = list;
  const lowOnly = list.get('stock') === 'low';

  const { data: movements = [], isLoading: loadingMovements } = useQuery({
    queryKey: ['inventoryMovements', selectedBatchId],
    queryFn: () =>
      api.get(`/inventory/batches/${selectedBatchId}/movements`).then((r) => r.data.data ?? r.data),
    enabled: !!selectedBatchId,
  });

  const movementList: BatchMovement[] = Array.isArray(movements) ? movements : [];

  // ── Grouping ──────────────────────────────────────────────────────
  const cycleView = useMemo(() => buildCycleGroups(inventory), [inventory]);
  const productGroups = useMemo(() => buildProductGroups(inventory), [inventory]);
  const groups = groupBy === 'cycle' ? cycleView.groups : productGroups;
  const noBatchItems = groupBy === 'cycle' ? cycleView.noBatchItems : [];

  const batchCountLabel = (count: number) =>
    count === 1 ? t('batchCountOne') : t('batchCountMany', { n: formatNumber(count) });

  const toggleBatch = (id: string) =>
    setSelectedBatchId((cur) => (cur === id ? null : id));

  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={{ label: t('emptyAction'), href: '/cycles' }}
      />
    ) : (
      <NoMatch filtered={list.filtered} onClear={list.clear} />
    );

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        {canReceive && (
          <button
            type="button"
            data-testid="receive-stock-toggle"
            aria-expanded={showReceive}
            onClick={() => setShowReceive((v) => !v)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <PackageCheck className="h-4 w-4" aria-hidden="true" />
            {t('receiveStock')}
          </button>
        )}
      </div>

      {/* The Products tab's two cards (owner 2026-10-22). */}
      <StockSummary testId="inventory-summary" />
      </PhoneCluster>
      <PhoneSheet>
      {canReceive && showReceive && <ReceiveStockList />}

      {/* Search and filters: category, stock, samples (owner 2026-12-01) */}
      <InventoryToolbar list={list} />

      {lowOnly && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="low-stock-chip">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 font-medium text-destructive">
            <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
            {td('showingLowStock')}
          </span>
          <button
            type="button"
            onClick={() => list.set('stock', null)}
            className="min-h-11 cursor-pointer px-2 text-primary hover:underline sm:min-h-0"
          >
            {td('showAll')}
          </button>
        </div>
      )}

      {/* Group-by toggle + FIFO hint */}
      <div
        data-testid="inventory-group-bar"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-semibold text-foreground">{t('groupBy')}</span>
          <div
            role="tablist"
            aria-label={t('groupBy')}
            className="inline-flex rounded-lg border border-border bg-card p-0.5 shadow-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={groupBy === 'product'}
              data-testid="group-by-product"
              onClick={() => setGroupBy('product')}
              className={cn(
                'cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold',
                groupBy === 'product'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('byProduct')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={groupBy === 'cycle'}
              data-testid="group-by-cycle"
              onClick={() => setGroupBy('cycle')}
              className={cn(
                'cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold',
                groupBy === 'cycle'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('byCycle')}
            </button>
          </div>
        </div>
        <span className="text-xs text-muted-foreground">{t('fifoHint')}</span>
      </div>

      {/* Loading */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="space-y-4">
            {repeat(list.isPaging ? PAGE_SIZE : Math.min(2, PAGE_SIZE), (i) => (
              <InventoryGroupSkeleton key={i} groupBy={groupBy} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* Empty */}
      {!isLoading && inventory.length === 0 && (
        <div className="rounded-xl border border-border bg-card">{emptyList}</div>
      )}

      {/* Option C: Grouped Batch Cards */}
      {!isLoading && inventory.length > 0 && (
        <div aria-busy={reloading} className="space-y-4">
          {groups.map((group) => {
            const productItem = group.item;
            const productLow = productItem ? isBelowMinStock(productItem) : false;
            const productSamples = productItem ? num(productItem.atShopsStock) : 0;

            return (
              <section
                key={group.key}
                data-testid="inventory-group"
                className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-primary bg-card"
              >
                {/* Group Header */}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-muted/35 px-4 py-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    {groupBy === 'cycle' ? (
                      group.cycleCode && group.cycleId ? (
                        <Link
                          href={`/cycles/${group.cycleId}/details`}
                          className="inline-flex items-center rounded-md bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-bold text-primary transition-colors hover:bg-primary/15"
                        >
                          <bdi dir="ltr">{group.cycleCode}</bdi>
                        </Link>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-muted px-2.5 py-0.5 font-mono text-xs font-bold text-foreground">
                          {group.cycleCode ? <bdi dir="ltr">{group.cycleCode}</bdi> : t('noCycle')}
                        </span>
                      )
                    ) : productItem ? (
                      <>
                        <span className="text-sm font-bold text-foreground">
                          <ProductLink
                            id={productItem.productId}
                            name={localName(
                              { name: productItem.productName, nameAr: productItem.productNameAr },
                              locale,
                            )}
                          />
                        </span>
                        {productLow && (
                          <span
                            data-testid="low-stock-badge"
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-semibold text-destructive"
                          >
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            {t('low')}
                          </span>
                        )}
                        {productSamples > 0 && (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-info/12 px-2 py-0.5 text-xs font-semibold text-info">
                            {t('samplesShort', { count: fmt(productSamples) })}
                          </span>
                        )}
                      </>
                    ) : null}
                    <span className="text-xs text-muted-foreground">
                      {batchCountLabel(group.entries.length)}
                    </span>
                  </div>

                  {/* Group Big-Number Totals */}
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-display text-xl font-extrabold tabular-nums text-foreground">
                      <bdi dir="ltr">{fmt(group.units)}</bdi>
                    </span>
                    <span className="text-xs text-muted-foreground">{`${t('unitsWord')} ·`}</span>
                    <span className="font-display text-xl font-extrabold tabular-nums text-foreground">
                      <Money
                        value={group.value}
                        currencyClassName="font-sans text-xs font-bold text-muted-foreground"
                      />
                    </span>
                    <span className="text-xs text-muted-foreground">{t('atLandedCost')}</span>
                  </div>
                </div>

                {group.entries.length === 0 ? (
                  <div className="p-4">
                    <EmptyState size="compact" icon={null} title={t('noBatchesTitle')} />
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="scrollbar-clean hidden overflow-x-auto md:block">
                      <table className="w-full min-w-[55rem] table-fixed border-collapse text-sm">
                        <BatchHeader groupBy={groupBy} />
                        <tbody className="divide-y divide-border">
                          {group.entries.map(({ item, batch }) => {
                            const open = selectedBatchId === batch.id;
                            const isLow = isBelowMinStock(item);
                            const name = localName(
                              { name: item.productName, nameAr: item.productNameAr },
                              locale,
                            );
                            const age = ageDaysOf(batch);
                            const rem = num(batch.remainingQty);
                            const rec = num(batch.receivedQty ?? batch.remainingQty);
                            const pct = rec > 0 ? Math.min(100, Math.round((rem / rec) * 100)) : 0;
                            const unitCost = num(batch.landedUnitCostEgp);
                            const batchSamples = num(batch.atShopsQty);
                            const dateTooltip = [
                              batch.arrivedOn
                                ? `${t('arrived')}: ${formatDate(batch.arrivedOn)}`
                                : `${t('arrived')}: ${t('notArrivedYet')}`,
                              batch.receivedAt ?? batch.createdAt
                                ? `${t('received')}: ${formatDate((batch.receivedAt ?? batch.createdAt)!)}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ');

                            return (
                              <BatchTableRow
                                key={batch.id}
                                item={item}
                                batch={batch}
                                groupBy={groupBy}
                                open={open}
                                isLow={isLow}
                                name={name}
                                age={age}
                                rem={rem}
                                rec={rec}
                                pct={pct}
                                unitCost={unitCost}
                                batchSamples={batchSamples}
                                dateTooltip={dateTooltip}
                                movements={movementList}
                                loadingMovements={loadingMovements}
                                fmt={fmt}
                                onToggle={() => toggleBatch(batch.id)}
                              />
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Stacked Rows */}
                    <div className="divide-y divide-border md:hidden">
                      {group.entries.map(({ item, batch }) => {
                        const open = selectedBatchId === batch.id;
                        const isLow = isBelowMinStock(item);
                        const name = localName(
                          { name: item.productName, nameAr: item.productNameAr },
                          locale,
                        );
                        const age = ageDaysOf(batch);
                        const rem = num(batch.remainingQty);
                        const rec = num(batch.receivedQty ?? batch.remainingQty);
                        const unitCost = num(batch.landedUnitCostEgp);
                        const batchSamples = num(batch.atShopsQty);

                        return (
                          <div key={batch.id} className={cn(isLow && groupBy === 'cycle' && 'bg-destructive/5')}>
                            <button
                              type="button"
                              onClick={() => toggleBatch(batch.id)}
                              aria-expanded={open}
                              className="flex w-full cursor-pointer items-start justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-muted/40"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-foreground break-words">
                                    {groupBy === 'cycle' ? name : (batch.cycle?.code ?? '—')}
                                  </span>
                                  {groupBy === 'cycle' && isLow && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-destructive/12 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                      {t('low')}
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                  <BatchRef id={batch.id} className="font-mono text-xs text-muted-foreground" />
                                  <span>{'·'}</span>
                                  <span>{age === null ? t('pending') : t('days', { n: formatNumber(age) })}</span>
                                  <span>{'·'}</span>
                                  <Money value={unitCost} />
                                  {batchSamples > 0 && (
                                    <>
                                      <span>{'·'}</span>
                                      <span className="font-semibold text-foreground">
                                        {t('samplesShort', { count: fmt(batchSamples) })}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2 pt-0.5">
                                <span dir="ltr" className="whitespace-nowrap text-sm font-bold tabular-nums text-foreground">
                                  {fmt(rem)}
                                  <span className="text-xs font-normal text-muted-foreground">{`/${fmt(rec)}`}</span>
                                </span>
                                <ChevronDown
                                  className={cn(
                                    'size-4 text-muted-foreground transition-transform',
                                    open && 'rotate-180',
                                  )}
                                  aria-hidden="true"
                                />
                              </div>
                            </button>
                            {open && (
                              <div className="border-t border-border bg-background/60 p-3">
                                <BatchMovementList
                                  movements={movementList}
                                  loading={loadingMovements}
                                  remaining={batch.remainingQty}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            );
          })}

          {/* Products with no active batches (so filter results never vanish in cycle view) */}
          {noBatchItems.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="border-b border-border bg-muted/35 px-4 py-3">
                <h2 className="text-sm font-bold text-foreground">{t('noBatchesGroup')}</h2>
              </div>
              <ul className="divide-y divide-border">
                {noBatchItems.map((item) => {
                  const name = localName(
                    { name: item.productName, nameAr: item.productNameAr },
                    locale,
                  );
                  const isLow = isBelowMinStock(item);
                  const samples = num(item.atShopsStock);
                  return (
                    <li
                      key={item.productId}
                      data-testid="inventory-row"
                      data-product={item.productName}
                      data-low={isLow ? 'true' : 'false'}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <ProductLink id={item.productId} name={name} />
                        {isLow && (
                          <span
                            data-testid="low-stock-badge"
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-semibold text-destructive"
                          >
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            {t('low')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
                        {samples > 0 && (
                          <span data-testid="at-shops" className="font-semibold text-foreground">
                            {t('samplesShort', { count: fmt(samples) })}
                          </span>
                        )}
                        <span>{t('noBatchesTitle')}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* Pagination */}
      {!isLoading && list.total > 0 && (
        <Pagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.setPage}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}
      </PhoneSheet>
    </div>
  );
}

// ─── Subcomponents ────────────────────────────────────────────────────
function BatchTableRow({
  item,
  batch,
  groupBy,
  open,
  isLow,
  name,
  age,
  rem,
  rec,
  pct,
  unitCost,
  batchSamples,
  dateTooltip,
  movements,
  loadingMovements,
  fmt,
  onToggle,
}: {
  item: InventorySummary;
  batch: InventoryBatch;
  groupBy: GroupMode;
  open: boolean;
  isLow: boolean;
  name: string;
  age: number | null;
  rem: number;
  rec: number;
  pct: number;
  unitCost: number;
  batchSamples: number;
  dateTooltip: string;
  movements: BatchMovement[];
  loadingMovements: boolean;
  fmt: (v: number | string | null | undefined) => string;
  onToggle: () => void;
}) {
  const t = useTranslations('inventory');
  const { formatNumber } = useNumberFormat();
  const cycleId = batch.cycle?.id ?? batch.cycleId ?? null;
  const cycleCode = batch.cycle?.code ?? null;

  return (
    <>
      <tr
        data-testid="inventory-row"
        data-product={item.productName}
        data-low={isLow ? 'true' : 'false'}
        onClick={onToggle}
        className={cn(
          'cursor-pointer transition-colors hover:bg-muted/45',
          isLow && groupBy === 'cycle' && 'bg-destructive/5',
          open && 'bg-muted/30',
        )}
      >
        <td className="py-3 ps-4 pe-2">
          <ChevronDown
            className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        </td>
        <td className="px-3 py-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              {groupBy === 'cycle' ? (
                <span onClick={(e) => e.stopPropagation()} className="min-w-0 font-semibold text-foreground">
                  <ProductLink id={item.productId} name={name} />
                </span>
              ) : cycleCode && cycleId ? (
                <Link
                  href={`/cycles/${cycleId}/details`}
                  onClick={(e) => e.stopPropagation()}
                  className="font-mono text-sm font-semibold text-foreground hover:text-primary hover:underline"
                >
                  <bdi dir="ltr">{cycleCode}</bdi>
                </Link>
              ) : (
                <span className="font-mono text-sm font-semibold text-muted-foreground">{'—'}</span>
              )}
              {groupBy === 'cycle' && isLow && (
                <span
                  data-testid="low-stock-badge"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-semibold text-destructive"
                >
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  {t('low')}
                </span>
              )}
              {batchSamples > 0 && (
                <span
                  data-testid="at-shops"
                  className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-info/12 px-2 py-0.5 text-xs font-semibold text-info"
                >
                  {t('samplesShort', { count: fmt(batchSamples) })}
                </span>
              )}
            </div>
            <div className="font-mono text-xs text-muted-foreground">
              <BatchRef id={batch.id} />
            </div>
          </div>
        </td>
        <td className="whitespace-nowrap px-3 py-3" title={dateTooltip}>
          {age === null ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {t('pending')}
            </span>
          ) : (
            <span
              data-testid="batch-age"
              className={cn(
                'inline-block rounded-md px-2 py-0.5 text-xs font-bold tabular-nums',
                age > 120 ? 'bg-warning/15 text-warning' : 'bg-muted text-foreground',
              )}
            >
              {t('days', { n: formatNumber(age) })}
            </span>
          )}
        </td>
        <td className="px-3 py-3">
          <div className="flex items-center gap-2">
            <span dir="ltr" className="whitespace-nowrap font-bold tabular-nums text-foreground">
              {fmt(rem)}
              <span className="text-xs font-normal text-muted-foreground">{` / ${fmt(rec)}`}</span>
            </span>
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-[70px] shrink-0 overflow-hidden rounded-full bg-border"
            >
              <span
                className="block h-full rounded-full bg-stock"
                style={{ width: `${rem > 0 ? Math.max(5, pct) : 0}%` }}
              />
            </span>
          </div>
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-end tabular-nums text-muted-foreground">
          <Money value={unitCost} />
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-end font-semibold tabular-nums text-foreground">
          <Money value={rem * unitCost} />
        </td>
        <td className="whitespace-nowrap py-3 ps-3 pe-4">
          <VerificationBadge status={batch.verificationStatus ?? 'PENDING'} />
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="bg-background/60 p-4">
            <BatchMovementList
              movements={movements}
              loading={loadingMovements}
              remaining={batch.remainingQty}
            />
          </td>
        </tr>
      )}
    </>
  );
}

function VerificationBadge({ status }: { status: string }) {
  const t = useTranslations('inventory');
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-xs font-semibold text-success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        {t('verified')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">
      <Clock className="h-3 w-3" aria-hidden="true" />
      {t('pending')}
    </span>
  );
}
