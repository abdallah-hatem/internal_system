'use client';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { Checkbox } from '@/components/ui/checkbox';
import { NoMatch } from '@/components/ui/no-match';
import { LatinText } from '@/components/ui/latin-text';
import { fetchAll, useAllRecords } from '@/lib/list-all';
import { useServerList } from '@/lib/server-list';
import { SalesBuyerFilter } from '@/components/sales/sales-buyer-filter';
import { CustomerLink, ProductLink } from '../../../components/ui/entity-link';
import { Money } from '../../../components/ui/money';

import { useTranslations, useLocale } from 'next-intl';
import { localName } from '@/lib/localized-name';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { useDateFormat } from '../../../lib/dates';
import { Suspense, useState, useMemo, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Pagination } from '../../../components/ui/pagination';
import { useToast } from '../../../components/ui/toast';
import { TextareaField } from '../../../components/ui/textarea-field';
import { EmptyState } from '../../../components/ui/empty-state';
import { useCodeLabel } from '../../../lib/labels';
import {
  SaleOrderForm,
  type SavedOrder,
  type SaleFormCustomer,
  type SaleFormProduct,
  type SaleFormStockRow,
} from '../../../components/sales/SaleOrderForm';
import {
  Plus, Loader2, Clock, X,
  Ban, ShoppingCart, Wallet, FileText, PackageX,
} from '@/components/ui/icons';
import Link from 'next/link';
import {
  RecordPaymentDialog,
  canTakePayment,
} from '../../../components/payments/RecordPaymentDialog';

import { useApiError } from '../../../lib/api-error';
import { useOpenFromQuery } from '../../../lib/open-from-query';
import { ValidatedForm } from '@/components/ui/validated-form';
import { DateRangeFilter, type DayRange } from '@/components/ui/date-range-filter';
import { downloadCsv, datedFilename } from '@/lib/export-csv';
import { businessToday } from '@/lib/dates';
import { Download } from '@/components/ui/icons';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { Dialog } from '@/components/ui/dialog';
import { ContractPlanDialog } from '@/components/sales/contract-plan';
import { AdjustPriceDialog } from '@/components/sales/adjust-price';
import { OrderDetailsDialog, type SaleOrder } from '@/components/sales/order-details-dialog';
import { OrderStatusBadge } from '@/components/sales/order-status-badge';
import { ReturnSamplesDialog } from '@/components/sales/return-samples-dialog';
import { ReturnRefundMethod } from '@/components/sales/return-refund-method';
import { OrderTotal } from '@/components/sales/value-now';
import { isSamplesStatus } from '@/lib/samples';
import { isolateCodes } from '@/components/layout/isolate-codes';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Select } from '@/components/ui/select';
import { SalesSummary } from '@/components/summary/tab-summaries';
const SALES_PAGE_SIZE = 9;

const STATUS_TOP_RULE: Record<string, string> = {
  DRAFT: 'border-t-border',
  CONFIRMED: 'border-t-chip-info',
  PARTIALLY_PAID: 'border-t-chip-warning',
  PAID: 'border-t-chip-success',
  CANCELLED: 'border-t-chip-destructive',
  RETURNED: 'border-t-chip-stock',
  SAMPLES: 'border-t-chip-stock',
  SAMPLES_RETURNED: 'border-t-border',
  SAMPLES_WRITTEN_OFF: 'border-t-chip-destructive',
  SAMPLES_BOUGHT: 'border-t-border',
};

const FILTER_TABS = ['all', 'owing', 'draft', 'confirmed', 'partiallyPaid', 'paid', 'cancelled', 'samplesFilter'] as const;

// ─── Skeletons ────────────────────────────────────────────────────────
function SaleCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="flex flex-col overflow-hidden rounded-xl border border-t-[3px] border-border border-t-border bg-card"
    >
      <div className="flex items-start justify-between gap-2.5 p-4 pb-3">
        <div className="min-w-0 flex-1">
          <SkeletonText className="w-36" />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Skeleton className="h-[21px] w-10 rounded" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      </div>
      <div className="grid grid-cols-2 divide-x divide-border border-y border-border bg-background/55">
        <div className="space-y-0.5 px-4 py-2.5">
          <SkeletonText size="xs" className="w-12" />
          <SkeletonText className="w-24" />
        </div>
        <div className="space-y-0.5 px-4 py-2.5">
          <SkeletonText size="xs" className="w-16" />
          <SkeletonText className="w-20" />
        </div>
      </div>
      <div className="space-y-1.5 px-4 py-2.5">
        <div className="flex items-center justify-between">
          <SkeletonText size="xs" className="w-24" />
          <SkeletonText size="xs" className="w-8" />
        </div>
        <Skeleton className="h-1.5 w-full rounded-full" />
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-border bg-muted/30 px-4 py-2.5">
        <SkeletonText size="xs" className="w-20" />
        <Skeleton className="h-8 w-24 rounded-lg" />
      </div>
    </div>
  );
}

