'use client';

import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';
import type { IconComponent } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { statIconTone, statLabelFace, type StatTone } from '@/components/ui/stat-head';
import { cn } from '@/lib/utils';
import { TileFigure } from './stat-tile';

const ROW = 'block border-t border-border py-3';

/**
 * One figure as a row (dashboard option B): its icon and label, the figure at
 * the end, and any detail on its own line beneath. A figure too long to share
 * the line with its label drops under it whole rather than cutting either.
 */
export function FigureRow({
  testId,
  label,
  value,
  icon: Icon,
  tone,
  href,
  sub,
}: {
  testId: string;
  label: string;
  value: string | number;
  icon: IconComponent;
  tone: StatTone;
  /** Null when this role cannot open the list. */
  href: string | null;
  sub?: ReactNode;
}) {
  const ar = useLocale() === 'ar';
  const body = (
    <>
      <span className="flex flex-wrap items-center justify-between gap-x-3">
        <span data-testid="stat-label" className="flex min-h-7 min-w-0 max-w-full items-center gap-2">
          <span
            data-testid="tile-icon"
            data-tone={tone}
            aria-hidden="true"
            className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-full', statIconTone(tone))}
          >
            <Icon className="size-4" />
          </span>
          <span data-slot="stat-label-text" className={cn('min-w-0 truncate font-bold leading-5 text-muted-foreground', statLabelFace(ar))}>
            {label}
          </span>
        </span>
        <span
          data-testid="stat-figure"
          className="ms-auto flex h-7 items-center whitespace-nowrap font-display text-[22px] font-extrabold leading-7 tabular-nums text-card-foreground"
        >
          <TileFigure value={value} />
        </span>
      </span>
      {sub && (
        <span data-testid="stat-sub" className="mt-0.5 block text-end text-xs leading-4 text-muted-foreground">
          {sub}
        </span>
      )}
    </>
  );

  if (!href) {
    return (
      <div data-testid={testId} data-tone={tone} className={ROW}>
        {body}
      </div>
    );
  }
  return (
    <Link
      href={href}
      data-testid={testId}
      data-tone={tone}
      className={cn(
        ROW,
        'cursor-pointer touch-manipulation transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
      )}
    >
      {body}
    </Link>
  );
}

/** A figure row that has not arrived: same lines, same heights. */
export function FigureRowSkeleton({ sub = false }: { sub?: boolean }) {
  return (
    <div data-testid="skeleton-row" className={ROW}>
      <div className="flex h-7 items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Skeleton className="size-7 shrink-0 rounded-full" />
          <Skeleton className="h-3 w-20 rounded" />
        </div>
        <Skeleton className="h-5 w-28 rounded" />
      </div>
      {sub && <SkeletonText size="xs" lineClassName="mt-0.5 justify-end" className="w-32" />}
    </div>
  );
}
