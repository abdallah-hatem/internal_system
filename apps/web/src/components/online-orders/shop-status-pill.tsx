'use client';

import type { ShopOrderStatus } from '@/shared-contract/shop';
import { useCodeLabel } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * A rider's order status, in words and in the tone of what it asks of the
 * office: amber where a partner has to act (a proof to check, a call to make),
 * cobalt while it waits on the buyer or the courier, emerald once the money is
 * in or the parcel delivered, rose where it ended badly, muted when it lapsed.
 */
const TONE: Record<ShopOrderStatus, string> = {
  PAYMENT_SUBMITTED: 'bg-warning/15 text-warning',
  AWAITING_CONFIRMATION: 'bg-warning/15 text-warning',
  AWAITING_PAYMENT: 'bg-info/12 text-info',
  PAID: 'bg-success/12 text-success',
  CONFIRMED: 'bg-success/12 text-success',
  SHIPPED: 'bg-info/12 text-info',
  DELIVERED: 'bg-success/12 text-success',
  RETURNED: 'bg-destructive/12 text-destructive',
  CANCELLED: 'bg-destructive/12 text-destructive',
  EXPIRED: 'bg-muted text-muted-foreground',
};

export function ShopStatusPill({ status, className }: { status: ShopOrderStatus; className?: string }) {
  const codeLabel = useCodeLabel();
  return (
    <span
      data-testid="shop-status"
      data-status={status}
      className={cn(
        'inline-flex max-w-full items-center truncate whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
        TONE[status],
        className,
      )}
    >
      {codeLabel('shopOrderStatus', status)}
    </span>
  );
}
