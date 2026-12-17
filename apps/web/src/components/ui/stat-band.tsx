'use client';

import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';
import type { IconComponent } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * What a stat card's figure means, which picks its chip's colour (owner
 * 2026-12-17, option C "Pit board"):
 *
 *   money, profit   emerald   cash in, revenue, a profit
 *   owed            cobalt    what customers owe us
 *   debt, loss      rose      what we owe, expenses, a loss
 *   stock           violet    what is on the shelf
 *   warning         amber     something that needs a look
 *   cycle           red       importing cycles
 */
export type StatTone = 'money' | 'profit' | 'owed' | 'debt' | 'loss' | 'stock' | 'warning' | 'cycle';

const CHIP: Record<StatTone, string> = {
  money: 'bg-chip-success',
  profit: 'bg-chip-success',
  owed: 'bg-chip-info',
  debt: 'bg-chip-destructive',
  loss: 'bg-chip-destructive',
  stock: 'bg-chip-stock',
  warning: 'bg-chip-warning',
  cycle: 'bg-chip-primary',
};

/** A figure that can go either way: profit at zero or above, loss below. */
export const signTone = (value: number, up: StatTone = 'profit', down: StatTone = 'loss'): StatTone =>
  value < 0 ? down : up;

/**
 * The band's height. A card and its skeleton both read it, so a card that has
 * arrived is as tall as the placeholder it replaces.
 */
const BAND =
  'flex h-11 min-w-0 items-center gap-2 rounded-t-[9px] bg-band px-2.5 text-band-foreground sm:gap-2.5 sm:px-3.5';
const CHIP_BOX = 'inline-flex size-7 shrink-0 items-center justify-center rounded-[7px]';

/**
 * The obsidian header band of a stat card: the icon, white on a solid chip in
 * the card's tone, then the label in the display face. The band is the
 * sidebar's colour in both themes, so the cards and the sidebar read as one
 * cockpit. In Arabic the label is the Arabic face in normal case, never
 * uppercased or tracked (DESIGN.md).
 *
 * `children` go after the label on the same line (a count badge, a screen
 * reader's words for it). `labelId` names the label for `aria-labelledby`.
 */
export function StatBand({
  icon: Icon,
  tone,
  label,
  labelId,
  iconTestId = 'tile-icon',
  labelTestId,
  children,
}: {
  icon: IconComponent;
  tone: StatTone;
  label: ReactNode;
  labelId?: string;
  iconTestId?: string;
  labelTestId?: string;
  children?: ReactNode;
}) {
  const ar = useLocale() === 'ar';
  return (
    <div data-testid="stat-band" className={BAND}>
      <span data-testid={iconTestId} data-tone={tone} aria-hidden="true" className={cn(CHIP_BOX, CHIP[tone])}>
        <Icon className="size-4" />
      </span>
      <p data-testid={labelTestId} className="flex min-w-0 flex-1 items-center gap-1.5">
        <span
          id={labelId}
          data-slot="stat-band-label"
          className={cn(
            'min-w-0 truncate font-bold leading-5',
            ar ? 'font-sans text-[13px] sm:text-sm' : 'font-display text-[13px] uppercase tracking-[0.06em] sm:text-[15px]',
          )}
        >
          {label}
        </span>
        {children}
      </p>
    </div>
  );
}

/** A count on the band ("137"): subtle white on the obsidian. */
export const BAND_BADGE =
  'inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-band-chip px-1.5 text-[11px] font-semibold leading-4 tabular-nums text-band-foreground';

/** The band before its card arrives: the same height, a chip and a label bar on the obsidian. */
export function StatBandSkeleton({ badge = false, label = 'w-20' }: { badge?: boolean; label?: string }) {
  return (
    <div data-testid="skeleton-band" className={BAND}>
      <Skeleton className={cn(CHIP_BOX, 'bg-band-chip')} />
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Skeleton className={cn('h-3 rounded bg-band-chip', label)} />
        {badge && <Skeleton data-testid="skeleton-badge" className="h-4 w-7 shrink-0 rounded-full bg-band-chip" />}
      </div>
    </div>
  );
}
