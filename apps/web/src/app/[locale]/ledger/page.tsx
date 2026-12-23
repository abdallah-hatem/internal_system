'use client';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { NoMatch } from '@/components/ui/no-match';
import { Money } from '../../../components/ui/money';
import { Select } from '../../../components/ui/select';

import { useTranslations } from 'next-intl';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Pagination, PAGE_SIZE } from '../../../components/ui/pagination';
import { useServerList } from '@/lib/server-list';
import { useApiError } from '@/lib/api-error';
import { fetchAll } from '@/lib/list-all';
import { Plus, Eye, Edit, RotateCcw, ArrowUpRight, ArrowDownRight } from '@/components/ui/icons';
import { useDateFormat } from '../../../lib/dates';
import { useToast } from '../../../components/ui/toast';
import { TextareaField } from '../../../components/ui/textarea-field';
import { LedgerEntryDialog } from '@/components/ledger/LedgerEntryDialog';
import { LedgerEditDialog } from '@/components/ledger/LedgerEditDialog';
import { MANUAL_CATEGORIES, manualKindOf } from '@/lib/ledger-categories';
import { downloadCsv, datedFilename } from '../../../lib/export-csv';
import { Download } from '@/components/ui/icons';
import { ValidatedForm } from '@/components/ui/validated-form';
import { EmptyState } from '@/components/ui/empty-state';
import { useCodeLabel } from '@/lib/labels';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';
import { StatementSummary, type Statement } from '@/components/ledger/statement-summary';
import { cn } from '@/lib/utils';
import { DataTable, DataTableSkeletonRow, type Column } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { DateRangeFilter } from '@/components/ui/date-range-filter';
import { FilterChoices, FilterGroup, ListToolbar, listSort } from '@/components/ui/list-toolbar';

/** A choice with how many rows it would show, once that is known. */
const withCount = (label: string, count: number | undefined) => (count === undefined ? label : `${label} · ${count}`);

// ─── Types ────────────────────────────────────────────────────────────
/** Who recorded a ledger row: the partner's name, else the login's email. */
const actorName = (e: { actor?: LedgerEntry['actor'] }) => e.actor?.partner?.displayName ?? e.actor?.email ?? '—';

interface LedgerEntry {
  id: string;
  type: string;
  category: string;
  direction: string;
  amount: number;
  currency: string;
  fxRateToEgp?: number;
  cycle?: { id: string; code: string };
  /** Who recorded it (owner 2026-10-22); null on rows from before anyone was recorded. */
  actor?: { id: string; email: string; partner?: { displayName: string } | null } | null;
  relatedType?: string;
  relatedId?: string;
  reason?: string;
  reversalOfId?: string | null;
  /** The Cairo day the money moved (manual entries, L6); else createdAt. */
  occurredOn?: string | null;
  originalAmount?: number | string | null;
  originalCurrency?: string | null;
  /** A partner who paid this expense from his own pocket (§9 "Paid by"); null: the business. */
  paidBy?: { id: string; partner?: { displayName: string } | null } | null;
  createdAt: string;
}

/** When it happened: the day a manual entry names, else when it was written. */
const entryDate = (e: LedgerEntry) => e.occurredOn ?? e.createdAt;

/**
 * Only a hand-written entry is reversed from here; a flow's row is undone
 * where it was made, and a reversal is never reversed (§9).
 */
const reversible = (e: LedgerEntry) => !e.relatedType && !e.reversalOfId;

/** What it was for and its note can be corrected on a hand-written entry (§9, 2026-12-22); an undone one the server refuses. */
const editable = (e: LedgerEntry) => reversible(e) && !!manualKindOf(e.category);

