'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { ChevronDown, Layers } from '@/components/ui/icons';
import { BatchMovementList, type BatchMovement } from '@/components/inventory/batch-movements';

/**
 * Product inventory batches rendered as S&F Apex expandable batch strip cards
 * (Option 1): a 4px stock-health rail (emerald in stock / slate depleted),
 * monospace cycle badge, remaining/received bar, landed unit cost, arrival/
 * check-in dates, and an inline bordered Movements drawer below the open row.
 */

export interface ProductBatch {
  id: string;
  cycleId: string;
  cycle?: { code: string } | null;
  receivedQty: number | string;
  remainingQty: number | string;
  landedUnitCostEgp: number | string;
  /** When the shipment landed. Null until the shipping leg carries a date. */
  arrivedOn?: string | null;
  /** When it was verified into stock — the order FIFO consumes in. */
  receivedAt?: string | null;
}

function useBatchLabels() {
  const t = useTranslations('products');
  const tInv = useTranslations('inventory');
  return {
    cycle: t('cycle'),
    received: t('receivedQty'),
    remaining: t('remainingQty'),
    landedCost: t('landedCost'),
    arrived: tInv('arrived'),
    arrivedHint: tInv('arrivedHint'),
    checkedIn: t('checkedIn'),
    checkedInHint: tInv('receivedHint'),
  };
}

/** The card's heading, shared across the live list, empty state, and skeleton. */
function Heading({ count }: { count?: number }) {
  const t = useTranslations('products');
  const { formatNumber } = useNumberFormat();
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="apex-heading flex items-center gap-2 text-lg text-foreground">
        <Layers className="h-4 w-4 text-primary" />
        <span>{t('inventoryBatches')}</span>
        {count !== undefined && count > 0 && (
          <span className="rounded-full bg-muted px-2.5 py-0.5 font-sans text-xs font-bold normal-case tracking-normal tabular-nums text-muted-foreground">
            {formatNumber(count)}
          </span>
        )}
      </h2>
    </div>
  );
}

