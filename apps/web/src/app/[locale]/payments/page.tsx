'use client';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { NoMatch } from '@/components/ui/no-match';
import { fetchAll, useAllRecords } from '@/lib/list-all';
import { useServerList } from '@/lib/server-list';
import { Select } from '../../../components/ui/select';
import { Money } from '../../../components/ui/money';
import { useNumberFormat } from '@/lib/numbers';

import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { useToast } from '../../../components/ui/toast';
import { Suspense, useState, useEffect, useSyncExternalStore } from 'react';
import { Pagination, PAGE_SIZE } from '../../../components/ui/pagination';
import { useCodeLabel } from '../../../lib/labels';
import { TextareaField } from '../../../components/ui/textarea-field';
import { MoneyInput } from '../../../components/ui/money-input';
import { EmptyState } from '../../../components/ui/empty-state';
import {
  RecordPaymentDialog,
  canTakePayment,
} from '../../../components/payments/RecordPaymentDialog';
import {
  Plus, Loader2, Download,
} from '@/components/ui/icons';
import { DateRangeFilter, type DayRange } from '@/components/ui/date-range-filter';
import { downloadCsv, datedFilename } from '@/lib/export-csv';

import { useApiError } from '../../../lib/api-error';
import { useOpenFromQuery } from '../../../lib/open-from-query';
import { ValidatedForm } from '@/components/ui/validated-form';
import { LoadingStatus } from '@/components/ui/skeleton';
import { Dialog } from '@/components/ui/dialog';
import { TabBar } from '@/components/ui/tab-bar';
import { ContractsList } from '@/components/payments/contracts-list';
import { ContractsSummary } from '@/components/payments/contracts-summary';
import { DayBook, DayBookSkeleton, type Payment, type PaymentDay } from '@/components/payments/day-book';
import { PaymentPane, PaymentPaneSkeleton } from '@/components/payments/payment-pane';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { FilterGroup, ListToolbar, listSort } from '@/components/ui/list-toolbar';
import { PaymentsSummary } from '@/components/summary/tab-summaries';
// ─── Types ────────────────────────────────────────────────────────────
interface SaleOrder {
  id: string;
  orderNo: string;
  customerId: string;
  status: string;
  outstanding: number;
  currency: string;
}

// ─── Main Page ────────────────────────────────────────────────────────
/**
 * The page reads `?new=1` (the dashboard's "Record payment") to open the form
 * on arrival. `useSearchParams` cannot be prerendered, so Next requires a
 * Suspense boundary or `next build` fails on this page.
 */
export default function PaymentsPage() {
  return (
    <Suspense fallback={null}>
      <PaymentsViews />
    </Suspense>
  );
}

/**
 * The two views of the page; `?view=contracts` opens the second. `?view=plans`
 * was its address before plans became contracts (2026-10-17) and still opens
 * it — a bookmark, an old notification — swapped for the new one in place.
 */
type PaymentsView = 'payments' | 'contracts';

const LEGACY_VIEW = 'plans';

const viewOf = (param: string | null): PaymentsView =>
  param === 'contracts' || param === LEGACY_VIEW ? 'contracts' : 'payments';

