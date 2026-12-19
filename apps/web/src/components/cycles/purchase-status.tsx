'use client';

import { CellBadge } from '@/components/ui/data-table';
import { useCodeLabel } from '@/lib/labels';

const STATUS_COLORS: Record<string, string> = {
  DRAFT: 'bg-short-soft text-short',
  SUBMITTED: 'bg-info/15 text-info',
  CONFIRMED: 'bg-info/15 text-info',
  SHIPPED: 'bg-info/15 text-info',
  PARTIAL: 'bg-short-soft text-short',
  RECEIVED: 'bg-success/15 text-success',
  CANCELLED: 'bg-destructive/15 text-destructive',
};

export function PurchaseStatus({ status }: { status: string }) {
  const codeLabel = useCodeLabel();
  return (
    <CellBadge className={STATUS_COLORS[status] ?? 'bg-muted text-muted-foreground'}>
      {codeLabel('poStatus', status)}
    </CellBadge>
  );
}