export function ProductBatches({ batches }: { batches: readonly ProductBatch[] }) {
  const t = useTranslations('products');
  const tInv = useTranslations('inventory');
  const labels = useBatchLabels();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const [expanded, setExpanded] = useState<string | null>(null);
  const toggle = (id: string) => setExpanded((cur) => (cur === id ? null : id));

  const { data, isLoading } = useQuery({
    queryKey: ['batchMovements', expanded],
    queryFn: () => api.get(`/inventory/batches/${expanded}/movements`).then((r) => r.data.data ?? r.data),
    enabled: !!expanded,
  });
  const movements: BatchMovement[] = Array.isArray(data) ? data : [];

  const arrived = (b: ProductBatch) => (b.arrivedOn ? formatDate(b.arrivedOn) : tInv('notArrivedYet'));

  return (
    <section data-testid="product-batches" className="rounded-xl border border-border bg-card p-5">
      <Heading count={batches.length} />
      {batches.length === 0 ? (
        <EmptyState size="compact" icon={Layers} title={t('noBatchesTitle')} description={t('noBatchesHint')} />
      ) : (
        <ul className="space-y-2.5" data-testid="batch-cards">
          {batches.map((b) => {
            const received = Number(b.receivedQty) || 0;
            const remaining = Number(b.remainingQty) || 0;
            const pct = Math.min(100, Math.round((remaining / Math.max(received, 1)) * 100));
            const inStock = remaining > 0;
            const open = expanded === b.id;

            return (
              <li
                key={b.id}
                data-testid="batch-card"
                data-expanded={open ? 'true' : undefined}
                className={cn(
                  'overflow-hidden rounded-lg border border-border border-s-4 bg-background transition-colors hover:border-y-primary/45 hover:border-e-primary/45',
                  inStock ? 'border-s-success' : 'border-s-muted-foreground/45',
                )}
              >
                <button
                  type="button"
                  aria-expanded={open}
                  aria-label={t('batchMovements', { cycle: b.cycle?.code ?? '—' })}
                  data-testid="batch-toggle"
                  onClick={() => toggle(b.id)}
                  className="grid w-full cursor-pointer grid-cols-2 items-center gap-3.5 px-4 py-3 text-start md:grid-cols-[160px_1.2fr_1fr_1fr_1fr_auto]"
                >
                  <div className="min-w-0">
                    <span
                      className="inline-block max-w-full truncate rounded-md border border-border bg-card px-2 py-1 font-mono text-xs font-semibold text-foreground"
                      title={b.cycle?.code ?? undefined}
                    >
                      <bdi dir="ltr">{b.cycle?.code ?? '—'}</bdi>
                    </span>
                  </div>

                  <div>
                    <span className="block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal">
                      {labels.remaining}
                    </span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'text-sm font-extrabold tabular-nums',
                          inStock ? 'text-success' : 'text-muted-foreground',
                        )}
                      >
                        <bdi dir="ltr">
                          {formatNumber(remaining)} / {formatNumber(received)}
                        </bdi>
                      </span>
                      <span
                        className="inline-block h-1.5 w-[76px] shrink-0 overflow-hidden rounded-full bg-border"
                        aria-hidden="true"
                      >
                        <span
                          className={cn(
                            'block h-full rounded-full',
                            inStock ? 'bg-success' : 'bg-muted-foreground/35',
                          )}
                          style={{ width: `${inStock ? Math.max(8, pct) : 0}%` }}
                        />
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className="block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal">
                      {labels.landedCost}
                    </span>
                    <span className="mt-0.5 block text-sm font-extrabold tabular-nums text-foreground">
                      <Money value={b.landedUnitCostEgp} />
                    </span>
                  </div>

                  <div>
                    <span
                      title={labels.arrivedHint}
                      className="block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal"
                    >
                      {labels.arrived}
                    </span>
                    <span className="mt-0.5 block text-[13px] font-semibold text-muted-foreground">
                      {arrived(b)}
                    </span>
                  </div>

                  <div>
                    <span
                      title={labels.checkedInHint}
                      className="block text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal"
                    >
                      {labels.checkedIn}
                    </span>
                    <span className="mt-0.5 block text-[13px] font-semibold text-muted-foreground">
                      {formatDate(b.receivedAt)}
                    </span>
                  </div>

                  <span
                    className={cn(
                      'inline-flex size-7 shrink-0 items-center justify-center justify-self-end rounded-md border bg-card transition-colors',
                      open ? 'border-primary text-primary' : 'border-border text-muted-foreground',
                    )}
                  >
                    <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />
                  </span>
                </button>

                {open && (
                  <div
                    data-testid="batch-card-movements"
                    className="border-t border-border bg-card px-4 pb-4 pt-3"
                  >
                    <div className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground rtl:normal-case rtl:tracking-normal">
                      {tInv('movements')}
                      {!isLoading && movements.length > 0 ? ` (${formatNumber(movements.length)})` : ''}
                    </div>
                    <BatchMovementList movements={movements} loading={isLoading} remaining={b.remainingQty} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Loading skeleton matching the expandable batch strip cards. */
export function ProductBatchesSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <Heading />
      <SkeletonGroup as="ul" className="space-y-2.5">
        {repeat(2, (i) => (
          <li
            key={i}
            className="grid grid-cols-2 items-center gap-3.5 rounded-lg border border-border border-s-4 border-s-border bg-background px-4 py-3 md:grid-cols-[160px_1.2fr_1fr_1fr_1fr_auto]"
          >
            <div>
              <Skeleton className="h-6 w-28 rounded-md" />
            </div>
            <div className="space-y-1.5">
              <SkeletonText size="xs" className="w-16" />
              <div className="flex items-center gap-2">
                <SkeletonText className="w-14" />
                <Skeleton className="h-1.5 w-[76px] rounded-full" />
              </div>
            </div>
            <div className="space-y-1.5">
              <SkeletonText size="xs" className="w-20" />
              <SkeletonText className="w-20" />
            </div>
            <div className="space-y-1.5">
              <SkeletonText size="xs" className="w-14" />
              <SkeletonText className="w-20" />
            </div>
            <div className="space-y-1.5">
              <SkeletonText size="xs" className="w-16" />
              <SkeletonText className="w-20" />
            </div>
            <div className="flex justify-end">
              <Skeleton className="size-7 rounded-md" />
            </div>
          </li>
        ))}
      </SkeletonGroup>
    </div>
  );
}
