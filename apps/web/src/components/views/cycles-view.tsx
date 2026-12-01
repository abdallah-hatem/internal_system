'use client';
import { NoMatch } from '@/components/ui/no-match';
import { Money } from '@/components/ui/money';
import { useNumberFormat } from '@/lib/numbers';

import { useTranslations, useLocale } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { CYCLE_STATUSES } from '@/lib/cycle-statuses';
import { EmptyState } from '@/components/ui/empty-state';
import { ContinueSetupLink } from '@/components/cycles/continue-setup';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { Pagination, PAGE_SIZE } from '@/components/ui/pagination';
import { useServerList } from '@/lib/server-list';
import Link from 'next/link';
import { Route, Plus } from '@/components/ui/icons';

import { useCan } from '@/lib/can';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { DataTable, CellBadge, type Column } from '@/components/ui/data-table';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { CyclesSummary } from '@/components/summary/tab-summaries';
import { RemainderPill } from '@/components/cycles/cycle-parts';
import type { RemainderTag } from '@/lib/cycle-remainder';
// ─── Types ────────────────────────────────────────────────────────────
interface Cycle {
  id: string;
  code: string;
  originType: string;
  status: string;
  currency: string;
  startedOn: string;
  participants?: any[];
  purchaseOrders?: any[];
  shippingLegs?: any[];
  inventoryBatches?: any[];
  /** Its remainder (§8, 2026-12-01), for the "Remainder open" tag; null when none. */
  remainder?: RemainderTag | null;
}

/** The filter chips, in the order a cycle passes through them (cancelled last). */
export const STATUS_ORDER: readonly string[] = CYCLE_STATUSES;

/**
 * One cycle's line from the Analytics page's profitability figure.
 *
 * The list reads the same endpoint the Analytics page does rather than adding
 * up sales itself: profit is defined once, and a second sum here would drift
 * from it on the first change (rule 11). A cycle with nothing received yet is
 * absent from that figure, and shows a dash.
 */
interface CycleProfit {
  cycleCode: string;
  profit: number;
  roiPct: number | null;
}

export const STATUS_COLORS: Record<string, string> = {
  PLANNING: 'bg-gray-100 text-gray-600',
  FUNDING: 'bg-blue-100 text-blue-700',
  PURCHASING: 'bg-indigo-100 text-indigo-700',
  PREPARING: 'bg-violet-100 text-violet-700',
  IN_TRANSIT: 'bg-yellow-100 text-yellow-700',
  ARRIVED_UAE: 'bg-amber-100 text-amber-700',
  IN_TRANSIT_TO_EGYPT: 'bg-orange-100 text-orange-700',
  ARRIVED_EGYPT: 'bg-teal-100 text-teal-700',
  VERIFICATION: 'bg-cyan-100 text-cyan-700',
  SELLING: 'bg-green-100 text-green-700',
  SETTLEMENT: 'bg-emerald-100 text-emerald-700',
  CLOSED: 'bg-gray-200 text-gray-700',
  CANCELLED: 'bg-red-100 text-red-700',
};

// ─── Skeletons ────────────────────────────────────────────────────────
// The table's skeleton rows are drawn by DataTable from each column's
// `skeleton`; the phone card below is traced by hand. Change one, change the other.

