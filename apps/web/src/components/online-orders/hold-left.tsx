'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { Hourglass } from '@/components/ui/icons';
import { holdState } from '@/lib/shop-orders';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

/** The clock, read again every 15 seconds while something on screen counts down a 20-minute hold. */
export function useMinuteClock() {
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
  compact = false,
}: {
  order: Pick<OfficeShopOrder, 'status' | 'holdExpiresAt' | 'paymentMethod'>;
  withLabel?: boolean;
  /**
   * A table cell: one line, the short words ("No longer held") with the whole
   * sentence on hover. The sentence ran past the column's edge, cut without an
   * ellipsis (UI audit 2026-12-17, 21).
   */
  compact?: boolean;
}) {
  const t = useTranslations('onlineOrders');
  const { formatNumber } = useNumberFormat();
  const now = useMinuteClock();
  const hold = holdState(order, now);
  if (hold.kind === 'none') return withLabel ? null : <span className="text-muted-foreground">—</span>;
  const full =
    hold.kind === 'left'
      ? t('holdLeft', { minutes: formatNumber(hold.minutes) })
      : hold.kind === 'released'
        ? t('holdReleased')
        : t('holdExpired');
  const text = compact && hold.kind === 'released' ? t('holdReleasedShort') : full;
  return (
    <span
      data-testid="hold-left"
      data-hold={hold.kind}
      title={compact ? full : undefined}
      className={cn(
        'items-center gap-1 tabular-nums',
        compact ? 'flex max-w-full truncate' : 'inline-flex',
        // The sentence may wrap where it has room (a phone's card); nothing else does.
        (compact || hold.kind !== 'released') && 'whitespace-nowrap',
        hold.kind === 'released' && 'text-warning',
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