const TYPE_KEYS: Record<string, string> = {
  PURCHASE: 'purchase',
  PURCHASE_PAYMENT: 'purchase',
  PURCHASE_COST: 'purchaseCost',
  PURCHASE_REFUND: 'refund',
  SHIPPING: 'shipping',
  SHIPPING_COST: 'shipping',
  CUSTOMS_FEES: 'fees',
  FEES: 'fees',
  SALE: 'sale',
  SALE_REVENUE: 'saleRevenue',
  PAYMENT: 'payment',
  PAYMENT_RECEIVED: 'paymentReceived',
  REFUND: 'refund',
  ADJUSTMENT: 'adjustment',
  INVESTMENT: 'investment',
  SETTLEMENT: 'settlement',
  SETTLEMENT_PAYOUT: 'settlementPayout',
  SETTLEMENT_REVERSAL: 'settlementReversal',
  SUPPLIER_REFUND: 'supplierRefund',
  SALE_RETURN: 'saleReturn',
  REFUND_PAID: 'refundPaid',
  EXPENSE: 'expense',
  OTHER_INCOME: 'otherIncome',
  CAPITAL_CONTRIBUTION: 'capitalContribution',
  LENDER_FINANCING: 'lenderFinancing',
  LENDER_REPAYMENT: 'lenderRepayment',
  STOCK_TRANSFER: 'stockTransfer',
  STOCK_TRANSFER_REVERSAL: 'stockTransferReversal',
  PROFIT_DRAW: 'profitDraw',
  PROFIT_DRAW_REVERSAL: 'profitDrawReversal',
  CAPITAL_RETURN_EARLY: 'capitalBackEarly',
  CAPITAL_RETURN_EARLY_REVERSAL: 'capitalBackEarlyReversal',
};

const DIRECTION_COLORS: Record<string, string> = {
  INFLOW: 'bg-success/10 text-success',
  OUTFLOW: 'bg-destructive/10 text-destructive',
};

// ─── Skeletons ────────────────────────────────────────────────────────
const INSPECTOR_FRAME = 'min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 xl:p-5';
const PHONE_LIST = 'overflow-hidden rounded-xl border border-border bg-card md:hidden';
const SELECTED_ROW = 'bg-primary/5 [&>td:first-child]:border-s-[3px] [&>td:first-child]:border-s-primary';

function EntryDescriptionSkeleton() {
  return (
    <div className="min-w-0 flex-1">
      <SkeletonText className="w-1/2" />
      <SkeletonText size="xs" className="w-5/6" />
    </div>
  );
}

function LedgerCardSkeleton() {
  return (
    <div data-testid="skeleton-row" className="space-y-2 border-b border-border p-4 last:border-b-0">
      <div className="flex justify-between">
        <SkeletonText size="xs" className="w-20" />
        <SkeletonText size="xs" className="w-24" />
      </div>
      <div className="flex items-center justify-between gap-2">
        <EntryDescriptionSkeleton />
        <SkeletonText className="w-24" />
      </div>
    </div>
  );
}

function InspectorSkeleton() {
  return (
    <div className={INSPECTOR_FRAME} data-testid="ledger-inspector-skeleton">
      <div className="flex items-center justify-between gap-2">
        <SkeletonText size="xs" className="w-24" />
        <Skeleton className="h-6 w-20 rounded-full" />
      </div>
      <div className="space-y-1">
        <SkeletonText size="2xl" className="w-36" />
        <SkeletonText className="w-5/6" />
      </div>
      <div className="space-y-3 border-y border-dashed border-border py-4">
        {repeat(5, (i) => (
          <div className="flex justify-between gap-2" key={i}>
            <SkeletonText className="w-16" />
            <SkeletonText className="w-24" />
          </div>
        ))}
      </div>
      <SkeletonText className="w-14" />
    </div>
  );
}

/** Every type code the office shows under one name (`purchase` -> PURCHASE,PURCHASE_PAYMENT). */
const typeCodesOf = (name: string) =>
  Object.keys(TYPE_KEYS)
    .filter((code) => TYPE_KEYS[code] === name)
    .join(',') || name;

