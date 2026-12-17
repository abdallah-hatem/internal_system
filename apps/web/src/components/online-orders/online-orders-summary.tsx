'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Banknote, Phone, Truck, Wallet } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { SummaryStrip, type SummaryCard } from '@/components/ui/summary-strip';
import { api } from '@/lib/api';
import { useNumberFormat } from '@/lib/numbers';
import { countShopOrders, shopCountsKey } from '@/lib/shop-orders';
import { STATUS_FILTERS, type StatusFilter } from './status-filters';

/** GET /shop/orders/summary — ASSUMED (not on the API yet, 2026-12-17): today's online sales. */
interface ShopTodaySummary {
  todaySalesEgp: string;
  todaySalesCount: number;
}

/**
 * The four cards on top of Online orders: what waits on the office (a proof to
 * check, a call to make, a parcel to send) and what the shop sold today. Each
 * count is the list's own total for that filter, counted by the API, and a
 * card opens the list on that filter.
 */
export function OnlineOrdersSummary({ onFilter }: { onFilter: (filter: StatusFilter) => void }) {
  const t = useTranslations('onlineOrders.summary');
  const { formatNumber } = useNumberFormat();
  const count = (filter: StatusFilter) => ({
    queryKey: [...shopCountsKey, filter],
    queryFn: () => countShopOrders(STATUS_FILTERS[filter]).then((c) => c.total),
  });
  const toCheck = useQuery(count('toCheck'));
  const toConfirm = useQuery(count('toConfirm'));
  const toShip = useQuery(count('toShip'));
  const today = useQuery({
    queryKey: [...shopCountsKey, 'today'],
    queryFn: () => api.get('/shop/orders/summary').then((r) => r.data.data as ShopTodaySummary),
    retry: false,
    // ASSUMED endpoint, not on the API yet: ask once a session, not on every visit.
    staleTime: Infinity,
  });

  const isLoading = toCheck.isLoading || toConfirm.isLoading || toShip.isLoading;
  const cards: SummaryCard[] = [
    {
      key: 'to-check',
      label: t('toCheck'),
      value: formatNumber(toCheck.data ?? 0),
      sub: t('toCheckSub'),
      icon: Wallet,
      tone: 'warning',
      onClick: () => onFilter('toCheck'),
    },
    {
      key: 'to-confirm',
      label: t('toConfirm'),
      value: formatNumber(toConfirm.data ?? 0),
      sub: t('toConfirmSub'),
      icon: Phone,
      tone: 'warning',
      onClick: () => onFilter('toConfirm'),
    },
    {
      key: 'to-ship',
      label: t('toShip'),
      value: formatNumber(toShip.data ?? 0),
      sub: t('toShipSub'),
      icon: Truck,
      tone: 'owed',
      onClick: () => onFilter('toShip'),
    },
    {
      key: 'today',
      label: t('today'),
      value: today.data ? (
        <Money value={today.data.todaySalesEgp} className="text-success" currencyClassName={STAT_CURRENCY} />
      ) : (
        '—'
      ),
      sub: today.data ? t('todayOrders', { count: today.data.todaySalesCount }) : t('todayUnavailable'),
      icon: Banknote,
      tone: 'money',
    },
  ];
  return (
    <SummaryStrip
      cards={cards}
      isLoading={isLoading}
      label={t('label')}
      testId="online-orders-summary"
      max={4}
      skeletonCount={4}
      skeletonSubject={false}
    />
  );
}
