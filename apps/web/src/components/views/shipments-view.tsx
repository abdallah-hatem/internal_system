'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAllRecords } from '@/lib/list-all';
import { useServerList } from '@/lib/server-list';
import { useCan } from '@/lib/can';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { LegCreateForm, LegEditForm, type LegRow } from '@/components/shipment/LegForm';
import { LegRoute } from '@/components/shipment/LegRoute';
import { CellBadge } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Edit, MapPin, Plus } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { FilterChoices, FilterGroup, ListToolbar } from '@/components/ui/list-toolbar';
import { Money } from '@/components/ui/money';
import { NoMatch } from '@/components/ui/no-match';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';

interface CycleOption {
  id: string;
  code: string;
  originType?: string;
}
/** A leg as the list returns it — the shared leg forms' own type. */
type Shipment = LegRow;

const LEG_STATUS_ORDER = [
  'PENDING',
  'PARTLY_DEPARTED',
  'IN_TRANSIT',
  'PARTLY_ARRIVED',
  'ARRIVED',
] as const;

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-muted text-muted-foreground',
  PARTLY_DEPARTED: 'bg-info/15 text-info',
  IN_TRANSIT: 'bg-info/15 text-info',
  PARTLY_ARRIVED: 'bg-short-soft text-short',
  ARRIVED: 'bg-success/15 text-success',
};

function railClassFor(status: string): string {
  if (status === 'ARRIVED') return 'border-s-success';
  if (status === 'PARTLY_ARRIVED') return 'border-s-short';
  if (status === 'PARTLY_DEPARTED' || status === 'IN_TRANSIT') return 'border-s-info';
  return 'border-s-muted-foreground/45';
}

// ─── Skeletons ────────────────────────────────────────────────────────
function LegCostSkeleton() {
  return (
    <div className="flex flex-col gap-1">
      <SkeletonText size="sm" className="w-24" lineClassName="h-[18px]" />
      <SkeletonText size="xs" className="w-16" lineClassName="h-[13px]" />
    </div>
  );
}

function ShipmentCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="flex flex-col overflow-hidden rounded-[10px] border border-border border-s-4 border-s-muted bg-card"
    >
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-6 w-32 rounded-md" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
        <Skeleton className="h-11 w-full rounded-lg" />
        <div className="flex items-center justify-between gap-2">
          <SkeletonText className="w-32" />
          <SkeletonText size="xs" className="w-20" />
        </div>
        <div className="flex items-center justify-between gap-2">
          <SkeletonText size="xs" className="w-24" />
          <SkeletonText size="xs" className="w-24" />
        </div>
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-border/70 bg-background px-4 py-2.5">
        <LegCostSkeleton />
        <Skeleton className="size-7 rounded-md" />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function ShipmentsPage() {
  const { formatDate } = useDateFormat();
  const codeLabel = useCodeLabel();
  const t = useTranslations('shipments');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  // An investor reads their cycles' legs; adding and editing one are a partner's (R1c).
  const may = { create: useCan('shippingLeg.create'), edit: useCan('shippingLeg.edit') };

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingShipment, setEditingShipment] = useState<Shipment | null>(null);

  const openEdit = (ship: Shipment) => setEditingShipment(ship);
  const closeEdit = () => setEditingShipment(null);
  const openCreate = () => setShowCreateModal(true);
  const closeCreate = () => setShowCreateModal(false);

  const list = useServerList<Shipment>({
    queryKey: 'shipments',
    path: '/shipping/legs',
    filters: { cycle: 'cycleId', status: 'status' },
    pageSize: 9,
  });
  const { rows: shipments, isLoading, reloading } = list;
  const cycleFilter = list.get('cycle');
  const statusFilter = list.get('status');
  const { items: cycles } = useAllRecords(['cycles'], '/cycles');
  const cycleList: CycleOption[] = Array.isArray(cycles) ? (cycles as CycleOption[]) : [];

  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={may.create ? { label: t('create'), onClick: openCreate } : undefined}
      />
    ) : (
      <NoMatch onClear={list.clear} />
    );

  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <h1 className="apex-heading text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          {t('title')}
        </h1>
        {may.create && (
          <button
            type="button"
            data-testid="create-action"
            onClick={openCreate}
            className="main-button inline-flex cursor-pointer justify-center items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('create')}
          </button>
        )}
      </div>
      </PhoneCluster>
      <PhoneSheet>
      {/* Search + Cycle & Status filters */}
      <ListToolbar
        {...list.toolbar}
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        filters={
          <>
            <FilterGroup label={tc('filterBy.status')}>
              <FilterChoices
                label={tc('filterBy.status')}
                testId="shipments-status-filter"
                value={statusFilter}
                onChange={(s) => list.set('status', s)}
                options={[
                  { value: '', label: tc('any') },
                  ...LEG_STATUS_ORDER.map((s) => ({ value: s as string, label: codeLabel('legStatus', s) })),
                ]}
              />
            </FilterGroup>
            <FilterGroup label={tc('filterBy.cycle')} testId="shipments-cycle-filter">
              <Select
                className="w-full"
                value={cycleFilter}
                onChange={(id) => list.set('cycle', id || null)}
                clearable
                placeholder={tph('allCycles')}
                searchPlaceholder={tph('searchCycles')}
                options={cycleList.map((c) => ({ value: c.id, label: c.code }))}
              />
            </FilterGroup>
          </>
        }
      />

      {/* Loading */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {repeat(list.pageSize, (i) => (
              <ShipmentCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* 3-Column Motorsport Telemetry Shipment Cards */}
      <div>
        {!isLoading &&
          (shipments.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">{emptyList}</div>
          ) : (
            <div
              data-testid="shipments-card-grid"
              aria-busy={reloading}
              className="grid grid-cols-1 gap-4  md:grid-cols-2 xl:grid-cols-3"
            >
              {shipments.map((ship) => (
                <article
                  key={ship.id}
                  data-testid="shipment-card"
                  onClick={may.edit ? () => openEdit(ship) : undefined}
                  className={`group flex flex-col overflow-hidden rounded-[10px] border border-border border-s-4 bg-card transition-colors ${
                    may.edit
                      ? 'cursor-pointer hover:border-y-primary/45 hover:border-e-primary/45'
                      : ''
                  } ${railClassFor(ship.status)}`}
                >
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-block rounded-md border border-border bg-background px-2 py-1 font-mono text-xs font-semibold text-foreground">
                          <bdi dir="ltr">{ship.cycle?.code ?? '—'}</bdi>
                        </span>
                        <bdi
                          data-testid="leg-sequence"
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          #{ship.sequence}
                        </bdi>
                      </div>
                      <StatusBadge status={ship.status} />
                    </div>

                    {/* Recessed visual route */}
                    <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-background px-3 py-2.5 text-sm font-semibold text-foreground">
                      <MapPin aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                      <LegRoute origin={ship.origin} destination={ship.destination} />
                    </div>

                    {/* Carrier + Tracking */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-foreground">
                        <LatinText>{ship.provider}</LatinText>
                      </span>
                      {ship.trackingRef && (
                        <bdi dir="ltr" className="font-mono text-muted-foreground">
                          {ship.trackingRef}
                        </bdi>
                      )}
                    </div>

                    {/* Dates */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {t('departedOn')}:{' '}
                        <strong className="font-semibold text-foreground">
                          {formatDate(ship.departedOn)}
                        </strong>
                      </span>
                      <span>
                        {t('arrivedOn')}:{' '}
                        <strong className="font-semibold text-foreground">
                          {formatDate(ship.arrivedOn)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Bottom telemetry strip */}
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 bg-background px-4 py-2.5">
                    <LegCost ship={ship} />
                    {may.edit && (
                      <button
                        type="button"
                        data-testid="edit-action"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEdit(ship);
                        }}
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] border border-border bg-card text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                        title={tc('edit')}
                      >
                        <Edit className="size-3.5" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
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

      {/* ─── Create Modal ──────────────────────────────────────────── */}
      {showCreateModal && (
        <LegCreateForm title={t('create')} testId="create" cycles={cycleList} onDone={closeCreate} />
      )}

      {/* ─── Edit Modal ────────────────────────────────────────────── */}
      {editingShipment && (
        <LegEditForm
          title={`${tc('edit')} — ${editingShipment.cycle?.code ?? ''} #${editingShipment.sequence}`}
          testId="edit"
          leg={editingShipment}
          onDone={closeEdit}
        />
      )}
      </PhoneSheet>
    </div>
  );
}

/**
 * Leg cost in EGP, with the rate that produced it.
 */
function LegCost({ ship }: { ship: Shipment }) {
  const t = useTranslations('shipments');
  const { formatNumber } = useNumberFormat();
  const egp = ship.amountEgp ?? ship.amount;
  if (egp === null || egp === undefined || egp === '') {
    return <span className="text-sm font-bold text-muted-foreground">—</span>;
  }

  const value = Number(egp);
  if (!Number.isFinite(value)) {
    return <span className="text-sm font-bold text-muted-foreground">—</span>;
  }

  const fmt = (n: number, max = 0) => formatNumber(n, { maximumFractionDigits: max });
  const rate = ship.ratePerUnit != null ? Number(ship.ratePerUnit) : null;
  const basisHint =
    ship.costBasis === 'PER_PIECE' && rate != null
      ? t('basisPerPiece', { rate: fmt(rate, 4), qty: fmt(Number(ship.chargeablePieces ?? 0)) })
      : ship.costBasis === 'PER_WEIGHT' && rate != null
        ? t('basisPerWeight', {
            rate: fmt(rate, 4),
            qty: fmt(Number(ship.chargeableWeightKg ?? 0), 3),
          })
        : null;

  return (
    <span className="inline-flex flex-col leading-tight">
      <Money value={value} className="whitespace-nowrap text-sm font-extrabold text-foreground" />
      {basisHint && (
        <span data-testid="leg-cost-basis" className="whitespace-nowrap text-[11px] text-muted-foreground">
          {basisHint}
        </span>
      )}
    </span>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const codeLabel = useCodeLabel();
  const labelKey = codeLabel('legStatus', status);
  const color = STATUS_COLORS[status] ?? 'bg-muted text-muted-foreground';

  return <CellBadge className={color}>{labelKey}</CellBadge>;
}
