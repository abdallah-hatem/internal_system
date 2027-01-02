'use client';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { NoMatch } from '@/components/ui/no-match';
import { LatinText } from '@/components/ui/latin-text';
import { FilterPicker } from '@/components/ui/select';
import { ProductLink } from '@/components/ui/entity-link';
import { Money } from '@/components/ui/money';

import { useLocale, useTranslations } from 'next-intl';
import { localName } from '@/lib/localized-name';
import { savedOrderTotal } from '@/lib/purchase-totals';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { viewPath } from '@/lib/page-views';
import { Pagination } from '@/components/ui/pagination';
import { Plus, ChevronRight, DollarSign } from '@/components/ui/icons';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { DataTable, type Column } from '@/components/ui/data-table';
import { PurchaseStatus } from '@/components/cycles/purchase-status';
import { useCan } from '@/lib/can';
import { useAllRecords } from '@/lib/list-all';
import { useServerList } from '@/lib/server-list';
import { CostPayments } from '@/components/purchases/cost-payments';
import { PaidByFriend } from '@/components/lenders/paid-by-friend';
import { PurchaseCreateDialog } from '@/components/purchases/PurchaseCreateDialog';
import { OrderRateDialog } from '@/components/purchases/OrderRateDialog';
import { PurchaseRefundDialog, type OrderRefund } from '@/components/purchases/PurchaseRefundDialog';
import { Dialog } from '@/components/ui/dialog';
import { FilterChoices, FilterGroup, ListToolbar, listSort } from '@/components/ui/list-toolbar';
// ─── Types ────────────────────────────────────────────────────────────
interface PurchaseOrder {
  id: string;
  reference: string;
  cycleId: string;
  cycle?: { code: string; status?: string };
  supplierId: string;
  supplier?: { name: string };
  currency: string;
  fxRateToEgp: number;
  orderedOn: string;
  status: string;
  items?: POItem[];
}

interface POItem {
  id: string;
  productId: string;
  product?: { name: string; sku: string };
  orderedQty: number;
  receivedQty: number | null;
  unitPrice: number;
  /** Percent off the line, not an amount (§15). */
  discount: number | string;
  /** What the server stored for the line: quantity × price less the discount. */
  lineTotal: number | string;
}

/** `GET /purchases/:id`: the order with its products named and its refunds. */
interface PurchaseOrderDetail extends PurchaseOrder {
  items: POItem[];
  supplierRefunds?: OrderRefund[];
}

const PO_STATUS_ORDER = [
  'DRAFT',
  'SUBMITTED',
  'CONFIRMED',
  'SHIPPED',
  'PARTIAL',
  'RECEIVED',
  'CANCELLED',
] as const;

function railClassFor(status: string): string {
  if (status === 'DRAFT' || status === 'PARTIAL') return 'border-s-short';
  if (status === 'RECEIVED') return 'border-s-success';
  if (status === 'CANCELLED') return 'border-s-destructive';
  return 'border-s-info';
}

