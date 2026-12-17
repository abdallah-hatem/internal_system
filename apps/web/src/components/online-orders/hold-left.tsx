'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { Hourglass } from '@/components/ui/icons';
import { holdState } from '@/lib/shop-orders';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

/** The clock, read again every 15 seconds while something on screen counts down a 20-minute hold. */
function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * How long an unpaid or unconfirmed order still holds its units ("12 min"),
 * amber in its last five minutes. Past it: "Hold ran out" for InstaPay, which
 * expires; for a cash order, that its stock is no longer held and confirming
 * re-checks it (§24, GUESS 2026-12-17). "—" for an order not on a clock.
 */
export function HoldLeft({
  order,
  withLabel = false,
}: {
  order: Pick<OfficeShopOrder, 'status' | 'holdExpiresAt' | 'paymentMethod'>;
  withLabel?: boolean;
}) {
  const t = useTranslations('onlineOrders');
  const { formatNumber } = useNumberFormat();
  const now = useMinuteClock();
  const hold = holdState(order, now);
  if (hold.kind === 'none') return withLabel ? null : <span className="text-muted-foreground">—</span>;
  const text =
    hold.kind === 'left'
      ? t('holdLeft', { minutes: formatNumber(hold.minutes) })
      : hold.kind === 'released'
        ? t('holdReleased')
        : t('holdExpired');
  return (
    <span
      data-testid="hold-left"
      data-hold={hold.kind}
      className={cn(
        'inline-flex items-center gap-1 tabular-nums',
        hold.kind === 'released' ? 'text-warning' : 'whitespace-nowrap',
        hold.kind === 'expired' && 'text-destructive',
        hold.kind === 'left' && (hold.minutes < 5 ? 'font-semibold text-warning' : 'text-foreground'),
      )}
    >
      {withLabel && <Hourglass className="size-4 shrink-0" />}
      {withLabel && <span className="sr-only">{t('detail.hold')}</span>}
      {text}
    </span>
  );
}
