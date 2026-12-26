'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { formatDay } from '@/lib/dates';
import { recentOrders } from '@/lib/recent-orders';
import { useMounted } from '@/lib/use-mounted';
import { OrderNo } from './order-no';

/** "Your last order SF-…, continue": the orders placed on this device. One a guest placed here opens at once; any other asks for its phone. */
export function RecentOrders({ most, className = '' }: { most: number; className?: string }) {
  const t = useTranslations('track');
  const locale = useLocale() as Locale;
  const mounted = useMounted();
  const orders = mounted ? recentOrders().slice(0, most) : [];
  if (orders.length === 0) return null;
  return (
    <ul className={`card divide-y divide-line py-1! ${className}`} data-testid="recent-orders">
      {orders.map((o, i) => (
        <li key={o.number}>
          <Link href={`/order/${o.number}`} className="flex min-h-11 items-center gap-3 py-3 hover:text-red-tx">
            <Icon name="receipt" className="text-xl text-red-tx" />
            <span className="min-w-0 flex-1">
              <b>{t.rich(i === 0 ? 'lastOrder' : 'earlierOrder', { number: o.number, n: (c) => <OrderNo className="latin">{c}</OrderNo> })}</b>
              <span className="block text-sm text-mut">{formatDay(o.at, locale)}</span>
            </span>
            <span className="flex flex-none items-center gap-1.5 text-sm font-bold">
              {t('continueOrder')}
              <Forward />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