/**
 * What Sales opens on with no `?status=` (owner 2026-12-19: "default should
 * be partially paid status"). `?status=ALL` is every order, kept in the
 * address so it holds on the second visit.
 */
export const SALES_DEFAULT_STATUS = 'PARTIALLY_PAID';

const STATUS_FILTER: Record<string, string> = {
  all: 'ALL',
  owing: 'CONFIRMED,PARTIALLY_PAID',
  draft: 'DRAFT',
  confirmed: 'CONFIRMED',
  partiallyPaid: 'PARTIALLY_PAID',
  paid: 'PAID',
  cancelled: 'CANCELLED',
  samplesFilter: 'SAMPLES',
};

// ─── Main Page ────────────────────────────────────────────────────────
function SalesPageContent() {
  const apiError = useApiError();
  const t = useTranslations('sales');
  const tc = useTranslations('common');
  const tp = useTranslations('payments');
  const tph = useTranslations('placeholders');
  const queryClient = useQueryClient();
  const { addToast } = useToast();

  // The new-order form, open or not, and the customer it opened on. The form
  // owns its own lines; unmounting it on close is what resets them.
  const [createFor, setCreateFor] = useState<{ customerId?: string } | null>(null);
  const [openedOrder, setOpenedOrder] = useState<SaleOrder | null>(null);
  const codeLabel = useCodeLabel();
  // Dates in the reader's language (UX #10).
  const { formatDate } = useDateFormat();
  // Cancelling is not undoable and the button sits beside Confirm, so it asks
  // first rather than acting on the click.
  const [cancellingOrder, setCancellingOrder] = useState<SaleOrder | null>(null);
  // "Record payment" on a confirmed order that still owes (U2): the money goes
  // on that order, through the one payment form.
  const [payingOrder, setPayingOrder] = useState<SaleOrder | null>(null);
  // The Contract button's plan popup (§7, 2026-10-16).
  const [contractFor, setContractFor] = useState<SaleOrder | null>(null);
  // Lowering a price after the order is confirmed (§4, 2026-10-22).
  const [adjustingOrder, setAdjustingOrder] = useState<SaleOrder | null>(null);
  // Samples at a shop (§4): what the shop decided.
  // "They're buying" opens the New Order popup on the samples (§4 round 2).
  const [completingSamples, setCompletingSamples] = useState<SaleOrder | null>(null);
  const [returningSamples, setReturningSamples] = useState<SaleOrder | null>(null);
  const [writingOffSamples, setWritingOffSamples] = useState<SaleOrder | null>(null);
  const tsm = useTranslations('sales.samples');

  const searchParams = useSearchParams();
  const router = useRouter();
  const locale = useLocale();

  // ── Queries ───────────────────────────────────────────────────────
  // One page of orders, searched, filtered, counted and paged by the API
  // (owner 2026-10-25). The URL holds the page, the search and the filters —
  // `?customer=<id>` (or `walk-in`), `?branch=<id>` (or `none`), `?status=`,
  // `?from=`/`?to=` — and a new one keeps the rows on screen, dimmed, until it
  // arrives (I2).
  const list = useServerList<SaleOrder>({
    queryKey: 'sales',
    path: '/sales/orders',
    pageSize: SALES_PAGE_SIZE,
    filters: {
      status: { param: 'status', toApi: (v) => (v === 'ALL' ? '' : v) },
      customer: 'customerId',
      branch: 'branchId',
      from: 'from',
      to: 'to',
    },
    defaults: { status: SALES_DEFAULT_STATUS },
  });
  const { rows: orders, isLoading, error: listError, reloading } = list;
  // Days the order was placed, both included, filtered by the API (I1).
  const dates: DayRange = { from: list.get('from'), to: list.get('to') };
  const setDates = (range: DayRange) => list.setMany({ from: range.from || null, to: range.to || null });
  const dated = Boolean(dates.from || dates.to);
  const statusFilter =
    Object.keys(STATUS_FILTER).find((k) => STATUS_FILTER[k] === list.get('status')) ?? 'all';
  const setStatusFilter = (key: string) => list.set('status', STATUS_FILTER[key]);
  const customerFilter = list.get('customer');
  /** Any filter beyond the search: the empty state offers to clear them too. */
  const narrowed =
    statusFilter !== 'all' || dated || Boolean(customerFilter) || Boolean(list.get('branch')) || Boolean(list.search.trim());
  const hasActiveFilter =
    statusFilter !== 'partiallyPaid' || dated || Boolean(customerFilter) || Boolean(list.get('branch')) || Boolean(list.search.trim());

  // `?order=<id>` — a notification's link (the samples reminder, §4) — opens
  // that order as soon as its row is on the list. Read once, and forgotten the
  // moment any order is opened or closed, so it never reopens behind the user.
  const [linkedOrderId, setLinkedOrderId] = useState(() => searchParams.get('order'));
  // The linked order need not be on the page showing: fetched on its own.
  const { data: linkedFetched } = useQuery({
    queryKey: ['sale', linkedOrderId],
    queryFn: () => api.get(`/sales/orders/${linkedOrderId}`).then((r) => r.data.data ?? r.data),
    enabled: !!linkedOrderId && !orders.some((o) => o.id === linkedOrderId),
  });
  const linkedOrder = linkedOrderId
    ? (orders.find((o) => o.id === linkedOrderId) ?? (linkedFetched as SaleOrder | undefined) ?? null)
    : null;
  const viewingOrder = openedOrder ?? linkedOrder;
  const setViewingOrder = (order: SaleOrder | null) => {
    if (linkedOrderId) {
      setLinkedOrderId(null);
      // Forget the link, keep the list's own page and filters.
      const rest = new URLSearchParams(searchParams.toString());
      rest.delete('order');
      const qs = rest.toString();
      router.replace(`/${locale}/sales${qs ? `?${qs}` : ''}`, { scroll: false });
    }
    setOpenedOrder(order);
  };
  // A summary card opens its order here: from the list when the order is on
  // it, otherwise fetched into the detail's own cache entry first, so the
  // dialog opens with the whole order rather than a half-drawn one.
  const openOrderById = async (id: string) => {
    const listed = (orders as SaleOrder[]).find((o) => o.id === id);
    if (listed) return setViewingOrder(listed);
    const order = await queryClient.fetchQuery({
      queryKey: ['sale', id],
      queryFn: () => api.get(`/sales/orders/${id}`).then((r) => r.data.data ?? r.data),
    });
    setViewingOrder(order as SaleOrder);
  };
  const clearFilters = list.clear;
  const { items: customers } = useAllRecords(['customers'], '/customers');
  const { items: products } = useAllRecords(['products'], '/products');

  // What is actually on the shelf, so the form can say so before a quantity is
  // typed rather than refusing after one has been priced and built.
  const { data: stockLevels = [] } = useQuery({
    queryKey: ['inventory'],
    queryFn: () => api.get('/inventory').then((r) => r.data.data ?? r.data),
  });

  const { data: orderDetail } = useQuery({
    queryKey: ['sale', viewingOrder?.id],
    queryFn: () =>
      api.get(`/sales/orders/${viewingOrder!.id}`).then((r) => r.data.data ?? r.data),
    enabled: !!viewingOrder,
  });

  // ── Mutations ─────────────────────────────────────────────────────
  const onOrderSaved = ({ confirmed, walkIn, samples, paid }: SavedOrder) => {
    void queryClient.invalidateQueries({ queryKey: ['sales'] });
    if (samples) {
      // The units left the shelf; nothing is owed.
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setCreateFor(null);
      addToast(tsm('leave'), 'success');
      return;
    }
    if (confirmed) {
      // Confirming took stock off the shelf and added to what the shop owes.
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    }
    if (walkIn || paid) {
      // A walk-in sale, or Confirm & paid, also recorded the money that came in with it.
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics'] });
    }
    setCreateFor(null);
    addToast(
      walkIn
        ? t('walkInSold')
        : paid
        ? t('orderCreatedPaid')
        : confirmed
        ? t('orderCreatedConfirmed')
        : t('draftSaved'),
      'success',
    );
  };

  const confirmMutation = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post(`/sales/orders/${id}/confirm`, { version }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['sale'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setViewingOrder(null);
      addToast(t('orderConfirmed'), 'success');
    },
    onError: (error: any) => {
      addToast(apiError(error, tc('error')), 'error');
    },
  });

  // Confirm & paid (§4, owner 2026-10-27): confirm the draft and record a
  // payment of its full total on it, in one server call — all or nothing. The
  // method is cash, Record payment's own default; any other method is Confirm,
  // then Record payment.
  const confirmPaidMutation = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post(`/sales/orders/${id}/confirm-and-pay`, { version }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['sale'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics'] });
      setViewingOrder(null);
      addToast(t('orderConfirmedPaid'), 'success');
    },
    onError: (error: unknown) => {
      addToast(apiError(error, tc('error')), 'error');
    },
  });

  // Returns are recorded against a confirmed sale, per line.
  const [returningOrder, setReturningOrder] = useState<any | null>(null);
  const [returnQty, setReturnQty] = useState<Record<string, string>>({});
  const [returnRestock, setReturnRestock] = useState<Record<string, boolean>>({});

  const returnMutation = useMutation({
    mutationFn: (data: any) => api.post('/returns', data),
    onSuccess: () => {
      addToast(t('returnRecorded'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['sale'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics'] });
      setReturningOrder(null);
      setReturnQty({});
      setReturnRestock({});
    },
    onError: (error: any) => {
      addToast(
        apiError(error, t('returnFailed')),
        'error',
      );
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.post(`/sales/orders/${id}/cancel`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['sale'] });
      setViewingOrder(null);
      addToast(t('orderCancelled'), 'success');
    },
    onError: (error: any) => {
      addToast(apiError(error, tc('error')), 'error');
    },
  });

  /** "Write off" (§4): the samples never come back. "Returned" is `ReturnSamplesDialog`'s. */
  const samplesMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      api.post(`/sales/orders/${id}/samples/write-off`, { reason }),
    onSuccess: () => {
      for (const key of ['sales', 'sale', 'inventory', 'analytics']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      setWritingOffSamples(null);
      setViewingOrder(null);
      addToast(tsm('writtenOffToast'), 'success');
    },
    onError: (error: unknown) => {
      addToast(apiError(error, tc('error')), 'error');
    },
  });

  // ── Derived ───────────────────────────────────────────────────────
  const customerList: SaleFormCustomer[] = useMemo(
    () => (Array.isArray(customers) ? customers : []),
    [customers],
  );
  const productList: SaleFormProduct[] = Array.isArray(products) ? products : [];
  const stockList: SaleFormStockRow[] = Array.isArray(stockLevels) ? stockLevels : [];

  // `?new=1` — the dashboard's "New sale" — opens the same form the button
  // does. From a shop's page it comes as `?new=1&customer=<id>`: the form
  // opens on that shop, and the list underneath shows that shop's orders.
  // Wait for the customers to load before opening: the channel is taken from
  // the customer's own type, and acting on an empty list would pick nothing
  // and leave the form on its B2B default regardless of who they are.
  useOpenFromQuery(
    () => {
      const wanted = searchParams.get('customer');
      setCreateFor(wanted && customerList.some((c) => c.id === wanted) ? { customerId: wanted } : {});
    },
    { ready: !searchParams.get('customer') || customerList.length > 0 },
  );

  /**
   * The samples hint's link (§4, owner 2026-10-25): New Order closes and that
   * samples order's "They're buying" opens, with every line it carries — read
   * fresh, so it is the order as it stands, not as a list row last saw it.
   */
  const openBuying = async (id: string) => {
    try {
      const order = await queryClient.fetchQuery({
        queryKey: ['sale', id],
        queryFn: () => api.get(`/sales/orders/${id}`).then((r) => r.data.data ?? r.data),
        staleTime: 0,
      });
      setCreateFor(null);
      setCompletingSamples(order as SaleOrder);
    } catch (error) {
      addToast(apiError(error, tc('error')), 'error');
    }
  };

  // `?buying=<id>` — the samples hint under a sale preview in the office chat
  // — opens the same "They're buying", once the shops and products it shows
  // have loaded; dropped once used, like `?new=1`.
  // The chat floats over every page, so a second link can arrive while this
  // page stays mounted: what was opened is forgotten once the URL drops it.
  const openedBuying = useRef<string | null>(null);
  useEffect(() => {
    const wanted = searchParams.get('buying');
    if (!wanted) {
      openedBuying.current = null;
      return;
    }
    if (openedBuying.current === wanted || customerList.length === 0 || productList.length === 0) return;
    openedBuying.current = wanted;
    // Forget the link, keep the list's own page and filters.
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete('buying');
    const qs = rest.toString();
    router.replace(`/${locale}/sales${qs ? `?${qs}` : ''}`, { scroll: false });
    void openBuying(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the lists arrive
  }, [searchParams, customerList, productList.length, locale, router]);

  /** Who bought, as the reader sees it: a walk-in reads "Walk-in" in their language. */
  const buyerName = (o: SaleOrder) => (o.customer?.isWalkIn ? t('walkInCustomer') : o.customer?.displayName);

  const openCreate = () => setCreateFor({});
  const closeCreate = () => setCreateFor(null);

  /** Enter or Space on a focused row opens it, as a click does. */
  const openOnKey = (order: SaleOrder) => (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setViewingOrder(order);
    }
  };

  /**
   * What a row says is owed. A draft owes nothing (BUSINESS_LOGIC §4) — its
   * stored `outstanding` is only the figure it would owe once confirmed — so
   * it shows a dash and says why, rather than a red number nobody owes.
   */
  const outstandingCell = (order: SaleOrder, withLabel = false) => {
    // A walk-in was paid as it was sold and has no account to owe on (§4).
    if (order.customer?.isWalkIn) {
      return (
        <span className="text-muted-foreground" data-testid="outstanding">
          {withLabel && `${t('outstanding')}: `}—{' '}
          <span className="text-xs">({t('walkInNoBalance')})</span>
        </span>
      );
    }
    if (order.status === 'DRAFT') {
      return (
        <span className="text-gray-400" data-testid="outstanding">
          {withLabel && `${t('outstanding')}: `}—{' '}
          <span className="text-xs">({t('notConfirmed')})</span>
        </span>
      );
    }
    // Samples are not a sale and owe nothing (§4, samples at shops).
    if (isSamplesStatus(order.status)) {
      return (
        <span className="text-muted-foreground" data-testid="outstanding">
          {withLabel && `${t('outstanding')}: `}—{' '}
          <span className="text-xs">({tsm('noChargeCell')})</span>
        </span>
      );
    }
    return (
      <span
        data-testid="outstanding"
        className={`font-medium ${Number(order.outstanding) > 0 ? 'text-destructive' : 'text-success'}`}
      >
        {withLabel && `${t('outstanding')}: `}
        <Money value={order.outstanding} currency={order.currency} />
      </span>
    );
  };

  const detail = (orderDetail as SaleOrder) ?? viewingOrder;

  /** The buyer cell: a link to the customer, or "Walk-in", which has no page of its own. */
  const customerCell = (order: SaleOrder) =>
    order.customer?.isWalkIn ? (
      <span data-testid="walk-in-customer">{t('walkInCustomer')}</span>
    ) : (
      <span className="min-w-0">
        <CustomerLink id={order.customerId} name={order.customer?.displayName} />
        {/* The branch under the owner's name (§7, 2026-10-25). */}
        {order.branch && (
          <span data-testid="sale-branch-cell" className="block truncate text-xs text-muted-foreground">
            <LatinText>{order.branch.name}</LatinText>
          </span>
        )}
      </span>
    );


  // ── Render ────────────────────────────────────────────────────────
  /** A sale's total, or "No charge" for samples, which are worth nothing as a sale yet. */
  const totalCell = (order: SaleOrder) =>
    isSamplesStatus(order.status) ? (
      <span className="text-xs font-normal text-muted-foreground">{tsm('noChargeCell')}</span>
    ) : (
      <OrderTotal total={order.total} valueNow={order.valueNowEgp} currency={order.currency} />
    );
  const channelBadge = (channel: string) => (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide ${
        channel === 'B2B' ? 'bg-info/12 text-info' : 'bg-success/12 text-success'
      }`}
    >
      {channel === 'B2B' ? t('b2b') : t('b2c')}
    </span>
  );
  // Nothing at all yet, as opposed to nothing matching the search or chip.
  const noOrdersYet = !isLoading && list.total === 0 && !list.filtered && !listError;

  /**
   * The rows the filters show — every page of them, not the visible one —
   * as a spreadsheet. Money goes out as numbers so it can be summed; the day
   * is the day in Cairo the order was placed, the one the filter reads.
   */
  const exportCsv = async () => {
    const { items: matching } = await fetchAll<SaleOrder>('/sales/orders', list.exportParams, Infinity);
    downloadCsv(datedFilename('sales'), matching, [
      { header: t('orderNo'), value: (o) => o.orderNo },
      { header: t('date'), value: (o) => businessToday(new Date(o.orderedAt ?? o.createdAt)) },
      { header: t('customer'), value: (o) => buyerName(o) ?? '' },
      { header: t('channel'), value: (o) => o.channel },
      { header: tc('status'), value: (o) => codeLabel('orderStatus', o.status) },
      { header: t('currency'), value: (o) => o.currency },
      { header: t('total'), value: (o) => Number(o.total) },
      {
        header: t('outstanding'),
        // A draft owes nothing yet, a walk-in never owes, and samples are not a sale (§4).
        value: (o) =>
          o.status === 'DRAFT' || o.customer?.isWalkIn || isSamplesStatus(o.status) ? 0 : Number(o.outstanding),
      },
    ]);
  };

  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900">{t('title')}</h1>
        <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="sales-export"
          onClick={() => void exportCsv().catch((e) => addToast(apiError(e, tc('error')), 'error'))}
          disabled={list.total === 0}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50 sm:min-h-0"
        >
          <Download className="h-4 w-4" />
          {tc('export')}
        </button>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex min-h-11 items-center gap-2 bg-primary-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-primary-700 transition-colors sm:min-h-0"
        >
          <Plus className="h-4 w-4" />
          {t('create')}
        </button>
        </div>
      </div>

      {/* The sale that brought in the most and the largest one (owner 2026-10-18). */}
      <SalesSummary onOpen={(id) => void openOrderById(id).catch((e) => addToast(apiError(e, tc('error')), 'error'))} />
      </PhoneCluster>
      <PhoneSheet>
      {/* Search + Buyer + Status Dropdown + Dates */}
      <ListToolbar
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        after={
          listError && (
            <p role="alert" data-testid="sales-range-error" className="text-sm text-destructive">
              {apiError(listError, tc('error'))}
            </p>
          )
        }
      >
        <SalesBuyerFilter
          customers={customerList}
          customer={customerFilter}
          branch={list.get('branch')}
          onChange={list.setMany}
        />
        <div data-testid="sales-status-filter" className="w-full sm:w-52">
          <Select
            id="sales-status-filter"
            placeholder={t('all')}
            className="w-full"
            listMinWidth="15rem"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v || 'all')}
            options={FILTER_TABS.map((tab) => ({ value: tab, label: t(tab) }))}
          />
        </div>
        <DateRangeFilter idPrefix="sales" value={dates} onChange={setDates} busy={reloading} />
        {hasActiveFilter && (
          <button
            type="button"
            data-testid="sales-clear-all"
            onClick={clearFilters}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            {t('clearAll')}
          </button>
        )}
      </ListToolbar>

      {/* Loading: Option 1 telemetry card skeletons */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {repeat(SALES_PAGE_SIZE, (i) => (
              <SaleCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* Nothing sold yet: say what goes here, and offer the way to start. */}
      {noOrdersYet && (
        <div className="rounded-xl border border-border bg-card">
          <EmptyState
            icon={ShoppingCart}
            title={t('noSales')}
            description={t('noSalesHint')}
            action={{ label: t('create'), onClick: openCreate }}
          />
        </div>
      )}

      {/* Option 1: 3-Column Order Cards Grid */}
      {!isLoading && !noOrdersYet && (
        orders.length === 0 ? (
          <div className="rounded-xl border border-border bg-card">
            <NoMatch
              filtered={narrowed}
              onClear={() =>
                list.setMany({
                  status: 'ALL',
                  customer: null,
                  branch: null,
                  from: null,
                  to: null,
                  q: null,
                })
              }
            />
          </div>
        ) : (
          <div
            data-testid="sales-table"
            aria-busy={reloading}
            className="grid grid-cols-1 gap-4  md:grid-cols-2 xl:grid-cols-3"
          >
            {orders.map((order) => {
              const showBar =
                ['CONFIRMED', 'PARTIALLY_PAID', 'PAID'].includes(order.status) && !order.customer?.isWalkIn;
              const base = Number(order.valueNowEgp ?? order.total);
              const out = Math.max(0, Number(order.outstanding));
              const pct = base > 0 ? Math.min(100, Math.max(0, Math.round(((base - out) / base) * 100))) : 0;
              const topRule = STATUS_TOP_RULE[order.status] ?? 'border-t-border';

              return (
                <article
                  key={order.id}
                  role="button"
                  tabIndex={0}
                  data-testid="sale-row"
                  data-order-no={order.orderNo}
                  aria-label={t('openOrder', { orderNo: order.orderNo })}
                  onClick={() => setViewingOrder(order)}
                  onKeyDown={openOnKey(order)}
                  className={`flex cursor-pointer select-none flex-col overflow-hidden rounded-xl border border-t-[3px] border-border bg-card transition-all hover:border-primary/45 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${topRule}`}
                >
                  {/* Top: buyer name (+ branch), channel, status */}
                  <div className="flex items-start justify-between gap-2.5 p-4 pb-3">
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="min-w-0 flex-1 text-sm font-bold leading-snug text-foreground"
                    >
                      {customerCell(order)}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {channelBadge(order.channel)}
                      <OrderStatusBadge status={order.status} order={order} />
                    </div>
                  </div>

                  {/* Recessed 2-col Total / Outstanding band */}
                  <div className="grid grid-cols-2 divide-x divide-border border-y border-border bg-background/55">
                    <div className="min-w-0 px-4 py-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {t('total')}
                      </p>
                      <div className="mt-0.5 text-sm font-bold text-foreground">{totalCell(order)}</div>
                    </div>
                    <div className="min-w-0 px-4 py-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {t('outstanding')}
                      </p>
                      <div className="mt-0.5 text-sm font-bold">{outstandingCell(order)}</div>
                    </div>
                  </div>

                  {/* Middle: payment progress / samples age / status note */}
                  <div className="flex min-h-11 flex-col justify-center gap-1.5 px-4 py-2.5">
                    {showBar ? (
                      <>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">{t('paymentProgress')}</span>
                          <span className={`font-bold tabular-nums ${pct === 100 ? 'text-success' : 'text-warning'}`}>
                            {`${pct}%`}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
                          <div
                            className={`h-full rounded-full transition-all ${pct === 100 ? 'bg-success' : 'bg-warning'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </>
                    ) : order.status === 'SAMPLES' && order.samples ? (
                      <div className="flex items-center gap-1.5 rounded-lg bg-info/10 px-2.5 py-1.5 text-xs font-medium text-info">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{tsm('leftAgo', { days: order.samples.daysAtShop })}</span>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {order.status === 'CANCELLED' || order.status === 'RETURNED'
                          ? t('closedNoBalance')
                          : codeLabel('orderStatus', order.status)}
                      </p>
                    )}
                  </div>

                  {/* Footer: date + quick action */}
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-4 py-2.5">
                    <span className="text-xs text-muted-foreground">
                      {formatDate(order.orderedAt ?? order.createdAt)}
                    </span>
                    {canTakePayment(order) ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPayingOrder(order);
                        }}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                        {tp('recordPayment')}
                      </button>
                    ) : order.status === 'PAID' ? (
                      <Link
                        href={`/${locale}/sales/${order.id}/invoice`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground shadow-xs hover:bg-muted"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('invoice.open')}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewingOrder(order);
                        }}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground shadow-xs hover:bg-muted"
                      >
                        {tc('view')}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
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

      {/* ─── Create Modal ──────────────────────────────────────────── */}
      {createFor && (
        <SaleOrderForm
          title={t('create')}
          customers={customerList}
          products={productList}
          stock={stockList}
          initialCustomerId={createFor.customerId}
          onCancel={closeCreate}
          onSaved={onOrderSaved}
          onOpenSamples={(order) => void openBuying(order.id)}
        />
      )}

      {/* ─── View Order Detail ──────────────────────────────────────── */}
      {viewingOrder && detail && (
        <OrderDetailsDialog
          key={detail.id}
          order={detail}
          loaded={Boolean(orderDetail)}
          saving={confirmMutation.isPending ? 'confirm' : confirmPaidMutation.isPending ? 'paid' : null}
          onClose={() => setViewingOrder(null)}
          onConfirm={() => confirmMutation.mutate({ id: detail.id, version: detail.version ?? 1 })}
          onConfirmPaid={() => confirmPaidMutation.mutate({ id: detail.id, version: detail.version ?? 1 })}
          onCancel={() => setCancellingOrder(detail)}
          onRecordReturn={() => setReturningOrder(detail)}
          onRecordPayment={() => setPayingOrder(detail)}
          onContract={() => setContractFor(detail)}
          onAdjustPrice={() => setAdjustingOrder(detail)}
          onSamplesBuying={() => setCompletingSamples(detail)}
          onSamplesReturned={() => setReturningSamples(detail)}
          onSamplesWriteOff={() => setWritingOffSamples(detail)}
        />
      )}

      {contractFor && (
        <ContractPlanDialog sale={contractFor} onClose={() => setContractFor(null)} />
      )}

      {adjustingOrder && (
        <AdjustPriceDialog sale={adjustingOrder} onClose={() => setAdjustingOrder(null)} />
      )}

      {completingSamples && (() => {
        // The detail carries every line with its product; the list row is the fallback.
        const source =
          (orderDetail as SaleOrder | undefined)?.id === completingSamples.id
            ? (orderDetail as SaleOrder)
            : completingSamples;
        return (
          <SaleOrderForm
            title={tsm('completeTitle', { orderNo: source.orderNo })}
            customers={customerList}
            products={productList}
            stock={stockList}
            fromSamples={{
              id: source.id,
              orderNo: source.orderNo,
              customerId: source.customerId,
              channel: source.channel,
              currency: source.currency,
              leftOn: source.samples?.leftOn,
              items: source.items ?? [],
            }}
            onCancel={() => setCompletingSamples(null)}
            onSaved={({ order }) => {
              for (const key of ['sales', 'sale', 'inventory', 'customers', 'analytics']) {
                void queryClient.invalidateQueries({ queryKey: [key] });
              }
              setCompletingSamples(null);
              setViewingOrder(null);
              addToast(tsm('boughtToast', { orderNo: order.orderNo ?? source.orderNo }), 'success');
            }}
          />
        );
      })()}

      {/* Some or all of the samples back (§4, owner 2026-10-28). Always
          mounted: its own close forgets what was typed. */}
      <ReturnSamplesDialog
        order={returningSamples}
        onClose={() => setReturningSamples(null)}
        onReturned={(status) => {
          for (const key of ['sales', 'sale', 'inventory', 'analytics']) {
            void queryClient.invalidateQueries({ queryKey: [key] });
          }
          setViewingOrder(null);
          addToast(status === 'SAMPLES' ? tsm('partReturnedToast') : tsm('returnedToast'), 'success');
        }}
      />

      {writingOffSamples && (
        <Dialog
          // The order number whole and in order, in Arabic too (UI audit M13).
          title={isolateCodes(tsm('writeOffTitle', { orderNo: writingOffSamples.orderNo }))}
          onClose={() => setWritingOffSamples(null)}
          size="sm"
          busy={samplesMutation.isPending}
          onSubmit={(e) => {
            e.preventDefault();
            const reason = String(new FormData(e.currentTarget).get('reason') || '').trim();
            samplesMutation.mutate({ id: writingOffSamples.id, reason: reason || undefined });
          }}
          footer={
            <>
              <button
                type="button"
                onClick={() => setWritingOffSamples(null)}
                className="rounded-lg px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                data-testid="samples-write-off-confirm"
                disabled={samplesMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
              >
                {samplesMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageX className="h-4 w-4" />}
                {tsm('writeOffConfirm')}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{tsm('writeOffBody')}</p>
            <div className="flex justify-between rounded-lg bg-muted px-4 py-3 text-sm">
              <span className="text-muted-foreground">{tsm('writeOffCost')}</span>
              <span className="font-medium text-foreground" data-testid="samples-write-off-cost">
                <Money
                  value={((orderDetail as SaleOrder | undefined)?.id === writingOffSamples.id ? (orderDetail as SaleOrder) : writingOffSamples).items
                    ?.flatMap((i) => i.allocations ?? [])
                    .reduce((sum, a) => sum + Number(a.cogsEgp ?? 0), 0) ?? 0}
                />
              </span>
            </div>
            <TextareaField
              label={tsm('writeOffReason')}
              name="reason"
              maxLength={500}
              placeholder={tsm('writeOffReasonPlaceholder')}
            />
          </div>
        </Dialog>
      )}

      <RecordPaymentDialog
        open={!!payingOrder}
        order={payingOrder}
        onClose={() => setPayingOrder(null)}
      />

      {/* ─── Return Modal ──────────────────────────────────────────── */}
      {cancellingOrder && (
        <Dialog
          title={`${t('cancel')} — ${cancellingOrder.orderNo}`}
          onClose={() => setCancellingOrder(null)}
          size="md"
          footer={
            <>
              <button
                type="button"
                onClick={() => setCancellingOrder(null)}
                className="rounded-lg px-4 py-2 text-sm text-gray-600 hover:bg-gray-100"
              >
                {t('keepOrder')}
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelMutation.mutate(cancellingOrder.id);
                  setCancellingOrder(null);
                }}
                disabled={cancelMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {cancelMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                <Ban className="h-4 w-4" />
                {t('cancel')}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              {t('cancelWarning')}
            </p>
            <div className="rounded-lg bg-gray-50 px-4 py-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">{t('customer')}</span>
                <span className="font-medium text-gray-900">
                  {buyerName(cancellingOrder) ?? '—'}
                </span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-gray-500">{t('total')}</span>
                <span className="font-medium text-gray-900">
                  <Money value={Number(cancellingOrder.total)} currency={cancellingOrder.currency} />
                </span>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {returningOrder && (
        <Dialog
          title={`${t('recordReturn')} — ${returningOrder.orderNo}`}
          onClose={() => setReturningOrder(null)}
          size="lg"
          footer={
            <>
              <button
                type="button"
                onClick={() => setReturningOrder(null)}
                className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                form="sales-4-form"
                disabled={returnMutation.isPending}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50"
              >
                {returnMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {t('recordReturn')}
              </button>
            </>
          }
        >
          <ValidatedForm id="sales-4-form"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const items = (returningOrder.items ?? [])
                .map((it: any) => ({
                  saleItemId: it.id,
                  qty: Number(returnQty[it.id] ?? 0),
                  restock: returnRestock[it.id] !== false,
                }))
                .filter((i: any) => i.qty > 0);

              if (items.length === 0) {
                addToast(t('returnNeedsQuantity'), 'error');
                return;
              }

              returnMutation.mutate({
                saleOrderId: returningOrder.id,
                reason: String(fd.get('reason') || ''),
                refundMethod: String(fd.get('refundMethod') || '') || undefined,
                items,
              });
            }}
            className="space-y-4"
          >
            <p className="text-sm text-gray-600">{t('returnHelp')}</p>

            <div className="space-y-2">
              {(returningOrder.items ?? []).map((it: any) => (
                <div key={it.id} className="rounded-lg border border-gray-200 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 truncate">
                        <ProductLink id={it.productId} name={localName(it.product, locale)} />
                      </p>
                      <p className="text-xs text-gray-500">
                        {t('quantity')}: {it.quantity} · <Money value={it.unitPrice} currency={returningOrder.currency} />
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={Number(it.quantity)}
                      step="0.001"
                      placeholder={tph('quantitySmall')}
                      value={returnQty[it.id] ?? ''}
                      onChange={(e) => setReturnQty((q) => ({ ...q, [it.id]: e.target.value }))}
                      className="w-24 shrink-0 rounded-lg border border-gray-200 px-3 py-2 text-sm text-start focus:outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                  {Number(returnQty[it.id] ?? 0) > 0 && (
                    // Unchecked means damaged: refunded, but written off
                    // rather than put back on the shelf.
                    <Checkbox
                      className="mt-2 text-xs text-muted-foreground"
                      checked={returnRestock[it.id] !== false}
                      onChange={(e) => setReturnRestock((r) => ({ ...r, [it.id]: e.target.checked }))}
                      label={t('putBackInStock')}
                    />
                  )}
                </div>
              ))}
            </div>

            {/* Cash for a walk-in, and whenever the lines are worth more than
                the order still owes: a credit note only lowers what is owed (§4). */}
            <ReturnRefundMethod
              order={returningOrder}
              qty={returnQty}
              placeholder={tph('chooseRefundMethod')}
            />

            <TextareaField
              label={t('reason')}
              name="reason"
              required
              minLength={3}
              placeholder={t('reasonPlaceholder')}
            />
          </ValidatedForm>
        </Dialog>
      )}
      </PhoneSheet>
    </div>
  );
}

/**
 * The page reads its list's page, search and filters from the query string.
 * `useSearchParams` cannot be prerendered — the query string is only known in
 * the browser — so Next requires a Suspense boundary saying where the static
 * part stops. Without it `next build` fails on this page; `next dev` never
 * mentions it.
 */
export default function SalesPage() {
  return (
    <Suspense fallback={null}>
      <SalesPageContent />
    </Suspense>
  );
}
