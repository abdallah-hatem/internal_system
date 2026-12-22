'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { AlertTriangle, CalendarClock, HandCoins } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { SummaryStrip } from '@/components/ui/summary-strip';
import { api } from '@/lib/api';
import { useNumberFormat } from '@/lib/numbers';

/** GET /payment-plans/summary, over every contract the list shows. */
export interface ContractsSummaryData {
  contracts: number;
  open: number;
  remainingEgp: string;
  overdueEgp: string;
  shopsBehind: number;
  dueSoonDays: number;
  dueSoonEgp: string;
  dueSoonInstalments: number;
}

/**
 * What the contracts come to (owner 2026-12-22, Payments B): still to collect,
 * behind, and falling due soon. Under the `paymentPlans` key, so recording a
 * payment or cancelling a plan refreshes it with the list.
 */
export function ContractsSummary() {
  const t = useTranslations('contracts');
  const { formatNumber } = useNumberFormat();
  const { data, isLoading } = useQuery({
    queryKey: ['paymentPlans', 'summary'],
    queryFn: () => api.get('/payment-plans/summary').then((r) => (r.data.data ?? r.data) as ContractsSummaryData),
  });
  const figure = (value: string) => ({
    value: <Money value={value} currencyClassName={STAT_CURRENCY} />,
    fit: { text: formatNumber(Number(value), { minimumFractionDigits: 2 }), currency: true },
  });
  const counted = (count: number) => ({ count, n: formatNumber(count) });
  return (
    <SummaryStrip
      label={t('summaryLabel')}
      testId="contracts-summary"
      isLoading={isLoading}
      skeletonSubject={false}
      cards={
        !data?.contracts
          ? []
          : [
              {
                key: 'to-collect',
                label: t('stillToCollect'),
                ...figure(data.remainingEgp),
                sub: `${t('contractCount', counted(data.contracts))} · ${t('openCount', counted(data.open))}`,
                icon: HandCoins,
                tone: 'owed',
              },
              {
                key: 'overdue',
                label: t('overdue'),
                ...figure(data.overdueEgp),
                sub: t('shopsBehind', counted(data.shopsBehind)),
                icon: AlertTriangle,
                tone: data.shopsBehind > 0 ? 'loss' : 'profit',
              },
              {
                key: 'due-soon',
                label: t('dueSoon', counted(data.dueSoonDays)),
                ...figure(data.dueSoonEgp),
                sub: t('instalmentCount', counted(data.dueSoonInstalments)),
                icon: CalendarClock,
                tone: 'warning',
              },
            ]
      }
    />
  );
}
