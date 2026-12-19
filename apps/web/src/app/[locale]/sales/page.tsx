'use client';
import { NoMatch } from '@/components/ui/no-match';
import { LatinText } from '@/components/ui/latin-text';
import { fetchAll, useAllRecords } from '@/lib/list-all';
import { useServerList } from '@/lib/server-list';
import { SalesBuyerFilter } from '@/components/sales/sales-buyer-filter';
import { CustomerLink, ProductLink } from '../../../components/ui/entity-link';
import { BatchRef } from '../../../components/ui/batch-ref';
import { Money } from '../../../components/ui/money';
import { useNumberFormat } from '@/lib/numbers';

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
import { usePriceCheck } from '@/lib/price-check';
import { BelowCostSummary } from '@/components/sales/below-cost';
import {
  SaleOrderForm,
  type SavedOrder,
  type SaleFormCustomer,
  type SaleFormProduct,
  type SaleFormStockRow,
} from '../../../components/sales/SaleOrderForm';
import {
  Plus, Loader2, Clock, X,
  CheckCircle, Ban, Package,
  Undo2, ShoppingCart, Wallet, FileText, PackageOpen, PackageX, PackageCheck,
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
import { DataTable, type Column } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { ContractButton, ContractPlanDialog, type ContractSale } from '@/components/sales/contract-plan';
import { AdjustPriceButton, AdjustPriceDialog } from '@/components/sales/adjust-price';
import { OrderHistory } from '@/components/sales/order-history';
import { ReturnSamplesDialog } from '@/components/sales/return-samples-dialog';
import { ReturnRefundMethod } from '@/components/sales/return-refund-method';
import { LineHeldNote, LineTotalNow, LineUnitPrice, OrderTotal } from '@/components/sales/value-now';
import { TabBar } from '@/components/ui/tab-bar';
import { isSamplesStatus, samplesUnits } from '@/lib/samples';
import { useCan } from '@/lib/can';
import { isolateCodes } from '@/components/layout/isolate-codes';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Select } from '@/components/ui/select';
import { SalesSummary } from '@/components/summary/tab-summaries';
// ─── Types ────────────────────────────────────────────────────────────
interface SaleOrder {
  /** The branch it was sold to (§7, 2026-10-25); null on the owner. */
  branch?: { id: string; name: string } | null;
  id: string;
  orderNo: string;
  customerId: string;
  /** `isWalkIn`: the shared walk-in record (§4) — shown as "Walk-in", never as a name. */
  customer?: { displayName: string; isWalkIn?: boolean };
  channel: string;
  status: string;
  total: number;
  /** What it is worth now: sold less returns less price cuts (§4, 2026-10-22), the API's figure. */
  valueNowEgp?: string;
  outstanding: number;
  currency: string;
  version: number;
  createdAt: string;
  /** When it was ordered — what the date filter reads (BUSINESS_LOGIC §4). */
  orderedAt?: string;
  items?: SaleOrderItem[];
  paymentAllocations?: PaymentAllocation[];
  /** The sale's instalment plan, from the detail (§7, 2026-10-16). */
  contractPlan?: ContractSale['contractPlan'];
  /**
   * Samples left at a shop (§4, samples at shops), worked out by the API:
   * units out, the day left, days since, the reminder day. Null for an order
   * that never was samples.
   */
  samples?: {
    open: boolean;
    unitsOut: string;
    leftOn: string;
    daysAtShop: number;
    reminderOn: string;
    remindedAt: string | null;
    decidedAt: string | null;
    /** The sales its units went into (§4, owner 2026-10-27), from the detail. */
    soldInto?: { id: string; orderNo: string }[];
  } | null;
}

interface PaymentAllocation {
  id: string;
  paymentId: string;
  amount: number;
  payment?: PaymentRecord;
}

