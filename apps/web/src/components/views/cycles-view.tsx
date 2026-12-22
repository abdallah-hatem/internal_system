'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { CYCLE_STATUSES } from '@/lib/cycle-statuses';
import type { RemainderTag } from '@/lib/cycle-remainder';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { useServerList } from '@/lib/server-list';
import { ContinueSetupLink } from '@/components/cycles/continue-setup';
import { RemainderPill } from '@/components/cycles/cycle-parts';
import { CellBadge } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { ChevronRight, Plus, Route } from '@/components/ui/icons';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Money } from '@/components/ui/money';
import { NoMatch } from '@/components/ui/no-match';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';

// ─── Types ────────────────────────────────────────────────────────────
interface Cycle {
  parent?: { id: string; code: string } | null;
  id: string;
  code: string;
  originType: string;
  status: string;
  currency: string;
  startedOn: string;
  participants?: unknown[];
  purchaseOrders?: unknown[];
  shippingLegs?: unknown[];
  inventoryBatches?: unknown[];
  /** Its remainder (§8, 2026-12-01), for the "Remainder open" tag; null when none. */
  remainder?: RemainderTag | null;
}

/** The status options in lifecycle order (cancelled last). */
export const STATUS_ORDER: readonly string[] = CYCLE_STATUSES;

interface CycleProfit {
  cycleCode: string;
  profit: number;
  roiPct: number | null;
}

const SETUP_SET = new Set(['PLANNING', 'FUNDING', 'PURCHASING', 'PREPARING']);
const TRANSIT_SET = new Set([
  'IN_TRANSIT',
  'ARRIVED_UAE',
  'IN_TRANSIT_TO_EGYPT',
  'ARRIVED_EGYPT',
  'VERIFICATION',
]);

export const STATUS_COLORS: Record<string, string> = {
  PLANNING: 'bg-short-soft text-short',
  FUNDING: 'bg-short-soft text-short',
  PURCHASING: 'bg-short-soft text-short',
  PREPARING: 'bg-short-soft text-short',
  IN_TRANSIT: 'bg-info/15 text-info',
  ARRIVED_UAE: 'bg-info/15 text-info',
  IN_TRANSIT_TO_EGYPT: 'bg-info/15 text-info',
  ARRIVED_EGYPT: 'bg-info/15 text-info',
  VERIFICATION: 'bg-info/15 text-info',
  SELLING: 'bg-success/15 text-success',
  SETTLEMENT: 'bg-muted text-muted-foreground',
  CLOSED: 'bg-muted text-muted-foreground',
  CANCELLED: 'bg-destructive/15 text-destructive',
};

function railClassFor(status: string): string {
  if (SETUP_SET.has(status)) return 'border-s-short';
  if (TRANSIT_SET.has(status)) return 'border-s-info';
  if (status === 'SELLING') return 'border-s-success';
  if (status === 'CANCELLED') return 'border-s-destructive';
  return 'border-s-muted-foreground/45';
}

function activeRouteStep(originType: string, status: string): number {
  if (status === 'CANCELLED') return -1;
  if (originType === 'UAE_DIRECT') {
    if (SETUP_SET.has(status)) return 0;
    if (TRANSIT_SET.has(status)) return 1;
    if (status === 'SELLING') return 2;
    return 3;
  }
  if (SETUP_SET.has(status)) return 0;
  if (status === 'IN_TRANSIT' || status === 'ARRIVED_UAE') return 1;
  if (TRANSIT_SET.has(status)) return 2;
  if (status === 'SELLING') return 3;
  return 4;
}

