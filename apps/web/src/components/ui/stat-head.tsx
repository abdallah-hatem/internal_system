'use client';

import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';
import type { IconComponent } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * What a stat card's figure means, which picks its colour (owner 2026-12-17):
 *
 *   money, profit   emerald   cash in, revenue, a profit
 *   owed            cobalt    what customers owe us
 *   debt, loss      rose      what we owe, expenses, a loss
 *   stock           violet    what is on the shelf
 *   warning         amber     something that needs a look
 *   cycle           red       importing cycles
 */
export type StatTone = 'money' | 'profit' | 'owed' | 'debt' | 'loss' | 'stock' | 'warning' | 'cycle';

/**
 * Each tone twice: the card's 3px top rule in the tone's solid colour (the
 * same in both themes), and the corner icon in the tone's colour for the
 * canvas (paler in dark, so it reads on the graphite card) on a 12% tint of it.
 */
const TONE: Record<StatTone, { rule: string; icon: string }> = {
  money: { rule: 'border-t-chip-success', icon: 'bg-success/12 text-success' },
  profit: { rule: 'border-t-chip-success', icon: 'bg-success/12 text-success' },
  owed: { rule: 'border-t-chip-info', icon: 'bg-info/12 text-info' },
  debt: { rule: 'border-t-chip-destructive', icon: 'bg-destructive/12 text-destructive' },
  loss: { rule: 'border-t-chip-destructive', icon: 'bg-destructive/12 text-destructive' },
  stock: { rule: 'border-t-chip-stock', icon: 'bg-stock/12 text-stock' },
  warning: { rule: 'border-t-chip-warning', icon: 'bg-warning/12 text-warning' },
  cycle: { rule: 'border-t-chip-primary', icon: 'bg-primary/12 text-primary' },
};

/** The tone's icon colours — its colour on a 12% tint of it — for an icon drawn outside a stat card (the dashboard's rows). */
export const statIconTone = (tone: StatTone): string => TONE[tone].icon;

/** A figure's label: the display face, uppercase and tracked in English; the Arabic face in normal case in Arabic (DESIGN.md). */
export const statLabelFace = (ar: boolean): string =>
  ar ? 'font-sans text-[13px]' : 'font-display text-[13px] uppercase tracking-[0.04em] sm:text-sm sm:tracking-[0.07em]';

/** A figure that can go either way: profit at zero or above, loss below. */
export const signTone = (value: number, up: StatTone = 'profit', down: StatTone = 'loss'): StatTone =>
  value < 0 ? down : up;

/**
 * The frame of a stat card ("Big number", owner 2026-12-17, option F): a plain
 * card with a 3px top rule in its tone. Positioned, for the corner icon. A card
 * and its skeleton both read it.
 */
export const statFrame = (tone?: StatTone) =>
  cn('relative block rounded-[10px] border border-t-[3px] border-border bg-card', tone ? TONE[tone].rule : 'border-t-border');

/**
 * The share of an em one digit, comma or point of the figure takes in Barlow
 * Condensed 800 (the display face): measured 0.46 on "222,225.00" (2026-12-17);
 * 0.48 leaves room for a rounding renderer.
 */
export const EM_PER_CHAR = 0.48;
/**
 * What the small currency beside the figure takes off the line: the space
 * before it at the figure's size and "EGP" in 13px bold — measured 31.5px with
 * a 32px figure (2026-12-17).
 */
export const CURRENCY_PX = 36;

/** The small currency beside a big figure ("222,225.00 EGP"), through `Money`'s `currencyClassName`. */
export const STAT_CURRENCY = 'font-sans text-[13px] font-bold tracking-normal text-muted-foreground';

/** A count beside the label ("137"): a small muted pill. */
export const STAT_BADGE =
  'inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-muted px-1.5 font-sans text-[11px] font-semibold leading-4 tracking-normal normal-case tabular-nums text-muted-foreground';

/**
 * The corner icon: 36px at 10px from the corners on a phone, 38px at 12px
 * from sm up (owner 2026-12-17: "make the icons a bit bigger on cards").
 */
const ICON_BOX =
  'absolute end-2.5 top-2.5 inline-flex size-9 items-center justify-center rounded-full sm:end-3 sm:top-3 sm:size-[38px]';
/**
 * The label's line, kept clear of the corner icon and no further: the icon
 * reaches 46/50px in from the card's edge, the body's padding is 14/16px, and
 * 4px of air — so a long label or a count badge is cut before the icon, never
 * under it. On a phone's half-width card every pixel is a letter of the label.
 * Below it, room down to the icon's foot (50px from the top), so a long figure
 * never runs under the icon either: whatever comes next starts there.
 */
const LABEL_LINE = 'mb-3.5 flex h-5 min-w-0 items-center gap-1.5 pe-9 sm:pe-9.5';

/**
 * The top of a stat card: the label in the display face (Barlow Condensed
 * uppercase in English; in Arabic the Arabic face in normal case, never
 * uppercased or tracked, DESIGN.md), anything that goes beside it (a count
 * badge, a screen reader's words for it), and the small round icon in the
 * card's tone in the top end corner — top right in English, top left in Arabic.
 * One definition for the dashboard tiles, the tab summaries and the product
 * page's stats.
 */
export function StatHead({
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
    <>
      <span data-testid={iconTestId} data-tone={tone} aria-hidden="true" className={cn(ICON_BOX, TONE[tone].icon)}>
        <Icon className="size-5 sm:size-[22px]" />
      </span>
      <p data-testid={labelTestId} className={LABEL_LINE}>
        <span
          id={labelId}
          data-slot="stat-label-text"
          // Cut short on a phone's half-width card ("تنبيهات انخفاض …"), the whole of it a hover or long press away.
          title={typeof label === 'string' ? label : undefined}
          className={cn(
            'min-w-0 truncate font-bold leading-5 text-muted-foreground',
            statLabelFace(ar),
          )}
        >
          {label}
        </span>
        {children}
      </p>
    </>
  );
}

/** The top of a card that has not arrived: the label's line, a count where there is one, the icon's circle. */
export function StatHeadSkeleton({ badge = false, label = 'w-20' }: { badge?: boolean; label?: string }) {
  return (
    <>
      <Skeleton data-testid="skeleton-icon" className={cn(ICON_BOX, 'rounded-full')} />
      <div data-testid="skeleton-label" className={LABEL_LINE}>
        <Skeleton className={cn('h-3 rounded', label)} />
        {badge && <Skeleton data-testid="skeleton-badge" className="h-4 w-7 shrink-0 rounded-full" />}
      </div>
    </>
  );
}
