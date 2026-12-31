'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { EmptyState } from '@/components/ui/empty-state';
import { LatinText } from '@/components/ui/latin-text';
import { FilterChoices, FilterGroup, ListToolbar } from '@/components/ui/list-toolbar';
import { Money } from '@/components/ui/money';
import { NoMatch } from '@/components/ui/no-match';
import { Pagination } from '@/components/ui/pagination';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import {
  ShoppingBag,
  ChevronRight,
  MapPin,
  Package,
  Clock,
} from '@/components/ui/icons';
import { useApiError } from '@/lib/api-error';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useServerList } from '@/lib/server-list';
import { SHOP_ORDERS_KEY, governorateName, isPaidLate, needsAction, partReturned } from '@/lib/shop-orders';
import { cn } from '@/lib/utils';
import { AskedPill } from './ask-to-confirm';
import { HoldLeft } from './hold-left';
import { OnlineOrderDetail } from './online-order-detail';
import { KindMark } from '@/components/store-customers/kind-mark';
import { PhonePastMark } from './phone-past';
import { OnlineOrdersSummary, type OrderCounts } from './online-orders-summary';
import { PaidLatePill, PartReturnedPill, ShopStatusPill, useShopStatusLabel } from './shop-status-pill';
import { STATUS_FILTERS, STATUS_FILTER_KEYS, isStatusFilter, type StatusFilter } from './status-filters';

/**
 * Online orders (BUSINESS_LOGIC §24): the riders' orders from the shop. The
 * API pages, searches and filters them, and with no status chosen puts the ones
 * waiting on the office first — a transfer to check against the account, a
 * cash order to confirm — so the top of the list is the day's work.
 */
const rowLayout =
  'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-3 px-4 @min-[55rem]:grid-cols-[1.1fr_1.3fr_1fr_1.25fr_1fr_1rem] @min-[55rem]:gap-x-4 @min-[55rem]:px-5';
const noSubscribe = () => () => {};