// ─── Main Page ────────────────────────────────────────────────────────
export default function LedgerPage() {
  const { user } = useAuth();
  const canWrite = user?.role === 'CORE_PARTNER';
  const [activeId, setActiveId] = useState<string | null>(null);
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const t = useTranslations('ledger');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');

  // `type` is a free-form column: fall back to the raw value rather than
  // asking next-intl for a message key that does not exist.
  const typeLabel = (type: string) => (TYPE_KEYS[type] ? t(TYPE_KEYS[type]) : type);
  // A category in the reader's language — the manual list and the ones the
  // flows write; free text written before L6 comes back exactly as written.
  const categoryLabel = (category?: string | null) => (!category ? '—' : codeLabel('ledgerCategory', category));
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const apiError = useApiError();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const openCreate = () => setShowCreateModal(true);
  const [editing, setEditing] = useState<LedgerEntry | null>(null);
  const [showReverseModal, setShowReverseModal] = useState(false);
  const [viewingEntry, setViewingEntryState] = useState<LedgerEntry | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<LedgerEntry | null>(null);
  // `?entry=<id>` — a row of Analytics' "what made this bar" (2026-10-28) —
  // opens that entry, wherever it is in the list. Read once, and forgotten
  // the moment an entry is opened or closed, so it never reopens behind you.
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [linkedEntryId, setLinkedEntryId] = useState(() => searchParams.get('entry'));
  const setViewingEntry = (entry: LedgerEntry | null) => {
    if (linkedEntryId) {
      setLinkedEntryId(null);
      const rest = new URLSearchParams(searchParams.toString());
      rest.delete('entry');
      const qs = rest.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
    setViewingEntryState(entry);
  };
  const viewingId = viewingEntry?.id ?? linkedEntryId;

  // ── Queries ───────────────────────────────────────────────────────
  // One page, searched, filtered and paged by the API (owner 2026-10-25).
  // The URL says the type by the name the office shows (`?type=purchase`);
  // the API is sent every type code shown under that name.
  const list = useServerList<LedgerEntry>({
    queryKey: 'ledger',
    path: '/ledger',
    filters: {
      direction: 'direction',
      cycleId: 'cycleId',
      type: { param: 'type', toApi: typeCodesOf },
      category: 'category',
      from: 'from',
      to: 'to',
    },
  });
  const { rows: entries, isLoading, reloading } = list;
  const active = entries.find((e) => e.id === activeId) ?? entries[0];
  const cycleFilter = list.get('cycleId');
  const { data: cycles = [] } = useQuery({
    queryKey: ['ledger', 'cycles'],
    queryFn: () => api.get('/ledger/cycles').then((r) => r.data.data as { code: string; id: string }[]),
  });
  const statement = useQuery({
    queryKey: ['ledger', 'statement', list.exportParams],
    placeholderData: keepPreviousData,
    staleTime: 0,
    queryFn: () => api.get('/ledger/statement', { params: list.exportParams }).then((r) => r.data.data as Statement),
  });
  const summary = statement.data?.points ? statement.data : undefined;
  const directionFilter = list.get('direction');
  const typeFilter = list.get('type');
  const categoryFilter = list.get('category');
  // Every category the ledger holds, not only those on the page showing.
  const { data: categoriesInUse = [] } = useQuery({
    queryKey: ['ledger', 'categories'],
    queryFn: () => api.get('/ledger/categories').then((r) => (r.data.data ?? []) as string[]),
  });

  const { data: entryDetail } = useQuery({
    queryKey: ['ledger-entry', viewingId],
    queryFn: () => api.get(`/ledger/${viewingId}`).then((r) => r.data.data ?? r.data),
    enabled: !!viewingId,
  });

  // ── Mutations ─────────────────────────────────────────────────────
  const reverseMutation = useMutation({
    mutationFn: (data: { reason: FormDataEntryValue | null }) => api.post(`/ledger/${selectedEntry!.id}/reverse`, data),
    onError: (e: unknown) => toast(apiError(e, tc('error')), 'error'),
    onSuccess: () => {
      toast(t('entryReversed'), 'success');
      for (const key of ['ledger', 'analytics', 'partner-accounts', 'cycles', 'cycle', 'settlements', 'settlement'])
        void queryClient.invalidateQueries({ queryKey: [key] });
      setShowReverseModal(false);
      setSelectedEntry(null);
    },
  });

  // ── Derived ───────────────────────────────────────────────────────

  // Nothing at all says what goes here and offers the first one; nothing for
  // this search or filter says only that (UX #12).
  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={canWrite ? { label: t('create'), onClick: openCreate } : undefined}
      />
    ) : (
      <NoMatch filtered={!!(cycleFilter || directionFilter || typeFilter || categoryFilter)} onClear={list.clear} />
    );

  const detail = (entryDetail as LedgerEntry) ?? viewingEntry;

  // ── Handlers ──────────────────────────────────────────────────────
  const handleReverse = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    reverseMutation.mutate({
      reason: fd.get('reason'),
    });
  };

  const signed = (e: LedgerEntry) => (
    <span
      dir="ltr"
      className={cn(
        'inline-flex items-center font-bold tabular-nums',
        e.direction === 'INFLOW' ? 'text-success' : 'text-destructive',
      )}
    >
      <span className="sr-only">{e.direction === 'INFLOW' ? t('inflow') : t('outflow')}</span>
      {e.direction === 'INFLOW' ? '+' : ''}
      <Money value={Number(e.amount) * (e.direction === 'INFLOW' ? 1 : -1)} currency={e.currency} />
    </span>
  );
  const description = (e: LedgerEntry) => (
    <span className="block min-w-0 text-start">
      <bdi className="block truncate font-semibold">{categoryLabel(e.category)}</bdi>
      <span className="block truncate text-xs text-muted-foreground">
        {e.paidBy && (
          <span className="me-1 after:content-['·'] after:ms-1" data-testid="ledger-paid-by">
            {t('paidByTag', { partner: e.paidBy.partner?.displayName ?? '' })}
          </span>
        )}
        <bdi>{e.reason || typeLabel(e.type)}</bdi>
      </span>
    </span>
  );
  const reverse = (e: LedgerEntry) => {
    setSelectedEntry(e);
    setShowReverseModal(true);
  };
  const panel = (e: LedgerEntry) => (
    <aside className={INSPECTOR_FRAME} data-testid="ledger-inspector">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-muted-foreground">
          {t('entryNo')}{' '}
          <bdi className="font-mono" title={e.id}>
            {e.id.slice(0, 8)}
          </bdi>
        </h2>
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold',
            DIRECTION_COLORS[e.direction],
          )}
        >
          {e.direction === 'INFLOW' ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
          {e.direction === 'INFLOW' ? t('inflow') : t('outflow')}
        </span>
      </div>
      <div className="space-y-1">
        <div className="font-display text-2xl">{signed(e)}</div>
        {e.originalAmount != null && e.originalCurrency && (
          <Money className="text-sm text-muted-foreground" value={e.originalAmount} currency={e.originalCurrency} />
        )}
        {e.reason && (
          <p className="break-words text-sm" dir="auto">
            {e.reason}
          </p>
        )}
      </div>
      <dl className="space-y-3 border-y border-dashed border-border py-4 text-sm">
        {[
          [t('date'), formatDate(entryDate(e))],
          [t('category'), categoryLabel(e.category)],
          [t('type'), typeLabel(e.type)],
          [t('cycle'), e.cycle?.code ?? '—'],
          [t('createdBy'), actorName(e)],
          ...(e.paidBy ? [[t('paidBy'), e.paidBy.partner?.displayName ?? '—']] : []),
        ].map(([label, value]) => (
          <div key={label} className="flex items-start justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words text-end font-semibold">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-semibold">
        <button
          type="button"
          className="inline-flex items-center gap-1 hover:underline"
          onClick={() => setViewingEntry(e)}
        >
          <Eye className="size-4" />
          {tc('view')}
        </button>
        {canWrite && editable(e) && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-2 hover:bg-muted"
            onClick={() => setEditing(e)}
          >
            <Edit className="size-4" />
            {t('edit')}
          </button>
        )}
        {canWrite && reversible(e) && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-card px-3 py-2 text-destructive hover:bg-destructive/10"
            title={t('reverse')}
            onClick={() => reverse(e)}
          >
            <RotateCcw className="size-4" />
            {t('reverse')}
          </button>
        )}
      </div>
    </aside>
  );
  const columns: Column<LedgerEntry>[] = [
    {
      key: 'date',
      skeleton: { kind: 'text', size: 'xs', share: 'w-20' },
      header: t('date'),
      width: '8rem',
      kind: 'value',
      className: 'text-xs text-muted-foreground',
      cell: (e) => formatDate(entryDate(e)),
    },
    {
      key: 'entry',
      skeleton: { kind: 'custom', render: () => <EntryDescriptionSkeleton /> },
      header: t('entry'),
      width: 'auto',
      title: (e) => e.reason || categoryLabel(e.category),
      cell: (e) => (
        <button
          type="button"
          className="block w-full min-w-0 rounded-sm text-start"
          aria-pressed={active?.id === e.id}
          onClick={() => setActiveId(e.id)}
        >
          {description(e)}
        </button>
      ),
    },
    {
      key: 'cycle',
      skeleton: { kind: 'text', size: 'xs', share: 'w-24' },
      header: t('cycle'),
      width: '8.5rem',
      kind: 'label',
      className: 'font-mono text-xs text-muted-foreground',
      title: (e) => e.cycle?.code,
      cell: (e) => e.cycle?.code ?? '—',
    },
    {
      key: 'amount',
      skeleton: { kind: 'text', share: 'w-28' },
      header: t('amount'),
      width: '11rem',
      align: 'end',
      kind: 'value',
      cell: signed,
    },
  ];
  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Whatever the filters currently show, not the whole table — the
            filtered view is the question being asked. Amount goes out as a
            number so the spreadsheet can total it. */}
          <button
            type="button"
            onClick={() =>
              void fetchAll<LedgerEntry>('/ledger', list.exportParams, Infinity)
                .then(({ items: matching }) =>
                  downloadCsv(datedFilename('ledger'), matching, [
                    { header: tc('date'), value: (e) => entryDate(e)?.slice(0, 10) ?? '' },
                    { header: t('direction'), value: (e) => e.direction },
                    { header: t('category'), value: (e) => categoryLabel(e.category) },
                    { header: tc('amount'), value: (e) => e.amount },
                    { header: t('currency'), value: (e) => e.currency },
                    { header: t('cycle'), value: (e) => e.cycle?.code ?? '' },
                    { header: t('by'), value: (e) => (e.actor ? actorName(e) : '') },
                    { header: t('reason'), value: (e) => e.reason ?? '' },
                  ]),
                )
                .catch((e) => toast(apiError(e, tc('error')), 'error'))
            }
            disabled={list.total === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {tc('export')}
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              <Plus className="h-4 w-4" />
              {t('create')}
            </button>
          )}
        </div>
      </div>

      <StatementSummary data={summary} failed={statement.isError} busy={statement.isPlaceholderData} />
      </PhoneCluster>
      <PhoneSheet>
      <ListToolbar
        {...list.toolbar}
        search={{
          value: list.search,
          onChange: list.setSearch,
          placeholder: t('search'),
          phonePlaceholder: t('searchPhone'),
        }}
        filters={
          <>
            <FilterGroup label={tc('filterBy.direction')}>
              <FilterChoices
                label={tc('filterBy.direction')}
                testId="ledger-direction-filter"
                value={directionFilter}
                onChange={(v) => list.set('direction', v)}
                options={[
                  { value: '', label: withCount(t('all'), summary && summary.inCount + summary.outCount) },
                  { value: 'INFLOW', label: withCount(t('inflow'), summary?.inCount) },
                  { value: 'OUTFLOW', label: withCount(t('outflow'), summary?.outCount) },
                ]}
              />
            </FilterGroup>
            <FilterGroup label={tc('filterBy.moved')}>
              <DateRangeFilter
                inFilters
                idPrefix="ledger"
                value={{ from: list.get('from'), to: list.get('to') }}
                onChange={(r) => list.setMany({ from: r.from || null, to: r.to || null })}
              />
            </FilterGroup>
            <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
              <FilterGroup label={tc('filterBy.type')} testId="ledger-type-filter">
                <Select
                  className="w-full"
                  value={typeFilter}
                  onChange={(v) => list.set('type', v || null)}
                  clearable
                  placeholder={t('allTypes')}
                  searchPlaceholder={tph('searchTypes')}
                  options={[...new Set(Object.values(TYPE_KEYS))].map((label) => ({
                    value: label,
                    label: t(label),
                  }))}
                />
              </FilterGroup>
              {/* The one manual list (L6), in words, then any other category the
                  ledger holds — a flow's, or free text from before — as written. */}
              <FilterGroup label={tc('filterBy.category')} testId="ledger-category-filter">
                <Select
                  className="w-full"
                  value={categoryFilter}
                  onChange={(v) => list.set('category', v || null)}
                  clearable
                  placeholder={t('allCategories')}
                  searchPlaceholder={tph('searchCategories')}
                  options={[
                    ...MANUAL_CATEGORIES.map((c) => ({
                      value: c,
                      label: codeLabel('ledgerCategory', c),
                      hint: manualKindOf(c) === 'EXPENSE' ? t('kindExpense') : t('kindIncome'),
                    })),
                    ...categoriesInUse
                      .filter((c) => !manualKindOf(c))
                      .sort()
                      .map((c) => ({ value: c, label: categoryLabel(c) })),
                  ]}
                />
              </FilterGroup>
              <FilterGroup label={tc('filterBy.cycle')} testId="ledger-cycle-filter">
                <Select
                  className="w-full"
                  value={cycleFilter}
                  clearable
                  placeholder={t('allCycles')}
                  searchPlaceholder={tph('searchCycles')}
                  onChange={(v) => list.set('cycleId', v || null)}
                  options={[
                    { value: 'none', label: t('noCycleFilter') },
                    ...cycles.map((c) => ({ value: c.id, label: c.code })),
                  ]}
                />
              </FilterGroup>
            </div>
          </>
        }
        sort={listSort(list, {
          newest: tc('sorts.newest'),
          oldest: tc('sorts.oldest'),
          largest: tc('sorts.largest'),
        })}
        after={
          list.error && (
            <p role="alert" data-testid="ledger-range-error" className="text-sm text-destructive">
              {apiError(list.error, tc('error'))}
            </p>
          )
        }
      />

      {(isLoading || statement.isLoading) && <LoadingStatus />}
      <div
        className={cn(
          'grid min-w-0 items-start gap-5',
          (isLoading || entries.length > 0) && 'xl:grid-cols-[minmax(0,1fr)_19rem] 2xl:grid-cols-[minmax(0,1fr)_21rem]',
        )}
      >
        <div className="min-w-0 space-y-3">
          <DataTable
            className="hidden md:block"
            autoMin="10rem"
            columns={columns}
            rows={entries}
            rowKey={(e) => e.id}
            isLoading={isLoading}
            skeletonRows={PAGE_SIZE - 1}
            beforeRows={
              isLoading && (
                <>
                  <DataTableSkeletonRow columns={columns} className={SELECTED_ROW} />
                  <tr className="xl:hidden">
                    <td colSpan={columns.length} className="p-3">
                      <InspectorSkeleton />
                    </td>
                  </tr>
                </>
              )
            }
            stale={reloading}
            empty={emptyList}
            onRowClick={(e) => setActiveId(e.id)}
            rowClassName={(e) => (e.id === active?.id ? SELECTED_ROW : undefined)}
            afterRow={(e) =>
              e.id === active?.id ? (
                <tr className="xl:hidden">
                  <td colSpan={columns.length} className="p-3">
                    {panel(e)}
                  </td>
                </tr>
              ) : null
            }
          />
          {isLoading ? (
            <SkeletonGroup className={PHONE_LIST} testId="ledger-phone-skeleton">
              {repeat(PAGE_SIZE, (i) => (
                <LedgerCardSkeleton key={i} />
              ))}
            </SkeletonGroup>
          ) : (
            <div aria-busy={reloading} className={PHONE_LIST}>
              {!entries.length
                ? emptyList
                : entries.map((e) => {
                    const expanded = e.id === activeId;
                    return (
                      <div key={e.id} data-testid="ledger-card" className="border-b border-border last:border-b-0">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => setActiveId(expanded ? null : e.id)}
                          className={cn(
                            'flex w-full flex-wrap items-center justify-between gap-2 p-4 text-sm',
                            expanded && 'bg-primary/5',
                          )}
                        >
                          <span className="flex w-full items-center justify-between text-xs text-muted-foreground">
                            <span>{formatDate(entryDate(e))}</span>
                            <bdi>{e.cycle?.code}</bdi>
                          </span>
                          <span className="min-w-0 flex-1">{description(e)}</span>
                          {signed(e)}
                        </button>
                        {expanded && <div className="p-2">{panel(e)}</div>}
                      </div>
                    );
                  })}
            </div>
          )}
        </div>
        {(isLoading || active) && (
          <div className="sticky top-24 hidden min-w-0 xl:block">
            {isLoading ? (
              <SkeletonGroup testId="ledger-side-skeleton">
                <InspectorSkeleton />
              </SkeletonGroup>
            ) : (
              panel(active)
            )}
          </div>
        )}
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

      {/* ─── Record money in or out (L6) ───────────────────────────── */}
      <LedgerEntryDialog open={showCreateModal} onClose={() => setShowCreateModal(false)} />

      {editing && <LedgerEditDialog entry={editing} onClose={() => setEditing(null)} />}

      {/* ─── Reverse Modal ─────────────────────────────────────────── */}
      {showReverseModal && selectedEntry && (
        <Dialog
          title={t('reverse')}
          onClose={() => {
            setShowReverseModal(false);
            setSelectedEntry(null);
          }}
          footer={
            <>
              <button data-dialog-cancel=""
                type="button"
                onClick={() => {
                  setShowReverseModal(false);
                  setSelectedEntry(null);
                }}
                className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                disabled={reverseMutation.isPending}
                form="ledger-1-form"
                className="px-4 py-2 text-sm bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive/90"
              >
                {t('reverse')}
              </button>
            </>
          }
        >
          <ValidatedForm id="ledger-1-form" onSubmit={handleReverse} className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t('amount')}:{' '}
              <span className="font-medium text-foreground">
                <Money value={selectedEntry.amount} currency={selectedEntry.currency} />
              </span>
            </p>
            <TextareaField
              label={t('reverseReason')}
              name="reason"
              required
              minLength={3}
              placeholder={tph('reverseReason')}
            />
          </ValidatedForm>
        </Dialog>
      )}

      {/* ─── View Entry Detail ─────────────────────────────────────── */}
      {viewingId && detail && (
        <Dialog title={`${t('type')}: ${typeLabel(detail.type)}`} onClose={() => setViewingEntry(null)}>
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <Detail label={t('date')} value={formatDate(entryDate(detail))} />
              <Detail label={t('createdBy')} value={actorName(detail)} />
              <Detail label={t('type')} value={typeLabel(detail.type)} />
              <Detail label={t('category')} value={<bdi>{categoryLabel(detail.category)}</bdi>} />
              <Detail
                label={t('direction')}
                value={
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${DIRECTION_COLORS[detail.direction] ?? 'bg-muted text-muted-foreground'}`}
                  >
                    {detail.direction === 'INFLOW' ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {t(detail.direction?.toLowerCase() ?? detail.direction)}
                  </span>
                }
              />
              <Detail label={t('amount')} value={<Money value={detail.amount} currency={detail.currency} />} />
              {detail.originalAmount != null && detail.originalCurrency && (
                <Detail
                  label={t('originalAmount')}
                  value={<Money value={detail.originalAmount} currency={detail.originalCurrency} />}
                />
              )}
              <Detail label={t('fxRate')} value={detail.fxRateToEgp?.toString() ?? '—'} />
              <Detail label={t('cycle')} value={detail.cycle?.code ?? '—'} />
              {detail.paidBy && <Detail label={t('paidBy')} value={detail.paidBy.partner?.displayName ?? '—'} />}
              <Detail
                label={t('relatedTo')}
                value={
                  detail.relatedType && detail.relatedId
                    ? `${codeLabel('referenceType', detail.relatedType)} (${detail.relatedId})`
                    : '—'
                }
              />
              <Detail label={t('reason')} value={detail.reason ?? '—'} />
            </div>
          </div>
        </Dialog>
      )}
      </PhoneSheet>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <span className="text-muted-foreground text-xs">{label}</span>
      <p className="font-medium text-foreground">{value}</p>
    </div>
  );
}
