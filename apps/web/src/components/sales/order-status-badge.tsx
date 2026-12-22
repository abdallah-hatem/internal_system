'use client';

import { useTranslations } from 'next-intl';
import { useCodeLabel } from '@/lib/labels';
import { samplesUnits } from '@/lib/samples';

const STATUS_COLORS: Record<string, string> = {
  DRAFT: 'bg-muted text-muted-foreground',
  CONFIRMED: 'bg-info/12 text-info',
  PARTIALLY_PAID: 'bg-warning/15 text-warning',
  PAID: 'bg-success/12 text-success',
  CANCELLED: 'bg-destructive/12 text-destructive',
  RETURNED: 'bg-stock/14 text-stock',
  // Samples at a shop (§4): amber, "not a sale yet".
  SAMPLES: 'bg-warning/15 text-warning',
  SAMPLES_RETURNED: 'bg-muted text-muted-foreground',
  SAMPLES_WRITTEN_OFF: 'bg-destructive/12 text-destructive',
  // Every unit went into other sales (§4, owner 2026-10-27).
  SAMPLES_BOUGHT: 'bg-muted text-muted-foreground',
};

/** An order's status, in the Sales list and in the order pop-up. Samples still at the shop read "Samples · N units" (§4). */
export function OrderStatusBadge({ status, order }: { status: string; order?: Parameters<typeof samplesUnits>[0] }) {
  const tsm = useTranslations('sales.samples');
  const codeLabel = useCodeLabel();
  const out = status === 'SAMPLES' && order ? tsm('badge', { units: samplesUnits(order) }) : null;
  return (
    <span
      data-testid={status === 'SAMPLES' ? 'samples-badge' : undefined}
      title={out ?? undefined}
      className={`inline-flex max-w-full items-center truncate whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[status] ?? 'bg-muted text-muted-foreground'}`}
    >
      {out ?? codeLabel('orderStatus', status)}
    </span>
  );
}