export function OnlineOrdersList() {
  const t = useTranslations('onlineOrders');
  const tc = useTranslations('common');
  const tk = useTranslations('storeCustomers.kindTitle');
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const statusLabel = useShopStatusLabel();
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const list = useServerList<OfficeShopOrder>({
    queryKey: SHOP_ORDERS_KEY,
    path: '/shop/orders',
    filters: {
      payment: 'payment',
      period: 'period',
      status: { param: 'status', toApi: (v) => (isStatusFilter(v) && STATUS_FILTERS[v] ? STATUS_FILTERS[v] : null) },
    },
    defaults: { status: 'all' },
  });
  const status = (isStatusFilter(list.get('status')) ? list.get('status') : 'all') as StatusFilter;

  // `?order=<id>` — a notification's link — opens that order; closing forgets
  // it and keeps the list's own page and filters.
  const [openId, setOpenId] = useState<string | null>(() => searchParams.get('order'));
  const open = (id: string | null) => {
    if (!id && searchParams.get('order')) {
      const rest = new URLSearchParams(searchParams.toString());
      rest.delete('order');
      const qs = rest.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
    setOpenId(id);
  };
  /** Every order of one phone, whatever the list was narrowed to before. */
  const showPhone = (phone: string) => {
    setOpenId(null);
    list.setMany({ q: phone, status: null, payment: null, period: null, sort: null, order: null });
  };
  const openRow = list.rows.find((o) => o.id === openId);
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const nothingYet = !list.isLoading && !list.error && list.total === 0 && !list.filtered;

  const payment = list.get('payment');
  const period = list.get('period');
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PhoneCluster className="space-y-5">
      <OnlineOrdersSummary
        status={status}
        counts={list.meta?.counts as OrderCounts | undefined}
        onFilter={(value) => list.set('status', value)}
        loading={list.isLoading && !list.meta}
      />
      </PhoneCluster>
      <PhoneSheet className="space-y-5">
      <ListToolbar
        {...list.toolbar}
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        filters={
          <>
            <FilterGroup label={t('statusFilter')}>
              <FilterChoices
                label={t('statusFilter')}
                testId="online-orders-status-filter"
                value={status}
                onChange={(v) => list.set('status', v)}
                options={STATUS_FILTER_KEYS.map((k) => ({ value: k, label: t(`filter.${k}`) }))}
              />
            </FilterGroup>
            <FilterGroup label={t('col.method')}>
              <FilterChoices
                label={t('col.method')}
                testId="online-orders-payment-filter"
                value={payment}
                onChange={(v) => list.set('payment', v)}
                options={[
                  { value: '', label: tc('any') },
                  { value: 'COD', label: codeLabel('shopPaymentMethod', 'COD') },
                  { value: 'INSTAPAY', label: codeLabel('shopPaymentMethod', 'INSTAPAY') },
                ]}
              />
            </FilterGroup>
            <FilterGroup label={tc('filterBy.ordered')}>
              <FilterChoices
                label={tc('filterBy.ordered')}
                testId="online-orders-period-filter"
                value={period}
                onChange={(v) => list.set('period', v)}
                options={[
                  { value: '', label: tc('dateAny') },
                  { value: 'today', label: tc('datePresets.today') },
                  { value: 'yesterday', label: tc('datePresets.yesterday') },
                  { value: 'week', label: tc('datePresets.week') },
                ]}
              />
            </FilterGroup>
          </>
        }
        after={
          list.error && (
            <p role="alert" className="text-sm text-destructive">
              {apiError(list.error, tc('error'))}
            </p>
          )
        }
      />
      {list.isLoading && <LoadingStatus />}

      {nothingYet ? (
        <div className="rounded-[10px] border border-border bg-card">
          <EmptyState icon={ShoppingBag} title={t('noOrders')} description={t('noOrdersHint')} />
        </div>
      ) : (
        <div className="@container" data-testid="online-orders-table" aria-busy={list.isLoading || list.reloading}>
          <div className="space-y-3 @min-[55rem]:space-y-0 @min-[55rem]:overflow-hidden @min-[55rem]:rounded-xl @min-[55rem]:border @min-[55rem]:border-border @min-[55rem]:bg-card">
            <div
              aria-hidden="true"
              className={cn(
                rowLayout,
                'hidden bg-muted/60 py-3 text-xs font-bold text-muted-foreground @min-[55rem]:grid',
              )}
            >
              <span>{t('col.number')}</span>
              <span>{t('col.buyer')}</span>
              <span>{t('detail.address')}</span>
              <span>{t('col.status')}</span>
              <span className="text-end">{t('col.total')}</span>
            </div>
            {list.isLoading ? (
              <SkeletonGroup testId="online-order-cards-skeleton" className="space-y-3 @min-[55rem]:space-y-0">
                {repeat(list.pageSize, (i) => (
                  <div
                    key={i}
                    className={cn(
                      rowLayout,
                      'rounded-xl border border-border bg-card py-4 @min-[55rem]:rounded-none @min-[55rem]:border-0 @min-[55rem]:border-t',
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <Skeleton className="hidden size-10 shrink-0 rounded-lg @min-[55rem]:block" />
                      <div>
                        <SkeletonText className="w-20" />
                        <SkeletonText size="xs" className="w-24" />
                      </div>
                    </div>
                    <div className="col-start-1 row-start-2 @min-[55rem]:col-auto @min-[55rem]:row-auto">
                      <SkeletonText className="w-28" />
                      <SkeletonText size="xs" className="w-20" />
                      <Skeleton className="mt-1 h-5 w-16 rounded-full" />
                    </div>
                    <div className="col-span-2 border-t border-border pt-2 @min-[55rem]:col-auto @min-[55rem]:border-0 @min-[55rem]:pt-0">
                      <SkeletonText className="w-20" />
                      <div className="hidden @min-[55rem]:block">
                        <SkeletonText size="xs" className="w-16" />
                      </div>
                    </div>
                    <Skeleton className="col-start-2 row-start-1 h-6 w-28 max-w-full justify-self-end @min-[55rem]:justify-self-start rounded-full @min-[55rem]:col-auto @min-[55rem]:row-auto" />
                    <div className="col-start-2 row-start-2 justify-self-end @min-[55rem]:col-auto @min-[55rem]:row-auto">
                      <SkeletonText className="w-24" />
                      <SkeletonText size="xs" className="w-16" />
                    </div>
                  </div>
                ))}
              </SkeletonGroup>
            ) : list.rows.length === 0 ? (
              !list.error && <NoMatch filtered={list.filtered} onClear={list.clear} />
            ) : (
              list.rows.map((o) => {
                const urgent = needsAction(o.status);
                const Icon = urgent ? Clock : Package;
                const area = governorateName(o.governorate, locale);
                return (
                  <button
                    type="button"
                    key={o.id}
                    data-testid="online-order-row"
                    data-needs-action={urgent || undefined}
                    aria-label={t('openOrder', { number: o.number })}
                    aria-describedby={`order-summary-${o.id}`}
                    onClick={() => open(o.id)}
                    className={cn(
                      rowLayout,
                      'relative w-full cursor-pointer rounded-xl border border-border bg-card py-4 text-start text-sm text-card-foreground transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @min-[55rem]:rounded-none @min-[55rem]:border-0 @min-[55rem]:border-t',
                      urgent &&
                        'before:absolute before:inset-y-4 before:start-0 before:w-1 before:rounded-full before:bg-warning',
                    )}
                  >
                    <span id={`order-summary-${o.id}`} className="sr-only">
                      {o.buyerName} · {o.buyerKind && `${tk(o.buyerKind)} · `}
                      {statusLabel(o)} ·{' '}
                      {partReturned(o) && `${t('partReturned')} · `}
                      {isPaidLate(o) && `${t('paidLate')} · `}
                      <Money value={o.totalEgp} />
                      {!!o.phonePast?.refused && ` · ${t('phonePast.markRefused', { count: o.phonePast.refused })}`}
                    </span>
                    <span className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          'hidden size-10 shrink-0 place-items-center rounded-lg @min-[55rem]:grid',
                          urgent ? 'bg-warning/10 text-warning' : 'bg-muted text-muted-foreground',
                        )}
                      >
                        <Icon className="size-5" />
                      </span>
                      <span className="min-w-0">
                        <LatinText className="block w-fit font-mono text-xs font-bold sm:text-sm">{o.number}</LatinText>
                        <span className="block text-xs text-muted-foreground">
                          {formatDate(o.createdAt, { includeTime: true })}
                        </span>
                      </span>
                    </span>
                    <span className="col-start-1 row-start-2 min-w-0 @min-[55rem]:col-auto @min-[55rem]:row-auto">
                      <LatinText truncate className="font-bold">
                        {o.buyerName}
                      </LatinText>
                      <LatinText dir="ltr" className="block w-fit text-xs tabular-nums text-muted-foreground">
                        {o.buyerPhone}
                      </LatinText>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {o.buyerKind && <KindMark kind={o.buyerKind} className="mt-1" />}
                        <PhonePastMark past={o.phonePast} />
                      </span>
                    </span>
                    <span className="col-span-2 flex min-w-0 items-center gap-1 border-t border-border pt-2 text-xs text-muted-foreground @min-[55rem]:col-auto @min-[55rem]:block @min-[55rem]:border-0 @min-[55rem]:pt-0">
                      <MapPin className="size-4 shrink-0 @min-[55rem]:hidden" />
                      <span className="font-semibold @min-[55rem]:block @min-[55rem]:text-sm @min-[55rem]:text-foreground">
                        {area}
                      </span>
                      {area !== o.city && (
                        <>
                          <span aria-hidden="true" className="@min-[55rem]:hidden">
                            ·
                          </span>
                          <LatinText truncate>{o.city}</LatinText>
                        </>
                      )}
                    </span>
                    <span className="col-start-2 row-start-1 flex min-w-0 flex-col items-end gap-1 text-xs @min-[55rem]:col-auto @min-[55rem]:row-auto @min-[55rem]:max-w-none @min-[55rem]:items-start">
                      <ShopStatusPill status={o.status} returnedAs={o.returnedAs} className="whitespace-normal text-start" />
                      {partReturned(o) && <PartReturnedPill />}
                      <PaidLatePill order={o} />
                      <AskedPill order={o} />
                      <HoldLeft order={o} compact withLabel />
                    </span>
                    <span className="col-start-2 row-start-2 text-end @min-[55rem]:col-auto @min-[55rem]:row-auto">
                      <Money
                        value={o.totalEgp}
                        className="block font-bold tabular-nums"
                        currencyClassName="text-xs text-muted-foreground"
                      />
                      <span className="text-xs text-muted-foreground">
                        {codeLabel('shopPaymentMethod', o.paymentMethod)}
                      </span>
                    </span>
                    <ChevronRight className="hidden size-4 text-muted-foreground @min-[55rem]:block rtl:rotate-180" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {!list.isLoading && list.total > 0 && (
        <Pagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.setPage}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}

      {/* Only once mounted: the server never draws a dialog, so opening one from
          ?order= on the first paint would not match what it sent (hydration). */}
      {openId && hydrated && (
        <OnlineOrderDetail key={openId} id={openId} placeholder={openRow} onClose={() => open(null)} onShowPhone={showPhone} />
      )}
      </PhoneSheet>
    </div>
  );
}
