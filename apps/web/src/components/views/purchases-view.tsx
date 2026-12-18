'use client';
import { NoMatch } from '@/components/ui/no-match';
import { LatinText } from '@/components/ui/latin-text';
import { Select } from '@/components/ui/select';
import { ProductLink } from '@/components/ui/entity-link';
import { Money } from '@/components/ui/money';

import { useLocale, useTranslations } from 'next-intl';
import { localName, otherName } from '@/lib/localized-name';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { viewPath } from '@/lib/page-views';
import { Pagination } from '@/components/ui/pagination';
import {
  Plus, MinusCircle, ChevronRight, DollarSign,
} from '@/components/ui/icons';
import { useDateFormat } from '@/lib/dates';
import { useToast } from '@/components/ui/toast';
import { TextareaField } from '@/components/ui/textarea-field';
import { CurrencyRateFields } from '@/components/ui/currency-rate-fields';
import { selectOnFocus } from '@/lib/select-on-focus';
import { MoneyInput } from '@/components/ui/money-input';

import { useApiError } from '@/lib/api-error';
import { FieldWithQuickCreate } from '@/components/ui/quick-create';
import { InputField, RowAction } from '@/components/ui/fields';
import { useCodeLabel } from '@/lib/labels';
import { ValidatedForm } from '@/components/ui/validated-form';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { CellBadge, DataTable, type Column } from '@/components/ui/data-table';
import { useCan } from '@/lib/can';
import { useAllRecords } from '@/lib/list-all';
import { offeredOnly } from '@/lib/product-status';
import { useServerList } from '@/lib/server-list';
import { PaidByFriend } from '@/components/lenders/paid-by-friend';
import { Dialog } from '@/components/ui/dialog';
import { ListToolbar } from '@/components/ui/list-toolbar';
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
  receivedQty: number;
  unitPrice: number;
  discount: number;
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

const STATUS_COLORS: Record<string, string> = {
  DRAFT: 'bg-short-soft text-short',
  SUBMITTED: 'bg-info/15 text-info',
  CONFIRMED: 'bg-info/15 text-info',
  SHIPPED: 'bg-info/15 text-info',
  PARTIAL: 'bg-short-soft text-short',
  RECEIVED: 'bg-success/15 text-success',
  CANCELLED: 'bg-destructive/15 text-destructive',
};

function railClassFor(status: string): string {
  if (status === 'DRAFT' || status === 'PARTIAL') return 'border-s-short';
  if (status === 'RECEIVED') return 'border-s-success';
  if (status === 'CANCELLED') return 'border-s-destructive';
  return 'border-s-info';
}

