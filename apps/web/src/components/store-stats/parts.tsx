'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { EmptyState } from '@/components/ui/empty-state';
import type { IconComponent } from '@/components/ui/icons';
import { Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** The parts the page is made of: a card with a title, and a ranked list with its figures. */

const CARD = 'min-w-0 rounded-[10px] border border-border bg-card p-4 sm:p-5';

export function Block({
  title,
  hint,
  id,
  testId,
  className,
  children,
  ...rest
}: {
  title: string;
  hint?: string;
  id: string;
  testId?: string;
  className?: string;
  children: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
  return (
    <section aria-labelledby={id} data-testid={testId} className={cn(CARD, 'scroll-mt-4', className)} {...rest}>
      <h2 id={id} tabIndex={-1} className="apex-heading text-xl font-extrabold text-foreground outline-none">
        {title}
      </h2>
      {hint && <p className="mt-0.5 max-w-prose text-sm text-muted-foreground">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** How much of the longest row this one is. The figure is always written beside it, so the bar says nothing alone. */
export function Bar({ part, whole, ghost = 0, quiet = false, className }: { part: number; whole: number; ghost?: number; quiet?: boolean; className?: string }) {
  const width = (n: number) => (whole > 0 ? `${Math.min(100, (n / whole) * 100)}%` : '0%');
  return (
    <span aria-hidden="true" data-testid="bar" className={cn('relative block h-1.5 overflow-hidden rounded-[4px] bg-muted', className)}>
      {ghost > part && <span className="absolute inset-y-0 start-0 bg-primary/20" style={{ width: width(ghost) }} />}
      <span data-slot="bar-fill" className={cn('absolute inset-y-0 start-0 rounded-e-[4px]', quiet ? 'bg-muted-foreground/60' : 'bg-primary')} style={{ width: width(part), minWidth: part > 0 ? 3 : 0 }} />
    </span>
  );
}

export interface RankColumn<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
}

/** Rows shown before "Show all": enough to see what leads, short enough that the next card is near. */
export const TOP = 5;

const columnsStyle = (n: number) => ({ '--figures': n }) as React.CSSProperties;
// Two figures fit beside the name on a phone. More than that, and the name has a line to itself with the figures under
// it, below their titles, until the card is wide enough for one line.
const LINE = {
  two: 'grid grid-cols-[minmax(0,1fr)_repeat(var(--figures),3.75rem)] gap-x-3 @min-[28rem]:grid-cols-[minmax(0,1fr)_repeat(var(--figures),4.25rem)]',
  more: 'grid grid-cols-[repeat(var(--figures),minmax(0,1fr))] gap-x-3 @min-[28rem]:grid-cols-[minmax(0,1fr)_repeat(var(--figures),4.25rem)]',
};
const NAME = { two: 'min-w-0', more: 'col-span-full min-w-0 @min-[28rem]:col-span-1' };
const FIGURE = { two: 'min-w-0 text-end tabular-nums', more: 'min-w-0 tabular-nums @min-[28rem]:text-end' };

export function RankTable<Row>({
  label,
  nameHeader,
  columns,
  rows,
  rowKey,
  name,
  weight,
  icon,
  empty,
  testId,
}: {
  /** What the list is, for a screen reader. */
  label: string;
  nameHeader: string;
  columns: readonly RankColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  name: (row: Row) => ReactNode;
  /** The figure the bar is drawn from. */
  weight: (row: Row) => number;
  icon: IconComponent;
  empty: string;
  testId: string;
}) {
  const t = useTranslations('storeStats');
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return <EmptyState size="compact" icon={icon} title={empty} />;
  const most = Math.max(...rows.map(weight));
  const shown = open ? rows : rows.slice(0, TOP);
  const fit = columns.length > 2 ? 'more' : 'two';
  return (
    <div className="@container" data-testid={testId}>
      <div role="table" aria-label={label} style={columnsStyle(columns.length)}>
        <div role="row" className={cn(LINE[fit], 'border-b border-border pb-2 text-xs font-bold text-muted-foreground')}>
          <span role="columnheader" className={cn(NAME[fit], fit === 'more' && 'sr-only @min-[28rem]:not-sr-only')}>
            {nameHeader}
          </span>
          {columns.map((c) => (
            <span role="columnheader" key={c.key} className={cn(FIGURE[fit], 'truncate')} title={c.header}>
              {c.header}
            </span>
          ))}
        </div>
        {shown.map((row) => (
          <div role="row" key={rowKey(row)} className={cn(LINE[fit], 'items-start gap-y-1.5 border-b border-border py-2.5 text-sm last:border-b-0')}>
            <span role="rowheader" className={NAME[fit]}>
              <span className="block break-words font-medium leading-5 text-card-foreground">{name(row)}</span>
              <Bar quiet part={weight(row)} whole={most} className="mt-1.5" />
            </span>
            {columns.map((c) => (
              <span role="cell" key={c.key} className={cn(FIGURE[fit], 'leading-5 text-card-foreground')}>
                {c.cell(row)}
              </span>
            ))}
          </div>
        ))}
      </div>
      {rows.length > TOP && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-2 min-h-11 w-full cursor-pointer rounded-lg text-sm font-semibold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9"
        >
          {open ? t('fewer') : t('all', { count: rows.length })}
        </button>
      )}
    </div>
  );
}

/** A count and what share of the row it is, the count first. */
export function CountShare({ count, share }: { count: string; share: string }) {
  return (
    <>
      <span className="font-semibold">{count}</span>
      {share && <span className="block text-xs text-muted-foreground">{share}</span>}
    </>
  );
}

export function BlockSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className={CARD}>
      <SkeletonText size="xl" className="w-40" />
      <SkeletonText className="w-64 max-w-full" />
      <div className="mt-4 space-y-4">
        {repeat(rows, (i) => (
          <div key={i}>
            <SkeletonText className="w-1/2" />
            <Skeleton className="mt-1.5 h-1.5 w-full rounded-[4px]" />
          </div>
        ))}
      </div>
    </div>
  );
}
