'use client';

import type { ReactNode } from 'react';
import type { IconComponent } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { LatinText } from '@/components/ui/latin-text';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';

/**
 * One card of a tab's summary: what it is ("No. 1 by profit"), whom it is
 * about (a cycle code, a product, an order number), the figure, and a line
 * under it, with the dashboard tiles' icon badge (owner 2026-10-22: "all
 * cards need icons like in dashboard"). `href` makes the whole card a link;
 * `onClick` a button.
 */
export interface SummaryCard {
  key: string;
  label: string;
  /** The record the card is about — a name or code, isolated for RTL. A count has none. */
  subject?: string;
  icon: IconComponent;
  /** Background class of the icon badge, as on the dashboard. */
  color: string;
  value: ReactNode;
  sub?: ReactNode;
  href?: string;
  onClick?: () => void;
}

/** Most a strip ever shows: "a few simple summary cards" (owner 2026-10-18). */
export const SUMMARY_MAX = 3;

/**
 * A few cards about the tab at its top (owner 2026-10-18: "top-earning cycles
 * on Cycles, top-selling products on Products, the order with the most revenue
 * and the largest order on Sales"). The strip only lays the figures out —
 * every figure comes from the API's analytics definitions, never summed here.
 *
 * Loading draws cards traced from the real ones; no cards draws nothing, so a
 * new business sees its list and not a row of zeros. On a phone the cards
 * scroll sideways in one row instead of stacking above the list.
 */
export function SummaryStrip({
  cards,
  isLoading = false,
  label,
  testId = 'summary-strip',
  skeletonCount = SUMMARY_MAX,
  skeletonSubject = true,
}: {
  cards: readonly SummaryCard[];
  isLoading?: boolean;
  /** What the strip is, for a screen reader ("Top cycles by profit"). */
  label: string;
  testId?: string;
  skeletonCount?: number;
  /** False (per card, or for all) where a card is a count with no subject line, so the skeleton traces it. */
  skeletonSubject?: boolean | readonly boolean[];
}) {
  if (isLoading) {
    return (
      <SkeletonRegion className={STRIP} testId={`${testId}-skeleton`}>
        {repeat(Math.min(skeletonCount, SUMMARY_MAX), (i) => (
          <SummaryCardSkeleton
            key={i}
            subject={typeof skeletonSubject === 'boolean' ? skeletonSubject : (skeletonSubject[i] ?? true)}
          />
        ))}
      </SkeletonRegion>
    );
  }
  if (cards.length === 0) return null;

  return (
    <section aria-label={label} data-testid={testId} className={STRIP}>
      {cards.slice(0, SUMMARY_MAX).map((card) => (
        <SummaryCardView key={card.key} card={card} />
      ))}
    </section>
  );
}

// One row that scrolls on a phone (each card most of the width, snapping),
// a grid from sm up. Logical padding only, so Arabic scrolls from the right.
const STRIP =
  'scrollbar-clean scrollbar-x -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3';
const FRAME =
  'block w-[78%] min-w-0 shrink-0 snap-start rounded-[10px] border border-border bg-card p-4 text-start sm:w-auto sm:p-5';
const ACTIVE =
  'cursor-pointer touch-manipulation transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function SummaryCardView({ card }: { card: SummaryCard }) {
  const Icon = card.icon;
  const body = (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span data-testid="summary-card-icon" className="inline-flex shrink-0 items-center justify-center text-primary" aria-hidden="true">
          <Icon className="size-4 sm:size-5" />
        </span>
        <p className="truncate text-xs font-semibold text-muted-foreground sm:text-sm">{card.label}</p>
      </div>
      {card.subject && (
        <LatinText truncate className="text-sm font-bold text-card-foreground">
          {card.subject}
        </LatinText>
      )}
      <div className="truncate text-2xl font-extrabold tracking-tight tabular-nums text-card-foreground">{card.value}</div>
      {card.sub && <div className="truncate text-xs font-medium text-muted-foreground">{card.sub}</div>}
    </div>
  );
  if (card.href) {
    return (
      <Link href={card.href} data-testid="summary-card" className={cn(FRAME, ACTIVE)}>
        {body}
      </Link>
    );
  }
  if (card.onClick) {
    return (
      <button type="button" data-testid="summary-card" onClick={card.onClick} className={cn(FRAME, ACTIVE)}>
        {body}
      </button>
    );
  }
  return (
    <div data-testid="summary-card" className={FRAME}>
      {body}
    </div>
  );
}

/**
 * A card that has not arrived, traced from the real one: the badge, and the
 * label, subject, figure and sub lines at their sizes (`subject: false` for a
 * count card, which has none).
 */
function SummaryCardSkeleton({ subject = true }: { subject?: boolean }) {
  return (
    <div data-testid="summary-card-skeleton" className={FRAME}>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Skeleton className="size-4 shrink-0 rounded-md sm:size-5" />
          <SkeletonText size="xs" lineClassName="sm:h-5" className="w-24" />
        </div>
        {subject && <SkeletonText size="sm" className="w-32" />}
        <SkeletonText size="lg" lineClassName="h-8" className="w-28" />
        <SkeletonText size="xs" className="w-36" />
      </div>
    </div>
  );
}
