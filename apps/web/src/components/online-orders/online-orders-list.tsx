'use client';

import { useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { DataTable, type Column } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { LatinText } from '@/components/ui/latin-text';
import { FilterPills, ListToolbar } from '@/components/ui/list-toolbar';
import { Money } from '@/components/ui/money';
import { NoMatch } from '@/components/ui/no-match';
import { Pagination } from '@/components/ui/pagination';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { ShoppingBag } from '@/components/ui/icons';
import { useApiError } from '@/lib/api-error';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useServerList } from '@/lib/server-list';
import { SHOP_ORDERS_KEY, needsAction } from '@/lib/shop-orders';
import { cn } from '@/lib/utils';
import { HoldLeft } from './hold-left';
import { OnlineOrderDetail, governorateName } from './online-order-detail';
import { OnlineOrdersSummary } from './online-orders-summary';
import { ShopStatusPill } from './shop-status-pill';
import { STATUS_FILTERS, STATUS_FILTER_KEYS, isStatusFilter, type StatusFilter } from './status-filters';

/**
 * Online orders (BUSINESS_LOGIC §24): the riders' orders from the shop. The
 * API pages, searches and filters them, and with no status chosen puts the ones
 * waiting on the office first — a transfer to check against the account, a
 * cash order to call — so the top of the list is the day's work.
 */
const noSubscribe = () => () => {};

