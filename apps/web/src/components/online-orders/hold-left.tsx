'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { Hourglass } from '@/components/ui/icons';
import { holdMinutesLeft } from '@/lib/shop-orders';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

/** The clock, read again every minute while something on screen counts down. */
function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * How long an unpaid or unconfirmed order still holds its units ("5 h 20 min"),
 * amber in its last two hours; "Hold ran out" once past it; "—" for an order
 * whose units are not on a clock.
 */
export function HoldLeft({
  order,
  withLabel = false,
}: {
  order: Pick<OfficeShopOrder, 'status' | 'holdExpiresAt'>;
  withLabel?: boolean;
}) {
  const t = useTranslations('onlineOrders');
  const { formatNumber } = useNumberFormat();
  const now = useMinuteClock();
  const left = holdMinutesLeft(order, now);
  if (left === null) return withLabel ? null : <span className="text-muted-foreground">—</span>;
  const text =
    left === 0
      ? t('holdExpired')
      : t('holdLeft', { hours: formatNumber(Math.floor(left / 60)), minutes: formatNumber(left % 60) });
  return (
    <span
      data-testid="hold-left"
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap tabular-nums',
        left === 0 ? 'text-destructive' : left < 120 ? 'font-semibold text-warning' : 'text-foreground',
      )}
    >
      {withLabel && <Hourglass className="size-4" />}
      {withLabel && <span className="sr-only">{t('detail.hold')}</span>}
      {text}
    </span>
  );
}