interface SaleOrderItem {
  id: string;
  productId: string;
  product?: { name: string; nameAr?: string | null; sku: string };
  quantity: number;
  unitPrice: number;
  discount: number;
  lineTotal?: number | string;
  /** Bought from this samples order (§4, owner 2026-10-27), from the detail. */
  fromSamplesOrder?: { id: string; orderNo: string } | null;
  /** The line now (§4, 2026-10-22), from the API: units back and held, price and worth now. */
  returnedQty?: string;
  heldQty?: string;
  soldUnitPrice?: string;
  unitPriceNow?: string;
  priceCut?: boolean;
  lineValueNow?: string;
  allocatedQty: number;
  allocations?: {
    id: string;
    inventoryBatchId?: string;
    qty: number;
    unitCostEgp?: number | string;
    cogsEgp?: number | string;
    batch?: { batchNo: string };
    /** The batch as a person knows it: its cycle and the day it was checked in. */
    inventoryBatch?: { createdAt?: string; cycle?: { code: string } | null } | null;
  }[];
}

interface PaymentRecord {
  id: string;
  amount: number;
  method: string;
  reference: string;
  receivedOn: string;
}

const SALES_PAGE_SIZE = 9;

const STATUS_COLORS: Record<string, string> = {
  DRAFT: 'bg-muted text-muted-foreground',
  CONFIRMED: 'bg-info/12 text-info',
  PARTIALLY_PAID: 'bg-warning/15 text-warning',
  PAID: 'bg-success/12 text-success',
  CANCELLED: 'bg-destructive/12 text-destructive',
  RETURNED: 'bg-stock/14 text-stock',
  // Samples at a shop (§4): amber, "not a sale yet".
  SAMPLES: 'bg-warning/15 text-warning',
  SAMPLES_RETURNED: 'bg-muted text-muted-foreground',
  SAMPLES_WRITTEN_OFF: 'bg-destructive/12 text-destructive',
  // Every unit went into other sales (§4, owner 2026-10-27).
  SAMPLES_BOUGHT: 'bg-muted text-muted-foreground',
};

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
        <div className="min-w-0 flex-1 space-y-1">
          <SkeletonText className="w-36" />
          <SkeletonText size="xs" className="w-24" />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Skeleton className="h-5 w-10 rounded" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      </div>
      <div className="grid grid-cols-2 divide-x divide-border border-y border-border bg-background/55">
        <div className="space-y-1 px-4 py-2.5">
          <SkeletonText size="xs" className="w-12" />
          <SkeletonText className="w-24" />
        </div>
        <div className="space-y-1 px-4 py-2.5">
          <SkeletonText size="xs" className="w-16" />
          <SkeletonText className="w-20" />
        </div>
      </div>
      <div className="space-y-1.5 px-4 py-3">
        <div className="flex items-center justify-between">
          <SkeletonText size="xs" className="w-24" />
          <SkeletonText size="xs" className="w-8" />
        </div>
        <Skeleton className="h-1.5 w-full rounded-full" />
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-border bg-muted/30 px-4 py-2.5">
        <SkeletonText size="xs" className="w-20" />
        <Skeleton className="h-7 w-24 rounded-lg" />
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
  const th = useTranslations('sales.history');
  const tb = useTranslations('branches');
  const { formatAmount } = useNumberFormat();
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
  // The popup's two views: the order as it stands, and how it got there (§4).
  const [orderView, setOrderView] = useState<'orderDetails' | 'orderHistory'>('orderDetails');
  // Samples at a shop (§4): what the shop decided.
  // "They're buying" opens the New Order popup on the samples (§4 round 2).
  const [completingSamples, setCompletingSamples] = useState<SaleOrder | null>(null);
  const [returningSamples, setReturningSamples] = useState<SaleOrder | null>(null);
  const [writingOffSamples, setWritingOffSamples] = useState<SaleOrder | null>(null);
  const canWriteOff = useCan('sale.samplesWriteOff');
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
  const gridTopRef = useRef<HTMLDivElement>(null);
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
    setOrderView('orderDetails');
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
  /** Either confirm in flight: both buttons wait, so one click cannot follow the other. */
  const confirmingDraft = confirmMutation.isPending || confirmPaidMutation.isPending;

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


  // An order's lines: product, quantity, unit price, discount, line total.
  // On a phone the product takes the room: quantity, price and discount move
  // under its name and only the line total keeps a column (re-audit N5).
  const itemColumns: Column<SaleOrderItem>[] = [
    {
      key: 'product', header: t('product'), width: 'auto', title: (item) => localName(item.product, locale),
      cell: (item) => (
        <>
          <p className="font-medium text-gray-900 line-clamp-2 break-words" title={localName(item.product, locale)}>
            <ProductLink id={item.productId} name={localName(item.product, locale)} />
          </p>
          <p className="text-xs text-muted-foreground"><LatinText dir="ltr" truncate>{item.product?.sku}</LatinText></p>
          {item.fromSamplesOrder && (
            <p data-testid="item-from-sample" className="text-xs text-accent-900">
              {tsm('fromSampleTag', { orderNo: item.fromSamplesOrder.orderNo })}
            </p>
          )}
          <LineHeldNote line={item} />
          <p data-testid="item-phone-figures" className="sm:hidden mt-0.5 text-xs text-muted-foreground tabular-nums">
            <LatinText dir="ltr" className="whitespace-nowrap">
              {/* Samples with no price noted: the quantity alone, not "× 0.00" (§4). */}
              {isSamplesStatus(detail?.status ?? '') && !(Number(item.unitPrice) > 0)
                ? item.quantity
                : `${item.quantity} × ${formatAmount(item.unitPrice)}`}
              {/* Lowered after the sale (§4): the price now follows, in the same
                  left-to-right run so the arrow points the same way in Arabic. */}
              {item.priceCut && item.unitPriceNow != null && ` → ${formatAmount(item.unitPriceNow)}`}
            </LatinText>
            {item.discount > 0 && (
              <>
                {' · '}
                <span className="whitespace-nowrap">
                  {t('discount')} <LatinText dir="ltr">- {formatAmount(item.discount)}</LatinText>
                </span>
              </>
            )}
          </p>
        </>
      ),
    },
    {
      key: 'quantity', header: t('quantity'), width: '5rem', kind: 'value', align: 'end', hiddenBelow: 'sm',
      className: 'text-gray-600', cell: (item) => item.quantity,
    },
    {
      key: 'unitPrice', header: t('unitPrice'), width: '7.5rem', kind: 'value', align: 'end', hiddenBelow: 'sm',
      className: 'text-gray-600',
      cell: (item) =>
        isSamplesStatus(detail?.status ?? '') && !(Number(item.unitPrice) > 0) ? (
          '—'
        ) : (
          <LineUnitPrice line={item} sold={<bdi dir="ltr">{formatAmount(item.unitPrice)}</bdi>} />
        ),
    },
    {
      key: 'discount', header: t('discount'), width: '7.5rem', kind: 'value', align: 'end', hiddenBelow: 'sm',
      className: 'text-gray-600',
      cell: (item) => (item.discount > 0 ? <bdi dir="ltr">- {formatAmount(item.discount)}</bdi> : '—'),
    },
    {
      // The server's figures for the line, not a re-derivation of them: what
      // it is worth now, and what it was sold at beneath when that differs (§4).
      // 9rem: "sold at 123,456.00 EGP" is 129px at text-xs; 8.5rem left 128.
      key: 'lineTotal', header: t('lineTotal'), width: '9rem', kind: 'value', align: 'end',
      className: 'font-medium text-gray-900',
      cell: (item) =>
        isSamplesStatus(detail?.status ?? '') ? (
          <span className="text-xs font-normal text-muted-foreground">{tsm('noChargeCell')}</span>
        ) : (
          <LineTotalNow line={item} currency={detail?.currency} />
        ),
    },
  ];

  // ── Render ────────────────────────────────────────────────────────
  // Samples still at the shop read "Samples · N units" (§4).
  const statusBadge = (status: string, order?: SaleOrder) => (
    <span
      data-testid={status === 'SAMPLES' ? 'samples-badge' : undefined}
      title={status === 'SAMPLES' && order ? tsm('badge', { units: samplesUnits(order) }) : undefined}
      className={`inline-flex max-w-full items-center truncate whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[status] ?? 'bg-muted text-muted-foreground'}`}
    >
      {status === 'SAMPLES' && order
        ? tsm('badge', { units: samplesUnits(order) })
        : codeLabel('orderStatus', status)}
    </span>
  );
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

      {/* Scroll anchor for card-grid pagination */}
      <div ref={gridTopRef} />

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
                  search: null,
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
                      {statusBadge(order.status, order)}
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
          onPageChange={(p) => {
            list.setPage(p);
            gridTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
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
        <Dialog
          title={detail.orderNo}
          onClose={() => setViewingOrder(null)}
          size="lg"
          footer={
            // Samples at the shop: what the shop decided, and nothing else (§4).
            detail.status === 'SAMPLES' ? (
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:justify-end">
                {canWriteOff && (
                  <button
                    type="button"
                    data-testid="samples-write-off"
                    onClick={() => setWritingOffSamples(detail)}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-destructive/40 bg-card px-4 py-2 text-sm text-destructive hover:bg-destructive/10 sm:min-h-0"
                  >
                    <PackageX className="h-4 w-4" />
                    {tsm('writeOff')}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="samples-returned"
                  onClick={() => setReturningSamples(detail)}
                  className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-muted sm:min-h-0 ${canWriteOff ? '' : 'col-span-2'}`}
                >
                  <Undo2 className="h-4 w-4" />
                  {tsm('returned')}
                </button>
                <button
                  type="button"
                  data-testid="samples-buying"
                  onClick={() => setCompletingSamples(detail)}
                  className="order-first col-span-2 inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:order-none sm:min-h-0"
                >
                  <PackageCheck className="h-4 w-4" />
                  {tsm('buying')}
                </button>
              </div>
            ) : isSamplesStatus(detail.status) ||
            // A cancelled order offers nothing to do; an empty bar would only say so.
            (detail.status === 'CANCELLED' && !canTakePayment(detail)) ? undefined : (
              // Two to a row on a phone, Record payment first across the row: a
              // confirmed sale has five actions, and one per row put a third of
              // the screen under the buttons.
              <div
                data-testid="order-actions"
                className="grid w-full grid-cols-2 gap-2 max-sm:[&>*]:justify-center max-sm:[&>*]:px-2 max-sm:[&>*]:whitespace-nowrap sm:flex sm:w-auto sm:flex-wrap sm:justify-end sm:gap-3"
              >
              {/* A confirmed sale has an invoice / delivery note; a draft is
                  not a sale yet and a cancelled order never happened (§4). */}
              {detail.status !== 'DRAFT' && detail.status !== 'CANCELLED' && (
                <Link
                  href={`/${locale}/sales/${detail.id}/invoice`}
                  data-testid="order-invoice"
                  className="inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-sm border border-border bg-card text-foreground rounded-lg hover:bg-muted"
                >
                  <FileText className="h-4 w-4" />
                  {t('invoice.open')}
                </Link>
              )}
              {/* Only once the detail has said whether the sale has its plan:
                  the list row does not know, and would offer a second one. */}
              {orderDetail && (
                <ContractButton sale={detail} onAgree={() => setContractFor(detail)} />
              )}
              {orderDetail && (
                <AdjustPriceButton sale={detail} onOpen={() => setAdjustingOrder(detail)} />
              )}
              {canTakePayment(detail) && (
                <button
                  type="button"
                  data-testid="order-record-payment"
                  onClick={() => setPayingOrder(detail)}
                  className="max-sm:order-first max-sm:col-span-2 inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90"
                >
                  <Wallet className="h-4 w-4" />
                  {tp('recordPayment')}
                </button>
              )}
              {detail.status === 'DRAFT' && (
                <>
                  <button
                    onClick={() => setCancellingOrder(detail)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm border border-red-200 bg-card text-red-600 rounded-lg hover:bg-red-50"
                  >
                    <Ban className="h-4 w-4" />
                    {t('cancel')}
                  </button>
                  <button
                    onClick={() => confirmMutation.mutate({ id: detail.id, version: detail.version ?? 1 })}
                    disabled={confirmingDraft}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50"
                  >
                    {confirmMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle className="h-4 w-4" />
                    )}
                    {t('confirm')}
                  </button>
                  <button
                    type="button"
                    data-testid="order-confirm-paid"
                    title={t('confirmAndPaidHint')}
                    onClick={() => confirmPaidMutation.mutate({ id: detail.id, version: detail.version ?? 1 })}
                    disabled={confirmingDraft}
                    aria-busy={confirmPaidMutation.isPending || undefined}
                    className="max-sm:order-first max-sm:col-span-2 inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {confirmPaidMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Wallet className="h-4 w-4" />
                    )}
                    {t('confirmAndPaid')}
                  </button>
                </>
              )}
              {['CONFIRMED', 'PARTIALLY_PAID', 'PAID'].includes(detail.status) && (
                <button
                  onClick={() => setReturningOrder(detail)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm border border-gray-200 bg-card text-gray-700 rounded-lg hover:bg-gray-50"
                >
                  <Undo2 className="h-4 w-4" />
                  {t('recordReturn')}
                </button>
              )}
              {/* No cancel for a partially paid order. Money has come in
                  against it, and cancelling would leave that payment attached
                  to a dead order — collected, clearing nothing, unusable
                  anywhere else. Record a return, which moves the goods, the
                  cost and the cash together. */}
              {detail.status === 'CONFIRMED' && (
                <button
                  onClick={() => setCancellingOrder(detail)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm border border-red-200 bg-card text-red-600 rounded-lg hover:bg-red-50"
                >
                  <Ban className="h-4 w-4" />
                  {t('cancel')}
                </button>
              )}
              </div>
            )
          }
        >
          <TabBar
            className="mb-4"
            label={th('tabsLabel')}
            value={orderView}
            onChange={setOrderView}
            tabs={[
              { key: 'orderDetails', label: th('detailsTab') },
              { key: 'orderHistory', label: th('tab') },
            ]}
          />
          {orderView === 'orderHistory' ? (
            <OrderHistory orderId={detail.id} currency={detail.currency} />
          ) : (
          <div className="space-y-6">
            {/* Samples at a shop (§4): where they are, since when, the reminder. */}
            {detail.samples && <SamplesPanel order={detail} />}

            {/* Info */}
            <div className="grid grid-cols-2 gap-4 text-sm">
              <Detail label={t('customer')} value={detail.customer?.isWalkIn ? t('walkInCustomer') : <LatinText>{detail.customer?.displayName ?? '—'}</LatinText>} />
              {detail.branch && <Detail label={tb('column')} value={<LatinText>{detail.branch.name}</LatinText>} />}
              <Detail label={t('channel')} value={detail.channel === 'B2B' ? t('b2b') : t('b2c')} />
              <Detail label={t('total')} value={totalCell(detail)} />
              <Detail label={t('outstanding')} value={outstandingCell(detail)} />
              <Detail label={t('date')} value={formatDate(detail.orderedAt ?? detail.createdAt)} />
              <Detail label={tc('status')} value={codeLabel('orderStatus', detail.status)} />
            </div>

            {/* Items */}
            <div>
              <h3 className="text-sm font-semibold text-gray-900 mb-3">{t('items')}</h3>
              {(detail.items ?? []).length === 0 ? (
                <EmptyState size="compact" icon={Package} title={t('noItemsTitle')} description={t('noItemsHint')} />
              ) : (
                <DataTable
                  frame="none"
                  density="compact"
                  // The product's minimum: with the line total's 9rem it fits
                  // the ~256px a 320px phone leaves in the popup (UI re-check 2, N2).
                  autoMin="6rem"
                  columns={itemColumns}
                  rows={detail.items ?? []}
                  rowKey={(item) => item.id}
                />
              )}
            </div>

            {/* Allocations */}
            <div>
              <h3 className="text-sm font-semibold text-gray-900 mb-3">{t('allocations')}</h3>
              {(detail.items ?? []).flatMap((item: SaleOrderItem) => item.allocations ?? []).length === 0 ? (
                <EmptyState
                  size="compact"
                  icon={Package}
                  title={t('noAllocationsTitle')}
                  description={detail.status === 'DRAFT' ? t('noAllocationsDraftHint') : undefined}
                />
              ) : (
                <div className="space-y-2">
                  {(detail.items ?? []).flatMap((item: SaleOrderItem) =>
                    (item.allocations ?? []).map((alloc) => (
                      // On a phone the row stacks: the product and its batch
                      // line take the card's full width, and the quantity and
                      // COGS sit on a line of their own under them. Beside each
                      // other the text column was about 60px at 320, cutting
                      // names to 4-5 letters and splitting "استُلمت" mid-word
                      // (UI re-check H1). From sm up, one row as before.
                      <div
                        key={alloc.id}
                        data-testid="allocation-row"
                        className="flex flex-col gap-2 bg-blue-50 rounded-lg px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Package className="h-4 w-4 text-blue-500 shrink-0" />
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900">
                              <ProductLink truncate id={item.productId} name={localName(item.product, locale)} />
                            </p>
                            {/* The cost and the cycle code each stay whole, so a
                                narrow card never breaks inside "117.30 EGP /unit"
                                (re-audit N5). The batch line itself may wrap: held
                                on one line it ran on top of the COGS figure beside
                                it at every width (UI audit H1). It wraps between
                                words only: break-words split an Arabic word in
                                two when the column was narrow (re-check H1). */}
                            <p className="text-xs text-gray-500">
                              {alloc.inventoryBatch?.cycle?.code ? (
                                <span data-testid="allocation-batch">
                                  <bdi dir="ltr" className="font-mono whitespace-nowrap">{alloc.inventoryBatch.cycle.code}</bdi>
                                  {alloc.inventoryBatch.createdAt && (
                                    <>
                                      {' · '}
                                      {t('batchCheckedIn', { date: formatDate(alloc.inventoryBatch.createdAt) })}
                                    </>
                                  )}
                                </span>
                              ) : (
                                <span className="whitespace-nowrap">{t('batch')} <BatchRef id={alloc.inventoryBatchId} /></span>
                              )}
                              {alloc.unitCostEgp != null && (
                                <>
                                  {' '}
                                  <span data-testid="allocation-unit-cost" className="whitespace-nowrap">
                                    {'· '}
                                    <Money value={alloc.unitCostEgp} />
                                    {' '}
                                    {t('perUnitCost')}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>
                        {/* The batch cost is the whole point of tracking batches:
                            it is the COGS this sale is charged and can never be
                            recomputed from today's prices. */}
                        <div
                          data-testid="allocation-cogs"
                          className="flex items-baseline justify-between gap-3 ps-6 sm:block sm:shrink-0 sm:ps-0 sm:text-end"
                        >
                          <p className="font-medium text-gray-900">× {alloc.qty}</p>
                          {alloc.cogsEgp != null && (
                            <p className="text-xs text-gray-500">
                              <Money value={alloc.cogsEgp} /> {t('cogs')}
                            </p>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Payment History — samples are never paid on (§4). */}
            {!isSamplesStatus(detail.status) && (
            <div>
              <h3 className="text-sm font-semibold text-gray-900 mb-3">{t('paymentHistory')}</h3>
              {(detail.paymentAllocations ?? []).length === 0 ? (
                <EmptyState
                  size="compact"
                  icon={Wallet}
                  title={t('noPaymentsTitle')}
                  description={detail.status === 'DRAFT' ? t('noPaymentsDraftHint') : t('noPaymentsHint')}
                />
              ) : (
                <div className="space-y-2">
                  {(detail.paymentAllocations ?? []).map((alloc: any) => {
                    const payment = alloc?.payment ?? alloc;
                    if (!payment) return null;
                    return (
                      <div key={alloc.id ?? payment.id} className="flex items-center justify-between bg-green-50 rounded-lg px-4 py-3 text-sm">
                        <div>
                          <p className="font-medium text-gray-900"><Money value={alloc.amount ?? payment.amount} currency={detail.currency} /></p>
                          <p className="text-xs text-gray-500">{codeLabel('paymentMethod', payment.method)} · {payment.reference ?? '—'}</p>
                        </div>
                        <span className="text-xs text-gray-500">{formatDate(payment.receivedOn)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* Below cost (§4, 2026-10-11): the confirm step says it again,
                and Confirm still goes through. */}
            {detail.status === 'DRAFT' && <DraftBelowCost order={detail} />}

            {/* Actions */}
          </div>
          )}
        </Dialog>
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
                    <label className="mt-2 flex items-center gap-2 text-xs text-gray-600">
                      <input
                        type="checkbox"
                        checked={returnRestock[it.id] !== false}
                        onChange={(e) =>
                          setReturnRestock((r) => ({ ...r, [it.id]: e.target.checked }))
                        }
                      />
                      {/* Unchecked means damaged: refunded, but written off
                          rather than put back on the shelf. */}
                      {t('putBackInStock')}
                    </label>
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
    </div>
  );
}

/**
 * Where samples are (§4, samples at shops): the shop and the day they were
 * left, how long ago, and the day the reminder is due — or, once decided,
 * what happened. A sale that began as samples says so in one line.
 */
function SamplesPanel({ order }: { order: SaleOrder }) {
  const tsm = useTranslations('sales.samples');
  const t = useTranslations('sales');
  const locale = useLocale();
  const { formatDate } = useDateFormat();
  const s = order.samples!;
  const shop = order.customer?.isWalkIn ? t('walkInCustomer') : order.customer?.displayName ?? '—';
  // The sales that bought its units (§4, owner 2026-10-27), as one list.
  const soldInto = s.soldInto?.length
    ? new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(s.soldInto.map((o) => o.orderNo))
    : null;
  if (order.status === 'SAMPLES') {
    return (
      <div
        data-testid="samples-panel"
        className="rounded-lg border border-accent-300 bg-accent-50 px-4 py-3 text-sm"
      >
        <p className="flex items-center gap-2 font-medium text-accent-900">
          <PackageOpen className="h-4 w-4 shrink-0" />
          <span className="min-w-0">{tsm('atShopTitle', { shop, date: formatDate(s.leftOn) })}</span>
        </p>
        <p className="mt-1 text-accent-900" data-testid="samples-panel-figures">
          {tsm('badge', { units: Number(s.unitsOut) })} · {tsm('leftAgo', { days: s.daysAtShop })} ·{' '}
          {s.remindedAt ? tsm('reminderSent') : tsm('reminderOn', { date: formatDate(s.reminderOn) })}
        </p>
        <p className="mt-1 text-xs text-accent-900">{tsm('atShopHint')}</p>
        {soldInto && (
          <p data-testid="samples-panel-sold-into" className="mt-1 text-xs text-accent-900">
            {tsm('partSoldInto', { orders: soldInto })}
          </p>
        )}
      </div>
    );
  }
  const decided = s.decidedAt ? formatDate(s.decidedAt) : '—';
  const text =
    order.status === 'SAMPLES_RETURNED'
      ? tsm('returnedDone', { date: decided })
      : order.status === 'SAMPLES_WRITTEN_OFF'
      ? tsm('writtenOffDone', { date: decided })
      : order.status === 'SAMPLES_BOUGHT'
      ? tsm('boughtInto', { date: decided, orders: soldInto ?? '—' })
      : tsm('boughtFrom', { date: formatDate(s.leftOn) });
  return (
    <p data-testid="samples-panel" className="rounded-lg bg-muted px-4 py-2 text-xs text-muted-foreground">
      {text}
    </p>
  );
}

/**
 * A draft about to be confirmed, checked against what its goods cost now —
 * the stock may have moved since it was written. A warning above Confirm,
 * never in its way.
 */
function DraftBelowCost({ order }: { order: { currency: string; items?: SaleOrderItem[] } }) {
  const items = order.items ?? [];
  const result = usePriceCheck(items, order.currency);
  const locale = useLocale();
  return (
    <BelowCostSummary
      result={result}
      names={items.map((i) => localName(i.product, locale))}
    />
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <span className="text-gray-500 text-xs">{label}</span>
      <p className="font-medium text-gray-900">{value}</p>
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