// ─── Subcomponents & Skeletons ────────────────────────────────────────
function RouteProgressTrack({ originType, status }: { originType: string; status: string }) {
  const t = useTranslations('cycles');
  const steps =
    originType === 'UAE_DIRECT'
      ? [t('stepUae'), t('stepToEgypt'), t('stepSelling')]
      : [t('stepChina'), t('stepToUae'), t('stepEgypt'), t('stepSelling')];
  const current = activeRouteStep(originType, status);

  return (
    <div
      className={`grid gap-1.5 rounded-lg border border-border/70 bg-background px-3 py-2.5 ${
        steps.length === 3 ? 'grid-cols-3' : 'grid-cols-4'
      }`}
    >
      {steps.map((label, idx) => {
        const state = current < 0 ? 'off' : current > idx ? 'done' : current === idx ? 'now' : 'off';
        return (
          <div key={label} className="flex min-w-0 flex-col gap-1">
            <span
              className={`h-1 rounded-full ${
                state === 'done' ? 'bg-success' : state === 'now' ? 'bg-primary' : 'bg-border'
              }`}
            />
            <span
              className={`truncate text-[11px] font-bold ${
                state === 'now'
                  ? 'text-primary'
                  : state === 'done'
                    ? 'text-foreground'
                    : 'text-muted-foreground'
              }`}
            >
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function CycleCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="flex flex-col overflow-hidden rounded-[10px] border border-border border-s-4 border-s-muted bg-card"
    >
      <div className="space-y-3.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-6 w-28 rounded-md" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
        <SkeletonText size="xs" className="w-36" />
        <div className="grid grid-cols-4 gap-1.5 rounded-lg border border-border/70 bg-background px-3 py-2.5">
          {repeat(4, (i) => (
            <div key={i} className="space-y-1">
              <Skeleton className="h-1 rounded-full" />
              <SkeletonText size="xs" className="w-3/4" />
            </div>
          ))}
        </div>
        <div className="flex items-end justify-between pt-1">
          <div className="space-y-1.5">
            <SkeletonText size="xs" className="w-12" />
            <SkeletonText size="lg" className="w-28" />
          </div>
          <SkeletonText size="xs" className="w-12" />
        </div>
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-border/70 bg-background px-4 py-2.5">
        <SkeletonText size="xs" className="w-40" />
        <Skeleton className="size-4 rounded" />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function CyclesPage() {
  const t = useTranslations('cycles');
  const tc = useTranslations('common');
  const tr = useTranslations('remainder');
  const tph = useTranslations('placeholders');
  const locale = useLocale();
  const router = useRouter();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();

  const canCreate = useCan('cycle.create');

  const list = useServerList<Cycle>({
    queryKey: 'cycles',
    path: '/cycles',
    fixed: { includeRemainders: 'true' },
    filters: {
      status: 'status',
      origin: 'originType',
      sort: { param: 'sort', toApi: (v) => (v === 'oldest' ? 'oldest' : '') },
    },
    defaults: { sort: 'newest' },
    pageSize: 9,
  });
  const { rows: cycles, isLoading, reloading } = list;
  const statusFilter = list.get('status');
  const originFilter = list.get('origin');
  const sortFilter = list.get('sort') === 'oldest' ? 'oldest' : 'newest';
  const statusCounts = (list.meta?.statusCounts ?? {}) as Record<string, number>;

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

  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        icon={Route}
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={canCreate ? { label: t('create'), href: '/cycles/new' } : undefined}
      />
    ) : (
      <NoMatch filtered={list.filtered} onClear={list.clear} />
    );

  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <h1 className="apex-heading text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          {t('title')}
        </h1>
        {canCreate && (
          <Link
            href={`/${locale}/cycles/new`}
            className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('create')}
          </Link>
        )}
      </div>
      </PhoneCluster>
      <PhoneSheet>
      {/* Search + Solid Dropdown Filters (no status pill strip) */}
      <ListToolbar
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        searchClassName="sm:min-w-44 sm:grow sm:basis-44"
        onClear={list.filtered ? list.clear : undefined}
      >
        <Select
          id="cycle-status-filter"
          className="w-full sm:w-48"
          value={statusFilter}
          onChange={(v) => list.set('status', v || null)}
          clearable
          placeholder={tph('allStatuses')}
          options={STATUS_ORDER.map((s) => {
            const count = statusCounts[s] ?? 0;
            const label = codeLabel('cycleStatus', s);
            return {
              value: s,
              label: count > 0 ? `${label} (${formatNumber(count)})` : label,
            };
          })}
        />
        <Select
          id="cycle-origin-filter"
          className="w-full sm:w-44"
          value={originFilter}
          onChange={(v) => list.set('origin', v || null)}
          clearable
          placeholder={tph('allRoutes')}
          options={[
            { value: 'CHINA', label: t('china') },
            { value: 'UAE_DIRECT', label: t('uaeDirect') },
          ]}
        />
        <Select
          id="cycle-sort-filter"
          className="w-full sm:w-40"
          value={sortFilter}
          placeholder={t('sortNewest')}
          onChange={(v) => list.set('sort', v === 'oldest' ? 'oldest' : 'newest')}
          options={[
            { value: 'newest', label: t('sortNewest') },
            { value: 'oldest', label: t('sortOldest') },
          ]}
        />
      </ListToolbar>

      {/* Loading */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {repeat(list.pageSize, (i) => (
              <CycleCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* 3-Column Motorsport Telemetry Cards */}
      <div>
        {!isLoading &&
          (cycles.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">{emptyList}</div>
          ) : (
            <div
              data-testid="cycles-card-grid"
              aria-busy={reloading}
              className="grid grid-cols-1 gap-4  md:grid-cols-2 xl:grid-cols-3"
            >
              {cycles.map((cycle) => {
                const figure = profitByCode.get(cycle.code);
                const origin = cycle.originType === 'CHINA' ? t('china') : t('uaeDirect');

                return (
                  <article
                    key={cycle.id}
                    data-testid="cycle-card"
                    onClick={() => router.push(`/${locale}/cycles/${cycle.id}/details`)}
                    className={`group flex cursor-pointer flex-col overflow-hidden rounded-[10px] border border-border border-s-4 bg-card transition-colors hover:border-y-primary/45 hover:border-e-primary/45 ${railClassFor(
                      cycle.status,
                    )}`}
                  >
                    <div className="flex flex-1 flex-col gap-3.5 p-4">
                      {/* Code + Status pills */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-block rounded-md border border-border bg-background px-2 py-1 font-mono text-xs font-semibold text-foreground">
                          <bdi dir="ltr">{cycle.code}</bdi>
                        </span>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {cycle.remainder && (
                            <Link href={`/${locale}/cycles/${cycle.remainder.id}/details`} onClick={(event) => event.stopPropagation()}
                              className="rounded-full hover:underline">
                              <RemainderPill tag={cycle.remainder} />
                            </Link>
                          )}
                          <StatusBadge
                            status={cycle.status}
                            label={codeLabel('cycleStatus', cycle.status)}
                          />
                        </div>
                      </div>

                      {/* Origin + Currency */}
                      <div
                        data-testid="cycle-origin"
                        className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"
                      >
                        <Route className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                        <span>{origin}</span>
                        <span aria-hidden="true">·</span>
                        <bdi dir="ltr" className="font-mono">
                          {cycle.currency}
                        </bdi>
                      </div>

                      {/* Route progress */}
                      {cycle.parent ? (
                        <Link href={`/${locale}/cycles/${cycle.parent.id}/details`} onClick={(event) => event.stopPropagation()}
                          className="w-fit rounded-lg bg-stock/10 px-3 py-2 text-sm font-bold text-stock hover:underline">
                          {tr('parentLink', { code: cycle.parent.code })}
                        </Link>
                      ) : <RouteProgressTrack originType={cycle.originType} status={cycle.status} />}

                      {/* Profit + ROI */}
                      <div className="flex items-end justify-between gap-3 pt-0.5">
                        <div>
                          <span className="block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal">
                            {t('profit')}
                          </span>
                          <span
                            data-testid="cycle-profit"
                            className="mt-0.5 block text-xl font-extrabold tabular-nums"
                          >
                            <ProfitFigure figure={figure} />
                          </span>
                        </div>
                        {figure?.roiPct != null && (
                          <div className="text-end">
                            <span className="block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal">
                              {t(cycle.parent ? 'roiOnCapital' : 'roi')}
                            </span>
                            <span
                              data-testid="cycle-roi"
                              className="mt-0.5 block text-sm font-extrabold tabular-nums"
                              title={t(cycle.parent ? 'roiOnCapital' : 'roi')}
                            >
                              <RoiFigure figure={figure} />
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom telemetry strip */}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-background px-4 py-2.5">
                      <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                        {formatNumber(cycle.participants?.length ?? 0)} {t('participants')} ·{' '}
                        {!cycle.parent && <>{formatNumber(cycle.purchaseOrders?.length ?? 0)} {t('purchases')} ·{' '}</>}
                        <bdi>{formatDate(cycle.startedOn)}</bdi>
                      </span>
                      <div className="ms-auto flex items-center gap-2">
                        <ContinueSetupLink
                          cycleId={cycle.id}
                          status={cycle.status}
                          className="inline-flex min-h-8 cursor-pointer items-center gap-0.5 rounded-lg border border-primary/30 bg-primary/10 px-2.5 text-xs font-bold whitespace-nowrap text-primary transition-colors hover:bg-primary/15 touch-manipulation"
                        />
                        <Link
                          href={`/${locale}/cycles/${cycle.id}/details`}
                          data-testid="cycle-details"
                          onClick={(event) => event.stopPropagation()}
                          aria-label={`${tc('details')} ${cycle.code}`}
                          title={tc('details')}
                          className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-muted"
                        >
                          <ChevronRight
                            aria-hidden="true"
                            className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary rtl:rotate-180"
                          />
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ))}
      </div>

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

// ─── Helpers ──────────────────────────────────────────────────────────
function StatusBadge({ status, label }: { status: string; label: string }) {
  const color = STATUS_COLORS[status] ?? 'bg-muted text-muted-foreground';
  return <CellBadge className={color} title={label}>{label}</CellBadge>;
}

function ProfitFigure({ figure }: { figure?: CycleProfit }) {
  if (!figure) return <span className="text-muted-foreground">—</span>;
  return <Money value={figure.profit} className={signTone(figure.profit)} />;
}

const signTone = (n: number) =>
  n > 0 ? 'text-success' : n < 0 ? 'text-destructive' : 'text-foreground';

function RoiFigure({ figure }: { figure?: CycleProfit }) {
  const { formatNumber } = useNumberFormat();
  if (!figure || figure.roiPct == null) return <span className="text-muted-foreground">—</span>;
  return (
    <span dir="ltr" className={signTone(figure.roiPct)}>
      {formatNumber(figure.roiPct, { maximumFractionDigits: 1 })}%
    </span>
  );
}
