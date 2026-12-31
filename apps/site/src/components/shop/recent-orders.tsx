'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { formatDay } from '@/lib/dates';
import { recentOrders, savedOrdersScript, type RecentOrder } from '@/lib/recent-orders';
import { useMounted } from '@/lib/use-mounted';
import { InlineScript } from '@/components/layout/inline-script';
import { OrderNo } from './order-no';

const boxClass = (more: string) => `card divide-y divide-line py-1! ${more}`;

const rowClass = 'flex min-h-11 items-center gap-3 py-3 hover:text-red-tx';

function Row({ order, last }: { order: Pick<RecentOrder, 'number' | 'at'>; last: boolean }) {
  const t = useTranslations('track');
  const locale = useLocale() as Locale;
  return (
    <>
      <Icon name="receipt" className="text-xl text-red-tx" />
      <span className="min-w-0 flex-1">
        <b>{t.rich(last ? 'lastOrder' : 'earlierOrder', { number: order.number, n: (c) => <OrderNo className="latin">{c}</OrderNo> })}</b>
        <span className="block text-sm text-mut">{formatDay(order.at, locale)}</span>
      </span>
      <span className="flex flex-none items-center gap-1.5 text-sm font-bold">
        {t('continueOrder')}
        <Forward />
      </span>
    </>
  );
}

/** The script writes the real number over it: a row of it could take a second line where the real one does not. */
const SAMPLE = { number: 'SF-0000000', at: '2026-12-31T12:00:00.000Z' };

/**
 * The place of the list in a ready-made page, which cannot know what this device holds: unseen rows of the same make, and a
 * script that opens as many as there are orders before the first paint. Without it the form below fell 161 px at each refresh.
 */
function Place({ most, className }: { most: number; className: string }) {
  return (
    <>
      <ul className={`${boxClass(className)} invisible`} aria-hidden="true" inert hidden suppressHydrationWarning>
        {Array.from({ length: most }, (_, i) => <li key={i} hidden suppressHydrationWarning><span className={rowClass}><Row order={SAMPLE} last={i === 0} /></span></li>)}
      </ul>
      <InlineScript code={savedOrdersScript(most)} />
    </>
  );
}

/** "Your last order SF-…, continue": the orders placed on this device. One a guest placed here opens at once; any other asks for its phone. */
export function RecentOrders({ most, className = '' }: { most: number; className?: string }) {
  const mounted = useMounted();
  if (!mounted) return <Place most={most} className={className} />;
  const orders = recentOrders().slice(0, most);
  if (orders.length === 0) return null;
  return (
    <ul className={boxClass(className)} data-testid="recent-orders">
      {orders.map((o, i) => <li key={o.number}><Link href={`/order/${o.number}`} className={rowClass}><Row order={o} last={i === 0} /></Link></li>)}
    </ul>
  );
}