function poTotal(po: PurchaseOrder): number | null {
  if (!Array.isArray(po.items) || po.items.length === 0) return null;
  return po.items.reduce(
    (sum, item) => sum + Number(item.orderedQty) * Number(item.unitPrice) - Number(item.discount ?? 0),
    0,
  );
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
  const apiError = useApiError();
  const t = useTranslations('purchases');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const { toast } = useToast();
  // An investor reads their cycles' orders; placing one and recording a
  // supplier refund are a partner's (R1c).
  const may = { create: useCan('purchase.create'), recordRefund: useCan('purchase.recordRefund') };

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newSupplierId, setNewSupplierId] = useState('');
  const [openedPO, setOpenedPO] = useState<PurchaseOrder | null>(null);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [lineItems, setLineItems] = useState<Array<{ productId: string; orderedQty: number; unitPrice: number; discount: number }>>([]);
  const listTopRef = useRef<HTMLDivElement>(null);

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

  const { data: poDetail } = useQuery({
    queryKey: ['purchase', viewingPO?.id],
    queryFn: () =>
      api.get(`/purchases/${viewingPO!.id}`).then((r) => r.data.data ?? r.data),
    enabled: !!viewingPO,
  });

  // ── Mutations ─────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (data: any) => {
      const { cycleId, ...body } = data;
      return api.post(`/cycles/${cycleId}/purchases`, body);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      setShowCreateModal(false);
      setLineItems([]);
      toast(t('createSuccess'), 'success');
    },
    onError: (error: any) => {
      toast(apiError(error, t('createFailed')), 'error');
    },
  });

  const refundMutation = useMutation({
    mutationFn: (data: any) => api.post(`/purchases/${viewingPO!.id}/refunds`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase'] });
      setShowRefundModal(false);
      toast(t('refundRecorded'), 'success');
    },
    onError: (error: any) => {
      toast(apiError(error, t('refundFailed')), 'error');
    },
  });

  // ── Derived ───────────────────────────────────────────────────────
  const allCyclesList: Array<{ id: string; code: string }> = Array.isArray(cycles) ? cycles : [];
  const cycleList: any[] = allCyclesList.filter((c: any) =>
    ['PLANNING', 'FUNDING', 'PURCHASING'].includes(c.status),
  );
  const supplierList: any[] = Array.isArray(suppliers) ? suppliers : [];
  // A switched-off product takes no new purchase-order line (§3, 2026-10-14).
  const productList: any[] = Array.isArray(products) ? offeredOnly(products) : [];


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

  // ── Handlers ──────────────────────────────────────────────────────
  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    createMutation.mutate({
      cycleId: fd.get('cycleId'),
      supplierId: fd.get('supplierId'),
      currency: fd.get('currency'),
      fxRateToEgp: Number(fd.get('fxRate') || 1),
      orderedOn: fd.get('orderedDate'),
      items: lineItems,
    });
  };

  const addLineItem = () => {
    setLineItems((prev) => [...prev, { productId: '', orderedQty: 0, unitPrice: 0, discount: 0 }]);
  };

  const updateLineItem = (idx: number, field: string, value: any) => {
    setLineItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const removeLineItem = (idx: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== idx));
  };

  // An order's lines, in its window: product, ordered, received, unit price,
  // discount, line total. The amounts fit "123,456.00 EGP" and never cut; the
  // product takes what is left.
  const itemColumns: Column<POItem>[] = [
    {
      key: 'product', header: t('product'), width: 'auto', title: (item) => localName(item.product, locale),
      cell: (item) => (
        <>
          <p className="font-medium text-gray-900 line-clamp-2 break-words" title={localName(item.product, locale)}>
            <ProductLink id={item.productId} name={localName(item.product, locale)} />
          </p>
          <p className="text-xs text-gray-500 truncate" title={item.product?.sku}>{item.product?.sku}</p>
        </>
      ),
    },
    { key: 'orderedQty', header: t('orderedQty'), width: '6rem', kind: 'value', className: 'text-gray-600', cell: (item) => item.orderedQty },
    { key: 'receivedQty', header: t('receivedQty'), width: '6rem', kind: 'value', className: 'text-gray-600', cell: (item) => item.receivedQty },
    {
      key: 'unitPrice', header: t('unitPrice'), width: '8rem', kind: 'value', className: 'text-gray-600',
      cell: (item) => <Money value={item.unitPrice} currency={viewingPO?.currency} />,
    },
    {
      key: 'discount', header: t('discount'), width: '8rem', kind: 'value', className: 'text-gray-600',
      cell: (item) => (item.discount > 0 ? <Money value={-item.discount} currency={viewingPO?.currency} /> : '—'),
    },
    {
      key: 'lineTotal', header: t('lineTotal'), width: '8.5rem', kind: 'value', className: 'font-medium text-gray-900',
      cell: (item) => <Money value={item.orderedQty * item.unitPrice - item.discount} currency={viewingPO?.currency} />,
    },
  ];

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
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
            className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('create')}
          </button>
        )}
      </div>

      {/* Search + Cycle & Status filters */}
      <ListToolbar
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        searchClassName="sm:min-w-44 sm:grow sm:basis-44"
        onClear={list.filtered ? list.clear : undefined}
      >
        <Select
          id="po-cycle-filter"
          className="w-full sm:w-48"
          value={cycleFilter}
          onChange={(id) => list.set('cycle', id || null)}
          clearable
          placeholder={tph('allCycles')}
          searchPlaceholder={tph('searchCycles')}
          options={allCyclesList.map((c) => ({ value: c.id, label: c.code }))}
        />
        <Select
          id="po-status-filter"
          className="w-full sm:w-44"
          value={statusFilter}
          onChange={(s) => list.set('status', s || null)}
          clearable
          placeholder={tph('allStatuses')}
          options={PO_STATUS_ORDER.map((s) => ({ value: s, label: codeLabel('poStatus', s) }))}
        />
      </ListToolbar>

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
      <div ref={listTopRef} className="scroll-mt-24">
        {!isLoading &&
          (purchases.length === 0 ? (
            <div className="rounded-[10px] border border-border bg-card">{emptyList}</div>
          ) : (
            <div
              data-testid="purchases-card-grid"
              className={`grid grid-cols-1 gap-4 transition-opacity md:grid-cols-2 xl:grid-cols-3 ${
                reloading ? 'opacity-60' : ''
              }`}
            >
              {purchases.map((po) => {
                const total = poTotal(po);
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
                        <CellBadge className={STATUS_COLORS[po.status] ?? 'bg-muted text-muted-foreground'}>
                          {codeLabel('poStatus', po.status)}
                        </CellBadge>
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
                            {t('lineTotal')}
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
          onPageChange={(nextPage) => {
            list.setPage(nextPage);
            listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}

      {/* ─── Create Modal ──────────────────────────────────────────── */}
      {showCreateModal && (
        <Dialog
          title={t('create')}
          onClose={() => { setShowCreateModal(false); setLineItems([]); }}
          size="lg"
          footer={
            <>
              <button type="button" onClick={() => { setShowCreateModal(false); setLineItems([]); }} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">{tc('cancel')}</button>
              <button type="submit" form="purchase-create-form" disabled={createMutation.isPending} className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed">
                {createMutation.isPending ? tc('loading') : tc('create')}
              </button>
            </>
          }
        >
          <ValidatedForm id="purchase-create-form" onSubmit={handleCreate} className="space-y-4">
            <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('cycle')}</label>
                <Select
                  name="cycleId"
                  required
                  placeholder={tph('chooseCycle')}
                  searchPlaceholder={tph('searchCycles')}
                  emptyHint={tph('noCyclesToBuyFor')}
                  options={cycleList.map((c: any) => ({
                    value: c.id,
                    label: c.code,
                    hint: [c.originType && codeLabel('originType', c.originType), c.status && codeLabel('cycleStatus', c.status)].filter(Boolean).join(' · '),
                  }))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('supplier')}</label>
                <FieldWithQuickCreate
                  entity="supplier"
                  onCreated={(sup) => setNewSupplierId(sup.id)}
                >
                <Select
                  name="supplierId"
                  required
                  value={newSupplierId}
                  onChange={setNewSupplierId}
                  placeholder={tph('chooseSupplier')}
                  searchPlaceholder={tph('searchSuppliers')}
                  options={supplierList.map((sup: any) => ({
                    value: sup.id,
                    label: sup.name,
                    hint: sup.contactPerson ?? undefined,
                  }))}
                />
                </FieldWithQuickCreate>
              </div>
            </div>

            <CurrencyRateFields
              rateName="fxRate"
              currencies={['CNY', 'AED', 'USD', 'EGP']}
              defaultCurrency="CNY"
              currencyLabel={t('currency')}
              rateLabel={t('fxRate')}
            />

            <InputField label={t('orderedDate')} name="orderedDate" type="date" required />

            {/* Line Items */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold text-gray-900">{t('items')}</h3>
                <button type="button" onClick={addLineItem} className="inline-flex items-center gap-1 text-xs text-primary-600 hover:text-primary-700 font-medium">
                  <Plus className="h-3.5 w-3.5" /> {t('addItem')}
                </button>
              </div>

              {lineItems.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-4 border border-dashed border-gray-200 rounded-lg">
                  {t('noItemsYet')}
                </p>
              ) : (
                <div className="space-y-3">
                  {lineItems.map((item, idx) => (
                    <div key={idx} className="field-row flex flex-wrap gap-2 bg-gray-50 rounded-lg p-3 sm:flex-nowrap">
                      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                        <label className="block text-xs text-gray-500 mb-1">{t('product')}</label>
                        <FieldWithQuickCreate
                          entity="product"
                          onCreated={(prod) => updateLineItem(idx, 'productId', prod.id)}
                        >
                          <Select
                            value={item.productId}
                            onChange={(v) => updateLineItem(idx, 'productId', v)}
                            placeholder={tph('chooseProduct')}
                            searchPlaceholder={tph('searchProducts')}
                            options={productList.map((p: any) => ({
                              value: p.id,
                              label: localName(p, locale),
                              hint: p.sku,
                              keywords: otherName(p, locale),
                            }))}
                          />
                        </FieldWithQuickCreate>
                      </div>
                      <div className="min-w-0 flex-1 sm:w-20 sm:flex-none">
                        <label className="block text-xs text-gray-500 mb-1">{t('orderedQty')}</label>
                        <input
                          type="number"
                          placeholder={tph('quantity')}
                          value={item.orderedQty || ''}
                          onChange={(e) => updateLineItem(idx, 'orderedQty', Number(e.target.value))}
                          {...selectOnFocus}
                          className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                      <div className="min-w-0 flex-1 sm:w-24 sm:flex-none">
                        <label className="block text-xs text-gray-500 mb-1">{t('unitPrice')}</label>
                        <MoneyInput
                          placeholder={tph('money')}
                          value={item.unitPrice || ''}
                          onChange={(raw) => updateLineItem(idx, 'unitPrice', Number(raw))}
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-start text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                      <div className="min-w-0 flex-1 sm:w-20 sm:flex-none">
                        <label className="block text-xs text-gray-500 mb-1">{t('discount')}</label>
                        <MoneyInput
                          placeholder={tph('discount')}
                          value={item.discount || ''}
                          onChange={(raw) => updateLineItem(idx, 'discount', Number(raw))}
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-start text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                      <RowAction labelClassName="block text-xs text-gray-500 mb-1">
                        <button type="button" onClick={() => removeLineItem(idx)} className="p-1.5 text-red-400 hover:text-red-600">
                          <MinusCircle className="h-4 w-4" />
                        </button>
                      </RowAction>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </ValidatedForm>
        </Dialog>
      )}

      {/* ─── View PO Detail ────────────────────────────────────────── */}
      {viewingPO && (
        <Dialog title={viewingPO.reference} onClose={() => setViewingPO(null)} size="xl">
          <div className="space-y-6">
            {/* Info */}
            <div className="grid grid-cols-2 gap-4 text-sm">
              <Detail label={t('supplier')} value={viewingPO.supplier?.name ?? '—'} />
              <Detail label={t('cycle')} value={viewingPO.cycle?.code ?? '—'} />
              <Detail label={t('currency')} value={viewingPO.currency} />
               <Detail label={t('fxRate')} value={String(viewingPO.fxRateToEgp)} />
              <Detail label={t('orderedDate')} value={formatDate(viewingPO.orderedOn)} />
              <Detail label={tc('status')} value={codeLabel('poStatus', viewingPO.status)} />
            </div>

            {/* A friend who paid the supplier for us (§18). */}
            <PaidByFriend
              purchaseOrder={{
                id: viewingPO.id,
                reference: viewingPO.reference,
                currency: viewingPO.currency,
                fxRateToEgp: viewingPO.fxRateToEgp,
              }}
              closed={['SETTLEMENT', 'CLOSED', 'CANCELLED'].includes(viewingPO.cycle?.status ?? '')}
            />

            {/* Items table */}
            <div>
              <h3 className="text-sm font-semibold text-gray-900 mb-3">{t('items')}</h3>
              {(poDetail?.items ?? viewingPO.items ?? []).length === 0 ? (
                <EmptyState size="compact" title={t('noItemsTitle')} description={t('noItemsHint')} />
              ) : (
                <DataTable
                  frame="none"
                  density="compact"
                  autoMin="10rem"
                  columns={itemColumns}
                  rows={poDetail?.items ?? viewingPO.items ?? []}
                  rowKey={(item) => item.id}
                />
              )}
            </div>

            {/* Refunds */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-gray-900">{t('refunds')}</h3>
                {may.recordRefund && (
                <button
                  type="button"
                  data-testid="record-refund-action"
                  onClick={() => setShowRefundModal(true)}
                  className="inline-flex items-center gap-1 text-xs bg-amber-50 text-amber-700 px-3 py-1.5 rounded-lg hover:bg-amber-100 cursor-pointer"
                >
                  <DollarSign className="h-3.5 w-3.5" />
                  {t('recordRefund')}
                </button>
                )}
              </div>
              {(poDetail?.refunds ?? []).length === 0 ? (
                <EmptyState size="compact" title={t('noRefundsTitle')} description={t('noRefundsHint')} />
              ) : (
                <div className="space-y-2">
                  {(poDetail?.refunds ?? []).map((refund: any) => (
                    <div key={refund.id} className="flex items-center justify-between bg-red-50 rounded-lg px-4 py-3 text-sm">
                      <div>
                        <p className="font-medium text-gray-900"><Money value={refund.amount} /></p>
                        <p className="text-xs text-gray-500">{refund.reason ?? '—'}</p>
                      </div>
                       <span className="text-xs text-gray-500">{refund.recordedOn ?? '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}

      {/* ─── Refund Modal ──────────────────────────────────────────── */}
      {showRefundModal && viewingPO && (
        <Dialog
          title={t('recordRefund')}
          onClose={() => setShowRefundModal(false)}
          footer={
            <>
              <button type="button" onClick={() => setShowRefundModal(false)} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">{tc('cancel')}</button>
              <button type="submit"
                form="purchases-3-form" className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700">{tc('save')}</button>
            </>
          }
        >
          <ValidatedForm id="purchases-3-form"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              refundMutation.mutate({
                amount: Number(fd.get('amount')),
                currency: viewingPO.currency,
                fxRateToEgp: viewingPO.fxRateToEgp,
                reason: fd.get('reason'),
                recordedOn: fd.get('recordedOn'),
              });
            }}
            className="space-y-4"
          >
            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                {t('amount')}<span className="ms-1 text-red-500">*</span>
              </label>
              <MoneyInput name="amount" required placeholder={tph('money')} className="w-full rounded-lg border border-gray-200 px-3 py-2 text-start text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <TextareaField label={t('reason')} name="reason" placeholder={tph('purchaseRefundReason')} />
            <InputField label={tc('date')} name="recordedOn" type="date" required />
          </ValidatedForm>
        </Dialog>
      )}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────
/** `wide`: the order's window, whose six-column item table needs the room — its amounts never truncate. */


function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-gray-500 text-xs">{label}</span>
      <p className="font-medium text-gray-900"><LatinText>{value}</LatinText></p>
    </div>
  );
}
