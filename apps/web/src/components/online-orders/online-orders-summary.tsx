'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { ShoppingBag, Wallet, Package, Truck, MessageCircle, CheckCircle } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { shopCountsKey } from '@/lib/shop-orders';
import { useNumberFormat } from '@/lib/numbers';
import type { ShopTodaySummary } from '@/shared-contract/shop';
import type { StatusFilter } from './status-filters';

export type OrderCounts = Record<'all' | 'toCheck' | 'toConfirm' | 'toShip' | 'shipped', number>;

/** Counts follow search, payment and placement date. Today's sales always cover the whole shop. */
export function OnlineOrdersSummary({
  status,
  counts,
  onFilter,
  loading,
}: {
  status: StatusFilter;
  counts?: OrderCounts;
  onFilter: (status: StatusFilter) => void;
  loading: boolean;
}) {
  const t = useTranslations('onlineOrders');
  const { formatNumber } = useNumberFormat();
  const today = useQuery({
    queryKey: [...shopCountsKey, 'today'],
    retry: false,
    queryFn: async () => (await api.get('/shop/orders/summary')).data.data as ShopTodaySummary,
  });
  const cards = [
    { key: 'all', label: t('filter.all'), icon: ShoppingBag, tone: 'text-primary bg-primary/10' },
    { key: 'toCheck', label: t('summary.toCheck'), icon: Wallet, tone: 'text-warning bg-warning/10' },
    { key: 'toConfirm', label: t('summary.toConfirm'), icon: MessageCircle, tone: 'text-info bg-info/10' },
    { key: 'toShip', label: t('summary.toShip'), icon: Package, tone: 'text-success bg-success/10' },
    { key: 'shipped', label: t('summary.shipped'), icon: Truck, tone: 'text-info bg-info/10' },
  ] as const;
  return (
    <section data-testid="online-orders-summary" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="apex-heading text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          {t('title')}
        </h1>
        <div className="flex flex-wrap items-baseline gap-2 text-sm font-medium text-muted-foreground">
          {t('summary.today')}
          {today.isLoading ? (
            <Skeleton className="h-6 w-24" />
          ) : today.data ? (
            <>
              <Money
                className="text-lg font-bold tabular-nums text-foreground"
                value={today.data.todaySalesEgp}
                currencyClassName="text-xs text-muted-foreground"
              />
              <span className="sr-only">{t('summary.todayOrders', { count: today.data.todaySalesCount })}</span>
            </>
          ) : (
            t('summary.todayUnavailable')
          )}
        </div>
      </div>
      <div role="group" className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label={t('summary.label')}>
        {cards.map(({ key, label, icon: Icon, tone }) => {
          const active = status === key;
          return (
            <button
              type="button"
              key={key}
              aria-pressed={active}
              onClick={() => onFilter(active ? 'all' : key)}
              className={cn(
                'relative flex min-w-0 cursor-pointer flex-col items-start gap-2 rounded-xl border bg-card p-4 text-start shadow-sm transition-colors sm:flex-row sm:items-center sm:gap-4 sm:py-5 sm:pe-6 lg:flex-col lg:items-start lg:gap-3 2xl:flex-row 2xl:items-center 2xl:gap-4',
                // Five cards, two to a row: the total has a row of its own, so none is left alone under the others.
                key === 'all' && 'max-lg:col-span-2 max-sm:flex-row max-sm:items-center max-sm:gap-4',
                active
                  ? 'border-primary ring-1 ring-primary'
                  : 'border-border hover:border-primary/50 hover:bg-muted/30',
              )}
            >
              <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl sm:size-11', tone)}>
                <Icon className="size-5 sm:size-6" />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-semibold leading-5 text-muted-foreground">{label}</span>
                <div className="font-display text-3xl font-extrabold leading-none text-card-foreground">
                  {loading ? <Skeleton className="h-7 w-10" /> : counts ? formatNumber(counts[key]) : '—'}
                </div>
              </div>
              {active && <CheckCircle className="absolute end-2.5 top-2.5 size-4 text-primary" />}
            </button>
          );
        })}
      </div>
    </section>
  );
}