/** The page's address with `view` set for a tab, every other parameter kept. */
function viewHref(pathname: string, current: URLSearchParams, next: PaymentsView) {
  const params = new URLSearchParams(current.toString());
  if (next === 'contracts') params.set('view', 'contracts');
  else params.delete('view');
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * Payments, and the contracts being followed up, as two tabs of one page
 * (owner, 2026-10-16; instalment plans became Contracts 2026-10-17). The open
 * tab lives in the URL, so a refresh or the back button returns to it, and
 * switching does not move the page (`scroll: false`).
 */
function PaymentsViews() {
  const t = useTranslations('payments.tabs');
  const tk = useTranslations('contracts');
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = viewOf(searchParams.get('view'));

  // The old address is replaced, so Back does not land on it again.
  const legacy = searchParams.get('view') === LEGACY_VIEW;
  useEffect(() => {
    if (legacy) router.replace(viewHref(pathname, searchParams, 'contracts'), { scroll: false });
  }, [legacy, pathname, router, searchParams]);

  const show = (next: PaymentsView) => {
    if (next === view) return;
    // Both views are in this page already, so the tab does not wait for the server.
    window.history.pushState(null, '', viewHref(pathname, searchParams, next));
  };

  return (
    <div className="space-y-6">
      <TabBar
        label={t('label')}
        value={view}
        onChange={show}
        tabs={[
          { key: 'payments', label: t('payments') },
          { key: 'contracts', label: t('contracts') },
        ]}
      />
      <div role="tabpanel" aria-labelledby={`tab-${view}`}>
        {view === 'contracts' ? (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-foreground">{tk('title')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{tk('subtitle')}</p>
            </div>
            <ContractsSummary />
            <ContractsList />
          </div>
        ) : (
          <PaymentsPageContent />
        )}
      </div>
    </div>
  );
}

function PaymentsPageContent() {
  const apiError = useApiError();
  const t = useTranslations('payments');
  const tph = useTranslations('placeholders');
  const { formatMoney } = useNumberFormat();
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const codeLabel = useCodeLabel();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAllocateModal, setShowAllocateModal] = useState(false);
  const [showReverseModal, setShowReverseModal] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  /** The payment chosen in the book: open beside it on a wide screen, in a dialog below that. */
  const [chosen, setChosen] = useState<Payment | null>(null);
  const wide = useWide();

  // ── Queries ───────────────────────────────────────────────────────
  // One page, searched, filtered and paged by the API (owner 2026-10-25):
  // `?q=`, `?from=`/`?to=` and `?page=` in the URL. A new range keeps the
  // rows on screen, dimmed, until it arrives (I2).
  const list = useServerList<Payment>({
    queryKey: 'payments',
    path: '/payments',
    filters: { from: 'from', to: 'to' },
  });
  const { rows: payments, isLoading, error: listError, reloading } = list;
  const search = list.search;
  // Days the money was received, both included, filtered by the API (I1).
  const dates: DayRange = { from: list.get('from'), to: list.get('to') };
  const setDates = (range: DayRange) => list.setMany({ from: range.from || null, to: range.to || null });
  const dated = Boolean(dates.from || dates.to);
  const clearFilters = list.clear;
  const { items: orders } = useAllRecords(['sales'], '/sales/orders');

  // The row as the list has it now: a payment reversed from the pane reads
  // Reversed there too. Beside the list the first one is open until another is
  // chosen, and again once a search or another page has taken the chosen one away.
  const current = payments.find((p) => p.id === chosen?.id);
  const beside = current ?? payments[0];
  const days = (list.meta as { days?: PaymentDay[] } | undefined)?.days ?? [];

  // `?new=1` — the dashboard's "Record payment" — opens the same form the button does.
  useOpenFromQuery(() => setShowCreateModal(true));

  // ── Mutations ─────────────────────────────────────────────────────
  // Recording is `RecordPaymentDialog` — the customer page's form, applied to
  // the oldest unpaid orders first. Allocate stays for older payments recorded
  // before that, which may still hold money attached to no order.
  /** Everything a payment's money shows in: the book, what shops owe, their orders and contracts. */
  const refresh = () => {
    for (const key of ['payments', 'payment', 'sales', 'sale', 'customer', 'customers', 'customerBranches', 'paymentPlans', 'analytics']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
  const allocateMutation = useMutation({
    mutationFn: (data: any) => api.post(`/payments/${selectedPayment!.id}/allocations`, data),
    onSuccess: () => {
      toast(t('allocated'), 'success');
      refresh();
      setShowAllocateModal(false);
      setSelectedPayment(null);
    },
    onError: (error: any) => {
      toast(apiError(error, t('allocateFailed')), 'error');
    },
  });

  const reverseMutation = useMutation({
    mutationFn: (data: any) => api.post(`/payments/${selectedPayment!.id}/reverse`, data),
    onSuccess: () => {
      toast(t('reversedToast'), 'success');
      refresh();
      setShowReverseModal(false);
      setSelectedPayment(null);
    },
    onError: (error: any) => {
      toast(apiError(error, t('reverseFailed')), 'error');
    },
  });

  // ── Derived ───────────────────────────────────────────────────────
  const orderList: SaleOrder[] = Array.isArray(orders) ? orders : [];


  /**
   * The rows the search and dates show — every page of them — as a
   * spreadsheet. The amount goes out as a number so it can be summed; the
   * day is the day received, the one the filter reads.
   */
  const exportCsv = async () => {
    const { items: matching } = await fetchAll<Payment>('/payments', list.exportParams, Infinity);
    downloadCsv(datedFilename('payments'), matching, [
      { header: t('receivedOn'), value: (p) => p.receivedOn?.slice(0, 10) ?? '' },
      { header: t('customer'), value: (p) => p.customer?.displayName ?? '' },
      { header: t('amount'), value: (p) => Number(p.amount) },
      { header: t('currency'), value: (p) => p.currency },
      { header: t('method'), value: (p) => p.method ? codeLabel('paymentMethod', p.method) : '' },
      { header: t('reference'), value: (p) => p.reference ?? '' },
      { header: t('status'), value: (p) => codeLabel('paymentStatus', p.status) },
    ]);
  };

  // ── Handlers ──────────────────────────────────────────────────────
  const handleAllocate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    allocateMutation.mutate({
      saleOrderId: fd.get('saleId'),
      amount: Number(fd.get('allocateAmount')),
    });
  };

  const handleReverse = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    reverseMutation.mutate({
      reason: fd.get('reason'),
    });
  };

  const pane = (p: Payment) => (
    <PaymentPane
      payment={p}
      onAllocate={() => { setSelectedPayment(p); setShowAllocateModal(true); }}
      onReverse={() => { setSelectedPayment(p); setShowReverseModal(true); }}
    />
  );
  const empty =
    search || dated ? (
      <NoMatch filtered={dated} onClear={clearFilters} />
    ) : (
      <EmptyState
        title={t('empty')}
        description={t('emptyHint')}
        action={{ label: t('create'), onClick: () => setShowCreateModal(true) }}
      />
    );

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="payments-export"
            onClick={() => void exportCsv().catch((e) => toast(apiError(e, tc('error')), 'error'))}
            disabled={list.total === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {tc('export')}
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="main-button inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {t('create')}
          </button>
        </div>
      </div>

      {/* This month, the largest payment, what is owed and what was reversed (owner 2026-12-22). */}
      <PaymentsSummary />
      </PhoneCluster>
      <PhoneSheet>
      <ListToolbar
        {...list.toolbar}
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        filters={
          <FilterGroup label={tc('filterBy.received')}>
            <DateRangeFilter inFilters idPrefix="payments" value={dates} onChange={setDates} />
          </FilterGroup>
        }
        sort={listSort(list, { newest: tc('sorts.newest'), oldest: tc('sorts.oldest') })}
        after={
          listError && (
            <p role="alert" data-testid="payments-range-error" className="text-sm text-destructive">
              {apiError(listError, tc('error'))}
            </p>
          )
        }
      />


      {isLoading && <LoadingStatus />}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className={isLoading || beside ? 'min-w-0' : 'min-w-0 xl:col-span-2'}>
          {isLoading ? (
            <DayBookSkeleton rows={PAGE_SIZE} />
          ) : (
            <DayBook payments={payments} days={days} selectedId={beside?.id} onSelect={setChosen} busy={reloading} empty={empty} />
          )}
        </div>
        {wide && (isLoading || beside) && (
          <aside aria-label={t('payment')} className="sticky top-24 min-w-0 overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-success bg-card">
            {beside ? pane(beside) : <PaymentPaneSkeleton />}
          </aside>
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

      {/* ─── Record Payment — the one form, shared with the customer page ── */}
      <RecordPaymentDialog open={showCreateModal} onClose={() => setShowCreateModal(false)} />

      {/* ─── Allocate Modal ────────────────────────────────────────── */}
      {showAllocateModal && selectedPayment && (
        <Dialog
          title={t('allocate')}
          onClose={() => { setShowAllocateModal(false); setSelectedPayment(null); }}
          footer={
            <>
              <button data-dialog-cancel="" type="button" onClick={() => { setShowAllocateModal(false); setSelectedPayment(null); }} className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg">{tc('cancel')}</button>
              <button type="submit"
                form="payments-1-form" disabled={allocateMutation.isPending} className="main-button bg-primary text-primary-foreground justify-center hover:bg-primary/90 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer">
                {allocateMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {tc('confirm')}
              </button>
            </>
          }
        >
          <ValidatedForm id="payments-1-form" onSubmit={handleAllocate} className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t('customer')}: <span className="font-medium text-foreground">{selectedPayment.customer?.displayName ?? '—'}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              {t('amount')}: <span className="font-medium text-foreground"><Money value={selectedPayment.amount} currency={selectedPayment.currency} /></span>
            </p>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('selectOrder')}</label>
              <Select
                name="saleId"
                required
                placeholder={tph('chooseSaleOrder')}
                searchPlaceholder={tph('searchOrders')}
                options={orderList
                  // This payer's orders only, and only ones still owing. The
                  // list was every order in the system by number, which made
                  // paying off the wrong shop a slip of one click.
                  .filter(
                    (o: SaleOrder) =>
                      o.customerId === selectedPayment?.customerId &&
                      canTakePayment(o),
                  )
                  .map((o: SaleOrder) => ({
                    value: o.id,
                    label: o.orderNo,
                    hint: `${t('outstanding')}: ${formatMoney(o.outstanding, o.currency)}`,
                  }))}
                emptyText={t('noOpenOrders')}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('allocateAmount')}<span className="ms-1 text-destructive">*</span>
              </label>
              <MoneyInput name="allocateAmount" required placeholder={tph('money')} className="w-full rounded-lg border border-border px-3 py-2 text-start text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
          </ValidatedForm>
        </Dialog>
      )}

      {/* ─── Reverse Modal ─────────────────────────────────────────── */}
      {showReverseModal && selectedPayment && (
        <Dialog
          title={t('reverse')}
          onClose={() => { setShowReverseModal(false); setSelectedPayment(null); }}
          footer={
            <>
              <button data-dialog-cancel="" type="button" onClick={() => { setShowReverseModal(false); setSelectedPayment(null); }} className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg">{tc('cancel')}</button>
              <button type="submit"
                form="payments-2-form" disabled={reverseMutation.isPending} className="px-4 py-2 text-sm bg-chip-destructive text-white rounded-lg hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2">
                {reverseMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {t('reverse')}
              </button>
            </>
          }
        >
          <ValidatedForm id="payments-2-form" onSubmit={handleReverse} className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t('customer')}: <span className="font-medium text-foreground">{selectedPayment.customer?.displayName ?? '—'}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              {t('amount')}: <span className="font-medium text-foreground"><Money value={selectedPayment.amount} currency={selectedPayment.currency} /></span>
            </p>
            <TextareaField label={t('reverseReason')} name="reason" required minLength={3} placeholder={tph('reverseReason')} />
          </ValidatedForm>
        </Dialog>
      )}

      {/* ─── The chosen payment, where there is no room beside the book ── */}
      {!wide && current && !showAllocateModal && !showReverseModal && (
        <Dialog title={t('payment')} onClose={() => setChosen(null)}>
          <div className="-mx-[1.125rem] -my-6">{pane(current)}</div>
        </Dialog>
      )}
      </PhoneSheet>
    </div>
  );
}


const WIDE = '(min-width: 80rem)';

/** Whether there is room for the payment beside the book (xl). One place shows it, never two. */
function useWide() {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia?.(WIDE);
      media?.addEventListener('change', changed);
      return () => media?.removeEventListener('change', changed);
    },
    () => window.matchMedia?.(WIDE).matches ?? true,
    () => true,
  );
}