function CycleCardSkeleton() {
  return (
    <div data-testid="skeleton-row" className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between mb-2">
        <SkeletonText className="w-28" />
        <Skeleton className="h-5 w-20 rounded-full" />
      </div>
      <div className="flex items-center gap-4">
        <SkeletonText size="xs" className="w-12" />
        <SkeletonText size="xs" className="w-20" />
        <SkeletonText size="xs" className="w-20" />
      </div>
      <div className="mt-2 flex items-center gap-4">
        <SkeletonText size="xs" className="w-24" />
        <SkeletonText size="xs" className="w-14" />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function CyclesPage() {
  const t = useTranslations('cycles');
  const tc = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();

  // The wizard writes the cycle (POST /cycles and the steps after it) — a
  // partner's. An investor is not offered a new cycle (R1b). Changing a
  // cycle's status is on its details page (CycleStatusButton), not here.
  const canCreate = useCan('cycle.create');

  // ── Queries ───────────────────────────────────────────────────────
  // One page, searched by code, filtered by status and paged by the API
  // (owner 2026-10-25); the pills' counts come with it.
  const list = useServerList<Cycle>({
    queryKey: 'cycles',
    path: '/cycles',
    filters: { status: 'status' },
  });
  const { rows: cycles, isLoading, reloading } = list;
  const statusFilter = list.get('status');
  const setStatusFilter = (s: string) => list.set('status', s || null);
  const statusCounts = (list.meta?.statusCounts ?? {}) as Record<string, number>;
  const allCount = Object.values(statusCounts).reduce((a, b) => a + b, 0);

  const { data: profitability = [] } = useQuery({
    queryKey: ['analytics', 'cycle-profitability'],
    queryFn: () => api.get('/analytics/cycle-profitability').then((r) => r.data.data ?? r.data),
  });
  const profitByCode = useMemo(
    () =>
      new Map<string, CycleProfit>(
        (Array.isArray(profitability) ? (profitability as CycleProfit[]) : []).map((p) => [
          p.cycleCode,
          p,
        ]),
      ),
    [profitability],
  );

  // ── Derived ───────────────────────────────────────────────────────

  // Nothing at all says what a cycle is and offers the first one; nothing for
  // this filter or search says only that.
  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        icon={Route}
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={canCreate ? { label: t('create'), href: '/cycles/new' } : undefined}
      />
    ) : (
      <NoMatch filtered={!!statusFilter} onClear={list.clear} />
    );

  // ── Columns ───────────────────────────────────────────────────────
  // Code (with its origin under it), status, participants, purchases, profit
  // (with its ROI under it), date, actions (components/ui/data-table.tsx).
  // Short values — a status chip, money, a date — never wrap. Each fixed
  // column fits its title in English and Arabic, and the actions fit Continue
  // setup beside Details. Nine columns that wide did not fit a 1440 screen, so
  // the origin, a two-word fact, moved under the code — the way the phone card
  // shows it. Eight did not fit 1280 (1060px in a 974px card, 2026-11-02), so
  // the ROI moved under the profit it is the return of: 952px.
  const columns: Column<Cycle>[] = [
    {
      key: 'code', header: t('code'), width: 'auto',
      skeleton: {
        kind: 'custom',
        render: () => (
          <>
            <SkeletonText size="xs" className="w-1/2" />
            <SkeletonText size="xs" className="w-1/3" />
          </>
        ),
      },
      cell: (cycle) => {
        const origin = cycle.originType === 'CHINA' ? t('china') : t('uaeDirect');
        return (
          <div className="min-w-0">
            <bdi className="block w-fit max-w-full truncate font-mono text-xs font-medium text-gray-900" title={cycle.code}>{cycle.code}</bdi>
            <p data-testid="cycle-origin" className="truncate text-xs text-gray-500" title={origin}>{origin}</p>
          </div>
        );
      },
    },
    {
      key: 'status', header: t('status'), width: '8.5rem',
      skeleton: {
        kind: 'custom',
        // Inline, around an empty line of text-xs, as the real chip is.
        render: () => <Skeleton className="inline-flex w-2/3 rounded-full py-0.5 text-xs before:content-['\200b']" />,
      },
      cell: (cycle) => (
        <>
          <StatusBadge status={cycle.status} label={codeLabel('cycleStatus', cycle.status)} />
          {/* Its slow tail, kept open (§8, 2026-12-01): never a row of its own. */}
          {cycle.remainder && (
            <div className="mt-1">
              <RemainderPill tag={cycle.remainder} />
            </div>
          )}
        </>
      ),
    },
    {
      key: 'participants', header: t('participants'), width: '6.5rem', kind: 'value', className: 'text-gray-600',
      skeleton: { kind: 'text', share: 'w-1/4' }, cell: (cycle) => cycle.participants?.length ?? 0,
    },
    {
      key: 'purchases', header: t('purchases'), width: '6rem', kind: 'value', className: 'text-gray-600',
      skeleton: { kind: 'text', share: 'w-1/4' }, cell: (cycle) => cycle.purchaseOrders?.length ?? 0,
    },
    {
      // Sized as the Sales list's Total is, for "-99,999,999.99 EGP" (132px):
      // an 8-digit profit spilled 8px out of 8.5rem (2026-11-02).
      key: 'profit', header: t('profitRoi'), width: '9.75rem', kind: 'value', align: 'end',
      skeleton: {
        kind: 'custom',
        render: () => (
          <>
            <SkeletonText className="ms-auto w-2/3" />
            <SkeletonText size="xs" className="ms-auto w-1/3" />
          </>
        ),
      },
      cell: (cycle) => {
        const figure = profitByCode.get(cycle.code);
        return (
          <div className="flex flex-col items-end">
            <span data-testid="cycle-profit"><ProfitFigure figure={figure} /></span>
            {/* Nothing sold, nothing to return: one dash for the pair, not two. */}
            {figure?.roiPct != null && (
              <span data-testid="cycle-roi" className="text-xs" title={t('roi')}><RoiFigure figure={figure} /></span>
            )}
          </div>
        );
      },
    },
    {
      // "10 أغسطس 2026" is 89px in Plex Arabic (2026-11-02; 6.75rem left 88).
      key: 'date', header: tc('date'), width: '7rem', kind: 'value', className: 'text-gray-500 text-xs',
      skeleton: { kind: 'text', size: 'xs', share: 'w-3/4' }, cell: (cycle) => <bdi>{formatDate(cycle.startedOn)}</bdi>,
    },
    {
      key: 'actions', header: tc('actions'), width: '13.75rem', align: 'end', className: 'whitespace-nowrap',
      skeleton: { kind: 'text', share: 'w-1/4' },
      cell: (cycle) => (
        <div className="flex items-center justify-end gap-3">
          {/* Continue setup comes first and Details last, so Details sits at
              the column's end in every row whether or not the cycle still has
              setup to do. */}
          {/* Tighter than its own default (px-3, gap-1) so it sits beside
              Details inside the column: 200px of actions spilled 5px out of
              194 (2026-11-02). */}
          <ContinueSetupLink
            cycleId={cycle.id}
            status={cycle.status}
            className="inline-flex min-h-9 cursor-pointer items-center gap-0.5 rounded-lg border border-primary-200 bg-primary-50 px-2 text-sm font-medium whitespace-nowrap text-primary-700 transition-colors hover:bg-primary-100 touch-manipulation"
          />
          {/* Details is offered for every cycle, in every status. A closed
              one is the one you most want to look back at. */}
          <button
            type="button"
            data-testid="cycle-details"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/${locale}/cycles/${cycle.id}/details`);
            }}
            className="inline-flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900"
          >
            {tc('details')}
          </button>
        </div>
      ),
    },
  ];

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900">{t('title')}</h1>
        {canCreate && (
        <Link
          href={`/${locale}/cycles/new`}
          className="inline-flex items-center gap-2 bg-primary-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-primary-700 transition-colors"
        >
          <Plus className="h-4 w-4" />
          {t('create')}
        </Link>
        )}
      </div>

      {/* The most profitable cycles, from Analytics' figure (owner 2026-10-18). */}
      <CyclesSummary />

      {/* Status filter tabs */}
      <div className="scrollbar-clean scrollbar-x flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        <button
          onClick={() => setStatusFilter('')}
          className={`whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
            statusFilter === '' ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
          }`}
        >
          {t('all')} ({allCount})
        </button>
        {STATUS_ORDER.map((s) => {
          const count = statusCounts[s] ?? 0;
          if (count === 0) return null;
          return (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                statusFilter === s ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {codeLabel('cycleStatus', s)} ({count})
            </button>
          );
        })}
      </div>

      {/* Search */}
      <ListToolbar search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }} />


      {/* Loading: the table's own header over skeleton rows, skeleton cards on a phone. */}
      {isLoading && <LoadingStatus />}

      {/* Desktop Table — the shared one (components/ui/data-table.tsx). At
          tablet width, if the row does not fit, it scrolls inside its own box.
          The row always opens the cycle's page; resuming setup is the separate
          "Continue setup" in the last column. */}
      <DataTable
        className="hidden md:block"
        density="tight"
        autoMin="8rem"
        columns={columns}
        rows={cycles}
        rowKey={(c) => c.id}
        isLoading={isLoading}
        stale={reloading}
        empty={emptyList}
        onRowClick={(cycle) => router.push(`/${locale}/cycles/${cycle.id}/details`)}
        rowClassName={() => 'hover:bg-primary-50'}
        rowProps={() => ({ 'data-testid': 'cycle-row' })}
      />

      {/* Mobile Cards */}
      {isLoading && (
        <SkeletonGroup className="md:hidden space-y-3">
          {repeat(PAGE_SIZE, (i) => <CycleCardSkeleton key={i} />)}
        </SkeletonGroup>
      )}
      {!isLoading && (
        <div className="md:hidden space-y-3">
          {cycles.length === 0 ? (
            <div className="rounded-xl border border-border bg-card">{emptyList}</div>
          ) : (
            cycles.map((cycle) => {
                const figure = profitByCode.get(cycle.code);
                return (
              <div
                key={cycle.id}
                data-testid="cycle-card"
                // Always the cycle's page, as the table row does; setup is
                // resumed from the card's own "Continue setup".
                onClick={() => router.push(`/${locale}/cycles/${cycle.id}/details`)}
                className="cursor-pointer rounded-xl border border-gray-200 bg-white p-4 transition-shadow hover:shadow-md"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-sm font-bold text-gray-900">{cycle.code}</span>
                  <span className="flex flex-wrap items-center justify-end gap-1.5">
                    {cycle.remainder && <RemainderPill tag={cycle.remainder} />}
                    <StatusBadge status={cycle.status} label={codeLabel('cycleStatus', cycle.status)} />
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs text-gray-500">
                  <span>{cycle.originType === 'CHINA' ? t('china') : t('uaeDirect')}</span>
                   <span>{t('participants')}: {cycle.participants?.length ?? 0}</span>
                  <span>{t('purchases')}: {cycle.purchaseOrders?.length ?? 0}</span>
                </div>
                <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
                  <span>
                    {t('profit')}: <ProfitFigure figure={figure} />
                  </span>
                  <span>
                    {t('roi')}: <RoiFigure figure={figure} />
                  </span>
                </div>
                <ContinueSetupLink
                  cycleId={cycle.id}
                  status={cycle.status}
                  className="mt-3 flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-primary-200 bg-primary-50 px-3 text-sm font-medium text-primary-700 touch-manipulation active:bg-primary-100"
                />
              </div>
              );
            })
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
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────
/** A status pill. The words come from `useCodeLabel`, so they are translated. */
function StatusBadge({ status, label }: { status: string; label: string }) {
  const color = STATUS_COLORS[status] ?? 'bg-gray-100 text-gray-600';

  return (
    <CellBadge className={color} title={label}>{label}</CellBadge>
  );
}

/** Profit from the analytics figure; a dash for a cycle it does not cover yet. */
function ProfitFigure({ figure }: { figure?: CycleProfit }) {
  if (!figure) return <span className="text-muted-foreground">—</span>;
  return (
    <Money
      value={figure.profit}
      className={signTone(figure.profit)}
    />
  );
}

/** A gain reads green, a loss red, nothing earned yet stays plain. */
const signTone = (n: number) =>
  n > 0 ? 'text-success' : n < 0 ? 'text-destructive' : 'text-foreground';

/** ROI is only meaningful once something has sold; otherwise a dash. */
function RoiFigure({ figure }: { figure?: CycleProfit }) {
  const { formatNumber } = useNumberFormat();
  if (!figure || figure.roiPct == null) return <span className="text-muted-foreground">—</span>;
  return (
    <span dir="ltr" className={signTone(figure.roiPct)}>
      {formatNumber(figure.roiPct, { maximumFractionDigits: 1 })}%
    </span>
  );
}