// ─── Skeletons ────────────────────────────────────────────────────────
function PurchaseCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="flex flex-col overflow-hidden rounded-[10px] border border-border border-s-4 border-s-muted bg-card"
    >
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-6 w-28 rounded-md" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
        <SkeletonText className="w-2/3" />
        <SkeletonText size="xs" className="w-40" />
        <div className="space-y-1.5 pt-1">
          <SkeletonText size="xs" className="w-16" />
          <SkeletonText size="lg" className="w-28" />
        </div>
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-border/70 bg-background px-4 py-2.5">
        <SkeletonText size="xs" className="w-24" />
        <Skeleton className="size-4 rounded" />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function PurchasesPage() {
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const t = useTranslations('purchases');
  const ts = useTranslations('shipment');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  // An investor reads their cycles' orders; placing one and recording a
  // supplier refund are a partner's (R1c).
  const may = { create: useCan('purchase.create'), recordRefund: useCan('purchase.recordRefund'), changeRate: useCan('purchase.changeRate') };

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [openedPO, setOpenedPO] = useState<PurchaseOrder | null>(null);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [showRateModal, setShowRateModal] = useState(false);

  // ── Queries ───────────────────────────────────────────────────────
  // One page, searched (reference, supplier, cycle code), filtered, and paged by the API.
  const list = useServerList<PurchaseOrder>({
    queryKey: 'purchases',
    path: '/purchases',
    filters: { cycle: 'cycleId', status: 'status' },
    pageSize: 9,
  });
  const { rows: purchases, isLoading, reloading } = list;
  const cycleFilter = list.get('cycle');
  const statusFilter = list.get('status');

  // `?open=<id>` — a link from elsewhere (a product's stock movement names the
  // order it was received on, 2026-10-22) — opens that order once its row is on
  // the list, then leaves the address so a refresh does not open it again.
  // An order not on the page showing is fetched on its own.
  const searchParams = useSearchParams();
  const router = useRouter();
  const [linkedPoId, setLinkedPoId] = useState(() => searchParams.get('open'));
  const { data: linkedFetched } = useQuery({
    queryKey: ['purchase', linkedPoId],
    queryFn: () => api.get(`/purchases/${linkedPoId}`).then((r) => r.data.data ?? r.data),
    enabled: !!linkedPoId && !purchases.some((p) => p.id === linkedPoId),
  });
  const linkedPO = linkedPoId
    ? (purchases.find((p) => p.id === linkedPoId) ?? (linkedFetched as PurchaseOrder | undefined) ?? null)
    : null;
  const viewingPO = openedPO ?? linkedPO;
  const setViewingPO = (po: PurchaseOrder | null) => {
    if (linkedPoId) {
      setLinkedPoId(null);
      router.replace(`/${locale}${viewPath('purchases')}`, { scroll: false });
    }
    setOpenedPO(po);
  };
  const { items: cycles } = useAllRecords(['cycles'], '/cycles');
  const { items: suppliers } = useAllRecords(['suppliers'], '/suppliers');
  const { items: products } = useAllRecords(['products'], '/products');

  const { data: poDetail } = useQuery<PurchaseOrderDetail>({
    queryKey: ['purchase', viewingPO?.id],
    queryFn: () =>
      api.get(`/purchases/${viewingPO!.id}`).then((r) => r.data.data ?? r.data),
    enabled: !!viewingPO,
  });

  // ── Derived ───────────────────────────────────────────────────────
  const allCyclesList: Array<{ id: string; code: string; status?: string; originType?: string }> = Array.isArray(cycles) ? cycles : [];
  const shownItems = poDetail?.items ?? viewingPO?.items ?? [];
  const orderTotal = savedOrderTotal(shownItems);
  const refunds = poDetail?.supplierRefunds ?? [];
  // The server's own once read: the opened card is from before a rate was changed.
  const shownRate = poDetail?.fxRateToEgp ?? viewingPO?.fxRateToEgp ?? 1;
  const rateOpen =
    may.changeRate &&
    poDetail?.status === 'DRAFT' &&
    poDetail.currency !== 'EGP' &&
    ['PLANNING', 'FUNDING', 'PURCHASING'].includes(viewingPO?.cycle?.status ?? '');

  // Nothing at all says what goes here and offers the first one; nothing for
  // this search or filter says only that (UX #12).
  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={may.create ? { label: t('create'), onClick: () => setShowCreateModal(true) } : undefined}
      />
    ) : (
      <NoMatch onClear={list.clear} />
    );

  // An order's lines, in its window: product, ordered, received, unit price,
  // discount, line total. The amounts fit "123,456.00 EGP" and never cut; the
  // product takes what is left.
  const itemColumns: Column<POItem>[] = [
    {
      key: 'product', header: t('product'), width: 'auto', title: (item) => localName(item.product, locale),
      cell: (item) => (
        <>
          <p className="font-medium text-foreground line-clamp-2 break-words" title={localName(item.product, locale)}>
            <ProductLink id={item.productId} name={localName(item.product, locale)} />
          </p>
          <p className="text-xs text-muted-foreground truncate" title={item.product?.sku}>{item.product?.sku}</p>
        </>
      ),
    },
    { key: 'orderedQty', header: t('orderedQty'), width: '6.5rem', kind: 'value', className: 'text-muted-foreground', cell: (item) => item.orderedQty },
    { key: 'receivedQty', header: t('receivedQty'), width: '6.5rem', kind: 'value', className: 'text-muted-foreground', cell: (item) => item.receivedQty ?? '—' },
    {
      key: 'unitPrice', header: t('unitPrice'), width: '8rem', kind: 'value', className: 'text-muted-foreground',
      cell: (item) => <Money value={item.unitPrice} currency={viewingPO?.currency} />,
    },
    {
      key: 'discount', header: t('discount'), width: '8rem', kind: 'value', className: 'text-muted-foreground',
      cell: (item) => (Number(item.discount) > 0 ? <bdi dir="ltr">{Number(item.discount)}%</bdi> : '—'),
    },
    {
      key: 'lineTotal', header: t('lineTotal'), width: '8.5rem', kind: 'value', className: 'font-medium text-foreground',
      cell: (item) => <Money value={item.lineTotal} currency={viewingPO?.currency} />,
    },
  ];

  // ── Render ────────────────────────────────────────────────────────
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
            onClick={() => setShowCreateModal(true)}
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
                testId="purchases-status-filter"
                value={statusFilter}
                onChange={(s) => list.set('status', s)}
                options={[
                  { value: '', label: tc('any') },
                  ...PO_STATUS_ORDER.map((s) => ({ value: s as string, label: codeLabel('poStatus', s) })),
                ]}
              />
            </FilterGroup>
            <FilterGroup label={tc('filterBy.cycle')} testId="purchases-cycle-filter">
              <FilterPicker
                kind="cycle"
                value={cycleFilter}
                onChange={(id) => list.set('cycle', id || null)}
                placeholder={tph('allCycles')}
                searchPlaceholder={tph('searchCycles')}
                options={allCyclesList.map((c) => ({ value: c.id, label: c.code }))}
              />
            </FilterGroup>
          </>
        }
        sort={listSort(list, { newest: tc('sorts.newest'), oldest: tc('sorts.oldest') })}
      />

      {/* Loading */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {repeat(list.pageSize, (i) => (
              <PurchaseCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* 3-Column Motorsport Telemetry Purchase Order Cards */}
      <div>
        {!isLoading &&
          (purchases.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">{emptyList}</div>
          ) : (
            <div
              data-testid="purchases-card-grid"
              aria-busy={reloading}
              className="grid grid-cols-1 gap-4  md:grid-cols-2 xl:grid-cols-3"
            >
              {purchases.map((po) => {
                const total = savedOrderTotal(po.items);
                return (
                  <article
                    key={po.id}
                    data-testid="purchase-card"
                    onClick={() => setViewingPO(po)}
                    className={`group flex cursor-pointer flex-col overflow-hidden rounded-[10px] border border-border border-s-4 bg-card transition-colors hover:border-y-primary/45 hover:border-e-primary/45 ${railClassFor(
                      po.status,
                    )}`}
                  >
                    <div className="flex flex-1 flex-col gap-3 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-block rounded-md border border-border bg-background px-2 py-1 font-mono text-xs font-semibold text-foreground">
                          <bdi dir="ltr">{po.reference}</bdi>
                        </span>
                        <PurchaseStatus status={po.status} />
                      </div>

                      <div className="min-w-0">
                        <p className="text-[15px] font-extrabold text-card-foreground transition-colors group-hover:text-primary">
                          <LatinText>{po.supplier?.name ?? '—'}</LatinText>
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <bdi dir="ltr" className="font-mono font-semibold">
                            {po.cycle?.code ?? '—'}
                          </bdi>
                          <span aria-hidden="true">·</span>
                          <span>{formatDate(po.orderedOn)}</span>
                        </div>
                      </div>

                      <div className="flex items-end justify-between gap-3 pt-1">
                        <div>
                          <span className="block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal">
                            {tc('total')}
                          </span>
                          <span className="mt-0.5 block text-lg font-extrabold tabular-nums text-foreground">
                            {total != null ? (
                              <Money value={total} currency={po.currency} />
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </span>
                        </div>
                        <span dir="ltr" className="font-mono text-xs font-semibold text-muted-foreground">
                          {po.currency} @ {po.fxRateToEgp}
                        </span>
                      </div>
                    </div>

                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 bg-background px-4 py-2.5">
                      <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                        {po.items?.length ?? 0} {t('items')}
                      </span>
                      <span title={tc('view')} className="inline-flex">
                        <ChevronRight
                          aria-hidden="true"
                          className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary rtl:rotate-180"
                        />
                      </span>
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

      {/* ─── New order ─────────────────────────────────────────────── */}
      {showCreateModal && (
        <PurchaseCreateDialog
          cycles={allCyclesList}
          suppliers={suppliers}
          products={products}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {/* ─── View PO Detail ────────────────────────────────────────── */}
      {viewingPO && (
        <Dialog
          title={viewingPO.reference}
          titleEnd={<PurchaseStatus status={viewingPO.status} />}
          onClose={() => setViewingPO(null)}
          size="xl"
        >
          <div className="space-y-6">
            {/* Info */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-border bg-background p-4 text-sm sm:grid-cols-3">
              <Detail label={t('supplier')} value={viewingPO.supplier?.name ?? '—'} />
              <Detail label={t('cycle')} value={viewingPO.cycle?.code ?? '—'} />
              <Detail label={t('orderedDate')} value={formatDate(viewingPO.orderedOn)} />
              <Detail label={t('currency')} value={viewingPO.currency} />
              <Detail
                label={t('fxRate')}
                value={
                  rateOpen ? (
                    <>
                      <span data-testid="order-rate" dir="ltr">{String(shownRate)}</span>
                      <button
                        type="button"
                        data-testid="change-rate-action"
                        onClick={() => setShowRateModal(true)}
                        className="ms-2 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted sm:min-h-8"
                      >
                        {t('changeRate')}
                      </button>
                      <span className="mt-1 block text-xs font-normal text-muted-foreground">{t('rateDraft')}</span>
                    </>
                  ) : (
                    String(shownRate)
                  )
                }
              />
              <Detail
                label={tc('total')}
                value={orderTotal === null ? '—' : <Money value={orderTotal} currency={viewingPO.currency} />}
              />
            </dl>

            {/* What we paid the supplier, by the day we paid (§9, 2026-12-28). */}
            <CostPayments cycleId={viewingPO.cycleId} id={viewingPO.id} />

            {/* A friend who paid the supplier for us (§18). */}
            <PaidByFriend
              purchaseOrder={{
                id: viewingPO.id,
                reference: viewingPO.reference,
                currency: viewingPO.currency,
                fxRateToEgp: shownRate,
              }}
              closed={['SETTLEMENT', 'CLOSED', 'CANCELLED'].includes(viewingPO.cycle?.status ?? '')}
            />

            {/* Items table */}
            <section>
              <h3 className="mb-3 text-sm font-semibold text-foreground">{t('items')}</h3>
              {shownItems.length === 0 ? (
                <EmptyState size="compact" title={t('noItemsTitle')} description={t('noItemsHint')} />
              ) : (
                <DataTable
                  frame="none"
                  density="compact"
                  autoMin="10rem"
                  columns={itemColumns}
                  rows={shownItems}
                  rowKey={(item) => item.id}
                />
              )}
            </section>

            {/* Refunds */}
            <section>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-foreground">{t('refunds')}</h3>
                {may.recordRefund && (
                  <button
                    type="button"
                    data-testid="record-refund-action"
                    onClick={() => setShowRefundModal(true)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted sm:min-h-8"
                  >
                    <DollarSign className="size-3.5" />
                    {t('recordRefund')}
                  </button>
                )}
              </div>
              {refunds.length === 0 ? (
                <EmptyState size="compact" title={t('noRefundsTitle')} description={t('noRefundsHint')} />
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                  {refunds.map((refund) => (
                    <li key={refund.id} data-testid="order-refund" className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm">
                      <div className="min-w-0">
                        <p className={refund.reversedAt ? 'font-semibold text-muted-foreground line-through' : 'font-semibold text-foreground'}>
                          <Money value={refund.amount} currency={refund.currency} />
                        </p>
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{refund.reason || '—'}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
                        {formatDate(refund.recordedOn)}
                        {refund.reversedAt && (
                          <span className="rounded-full bg-muted px-2 py-0.5 font-semibold">{ts('refundUndoneBadge')}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </Dialog>
      )}

      {showRateModal && viewingPO && (
        <OrderRateDialog
          order={{ ...viewingPO, fxRateToEgp: shownRate }}
          total={orderTotal}
          onClose={() => setShowRateModal(false)}
        />
      )}

      {/* ─── Refund Modal ──────────────────────────────────────────── */}
      {showRefundModal && viewingPO && (
        <PurchaseRefundDialog
          order={{ ...viewingPO, fxRateToEgp: shownRate }}
          items={poDetail?.items}
          refunds={poDetail ? refunds : undefined}
          onClose={() => setShowRefundModal(false)}
        />
      )}
      </PhoneSheet>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────
function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground [overflow-wrap:anywhere]">
        {typeof value === 'string' ? <LatinText>{value}</LatinText> : value}
      </dd>
    </div>
  );
}