export function OnlineOrdersList() {
  const t = useTranslations('onlineOrders');
  const tc = useTranslations('common');
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const list = useServerList<OfficeShopOrder>({
    queryKey: SHOP_ORDERS_KEY,
    path: '/shop/orders',
    filters: {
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
  const openRow = list.rows.find((o) => o.id === openId);
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const onKey = (o: OfficeShopOrder) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open(o.id);
    }
  };

  const columns: Column<OfficeShopOrder>[] = [
    {
      key: 'number',
      header: t('col.number'),
      // "SF-8981452" in the mono face is about 75px; what this gives up goes
      // to Status and Hold left, whose words were cut (UI audit 2026-12-17, 21).
      width: '7rem',
      skeleton: { kind: 'text', share: 'w-3/4' },
      cell: (o) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            open(o.id);
          }}
          aria-label={t('openOrder', { number: o.number })}
          className="block max-w-full cursor-pointer truncate font-mono text-xs font-semibold text-primary hover:underline"
        >
          {o.number}
        </button>
      ),
    },
    {
      key: 'buyer',
      header: t('col.buyer'),
      width: 'auto',
      kind: 'name',
      title: (o) => o.buyerName,
      cell: (o) => (
        <div className="min-w-0">
          {/* <bdi>: an Arabic name keeps its own order without turning the cell right-aligned. */}
          <p className="truncate font-medium text-foreground">
            <bdi>{o.buyerName}</bdi>
          </p>
          <LatinText className="font-mono text-xs text-muted-foreground">{o.buyerPhone}</LatinText>
        </div>
      ),
    },
    {
      key: 'governorate',
      header: t('col.governorate'),
      width: '7.5rem',
      hiddenBelow: 'md',
      cell: (o) => <span className="truncate">{governorateName(o.governorate, locale)}</span>,
    },
    {
      key: 'method',
      header: t('col.method'),
      width: '8.5rem',
      skeleton: { kind: 'text', share: 'w-2/3' },
      cell: (o) => <span className="whitespace-nowrap">{codeLabel('shopPaymentMethod', o.paymentMethod)}</span>,
    },
    {
      key: 'total',
      header: t('col.total'),
      width: '8.5rem',
      kind: 'value',
      align: 'end',
      cell: (o) => <Money value={o.totalEgp} className="font-semibold text-foreground" />,
    },
    {
      key: 'status',
      header: t('col.status'),
      // Fits the longest status whole: "Confirmed — preparing".
      width: '11.5rem',
      skeleton: { kind: 'pill', share: 'w-3/4' },
      cell: (o) => <ShopStatusPill status={o.status} />,
    },
    {
      key: 'placed',
      header: t('col.placedAt'),
      width: '11.5rem',
      kind: 'value',
      cell: (o) => <span className="whitespace-nowrap">{formatDate(o.createdAt, { includeTime: true })}</span>,
    },
    {
      key: 'hold',
      header: t('col.holdLeft'),
      width: '8rem',
      kind: 'value',
      cell: (o) => <HoldLeft order={o} compact />,
    },
  ];

  const nothingYet = !list.isLoading && !list.error && list.total === 0 && !list.filtered;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="apex-heading text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      <OnlineOrdersSummary onFilter={(f) => list.set('status', f)} />

      <ListToolbar
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        after={
          list.error ? (
            <p role="alert" className="text-sm text-destructive">
              {apiError(list.error, tc('error'))}
            </p>
          ) : null
        }
      >
        <FilterPills
          label={t('statusFilter')}
          testId="online-orders-status"
          value={status}
          onChange={(v) => list.set('status', v)}
          options={STATUS_FILTER_KEYS.map((k) => ({ value: k, label: t(`filter.${k}`) }))}
        />
      </ListToolbar>

      {list.isLoading && <LoadingStatus />}

      {nothingYet ? (
        <div className="rounded-[10px] border border-border bg-card">
          <EmptyState icon={ShoppingBag} title={t('noOrders')} description={t('noOrdersHint')} />
        </div>
      ) : (
        <>
          <DataTable
            testId="online-orders-table"
            className="hidden md:block"
            density="tight"
            autoMin="9rem"
            columns={columns}
            rows={list.rows}
            rowKey={(o) => o.id}
            isLoading={list.isLoading}
            stale={list.reloading}
            onRowClick={(o) => open(o.id)}
            rowClassName={(o) => (needsAction(o.status) ? 'bg-warning/5' : undefined)}
            rowProps={(o) => ({ 'data-testid': 'online-order-row', 'data-needs-action': needsAction(o.status) ? 'true' : undefined })}
            empty={<NoMatch filtered={list.filtered} onClear={list.clear} />}
          />

          {list.isLoading ? (
            <SkeletonGroup testId="online-order-cards-skeleton" className="space-y-3 md:hidden">
              {repeat(list.pageSize, (i) => (
                <div key={i} className="rounded-[10px] border border-border bg-card p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <SkeletonText className="w-24" /><Skeleton className="h-5 w-28 rounded-full" />
                  </div>
                  <SkeletonText className="w-32" />
                  <SkeletonText size="xs" className="w-44" lineClassName="mt-0.5" />
                  <div className="mt-2 flex justify-between"><SkeletonText className="w-20" /><SkeletonText className="w-24" /></div>
                  <SkeletonText size="xs" className="w-32" lineClassName="mt-1" />
                </div>
              ))}
            </SkeletonGroup>
          ) : (
            <div
              data-testid="online-order-cards"
              aria-busy={list.reloading}
              className="space-y-3 md:hidden"
            >
              {list.rows.length === 0 ? (
                <div className="rounded-[10px] border border-border bg-card">
                  <NoMatch filtered={list.filtered} onClear={list.clear} />
                </div>
              ) : (
                list.rows.map((o) => (
                  <div
                    key={o.id}
                    role="button"
                    tabIndex={0}
                    data-testid="online-order-card"
                    aria-label={t('openOrder', { number: o.number })}
                    onClick={() => open(o.id)}
                    onKeyDown={onKey(o)}
                    className={cn(
                      'cursor-pointer select-none rounded-[10px] border bg-card p-4 transition-colors hover:border-primary/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      needsAction(o.status) ? 'border-warning/50' : 'border-border',
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-sm font-bold text-primary">{o.number}</span>
                      <ShopStatusPill status={o.status} className="shrink-0" />
                    </div>
                    <p className="truncate text-sm font-medium text-foreground">
                      <bdi>{o.buyerName}</bdi>
                    </p>
                    <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                      <LatinText className="font-mono">{o.buyerPhone}</LatinText>
                      <span>· {governorateName(o.governorate, locale)}</span>
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                      <span className="text-muted-foreground">{codeLabel('shopPaymentMethod', o.paymentMethod)}</span>
                      <Money value={o.totalEgp} className="font-semibold text-foreground" />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{formatDate(o.createdAt, { includeTime: true })}</span>
                      <HoldLeft order={o} />
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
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
      {openId && hydrated && <OnlineOrderDetail key={openId} id={openId} placeholder={openRow} onClose={() => open(null)} />}
    </div>
  );
}
