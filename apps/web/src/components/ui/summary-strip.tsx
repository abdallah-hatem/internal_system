'use client';

import type { ReactNode } from 'react';
import type { IconComponent } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { LatinText } from '@/components/ui/latin-text';
import { SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { CURRENCY_PX, EM_PER_CHAR, StatHead, StatHeadSkeleton, statFrame, type StatTone } from '@/components/ui/stat-head';

/**
 * One card of a tab's summary: what it is ("No. 1 by profit"), whom it is
 * about (a cycle code, a product, an order number), the figure, and a line
 * under it. Drawn as the dashboard's tiles are (owner 2026-10-22: "all cards
 * need icons like in dashboard"): the top rule and corner icon in the card's
 * `tone`, the label in the display face (owner 2026-12-17, stat-head.tsx). `href` makes the
 * whole card a link; `onClick` a button.
 */
export interface SummaryCard {
  key: string;
  label: string;
  /** The record the card is about — a name or code, isolated for RTL. A count has none. */
  subject?: string;
  icon: IconComponent;
  /** What the figure means, which colours its top rule and icon (stat-head.tsx). */
  tone: StatTone;
  value: ReactNode;
  /**
   * The figure as it reads, without its currency ("22,300.00"), when it may be
   * long: its type then steps down to fit the card on one line, as a
   * dashboard tile's does, rather than being cut ("22,300.0…").
   */
  fit?: { text: string; currency?: boolean };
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
 * new business sees its list and not a row of zeros. On a phone three cards
 * scroll sideways in one row instead of stacking above the list; four counts
 * sit in a 2×2 grid.
 */
export function SummaryStrip({
  cards,
  isLoading = false,
  label,
  testId = 'summary-strip',
  skeletonCount = SUMMARY_MAX,
  skeletonSubject = true,
  max = SUMMARY_MAX,
}: {
  cards: readonly SummaryCard[];
  isLoading?: boolean;
  /** What the strip is, for a screen reader ("Top cycles by profit"). */
  label: string;
  testId?: string;
  skeletonCount?: number;
  /** False (per card, or for all) where a card is a count with no subject line, so the skeleton traces it. */
  skeletonSubject?: boolean | readonly boolean[];
  /**
   * Cards it may show: three, or four for a page whose summary is a row of
   * counts (Online orders: to check, to confirm, to ship, today's sales).
   */
  max?: 3 | 4;
}) {
  const strip = max === 4 ? STRIP_FOUR : STRIP;
  const frame = max === 4 ? FRAME_FOUR : FRAME;
  if (isLoading) {
    return (
      <SkeletonRegion className={strip} testId={`${testId}-skeleton`}>
        {repeat(Math.min(skeletonCount, max), (i) => (
          <SummaryCardSkeleton
            key={i}
            frame={frame}
            subject={typeof skeletonSubject === 'boolean' ? skeletonSubject : (skeletonSubject[i] ?? true)}
          />
        ))}
      </SkeletonRegion>
    );
  }
  if (cards.length === 0) return null;

  return (
    <section aria-label={label} data-testid={testId} className={strip}>
      {cards.slice(0, max).map((card) => (
        <SummaryCardView key={card.key} card={card} frame={frame} sub={max === 4 ? SUB_FOUR : SUB} />
      ))}
    </section>
  );
}

// One row that scrolls on a phone (each card most of the width, snapping),
// a grid from sm up. Logical padding only, so Arabic scrolls from the right.
const STRIP =
  'scrollbar-clean scrollbar-x -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3';
/**
 * Four counts are a KPI row: a 2×2 grid on a phone, as DESIGN.md has it for
 * the phone's KPIs, never a strip with the third card cut at the edge (UI
 * audit 2026-12-17, 22); four across from lg.
 */
const STRIP_FOUR = 'grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4';
const FRAME = 'w-[78%] min-w-0 shrink-0 snap-start text-start sm:w-auto';
// A flex column, so a card that is a button keeps its content at the top when a
// neighbour's two-line sub makes the row taller (a button centres it).
const FRAME_FOUR = 'flex min-w-0 flex-col text-start';
/** In a 2×2 cell the line under the figure gets two lines rather than an ellipsis. */
const SUB = 'truncate text-xs font-medium text-muted-foreground';
const SUB_FOUR = 'line-clamp-2 text-xs font-medium text-muted-foreground';
/** Inside the frame: the label's line, the subject, the figure, the sub. The skeleton reads it too. */
const BODY = '@container flex flex-col gap-1 px-4 pb-3.5 pt-4';
/** The figure, big in the display face as on the dashboard. */
const FIGURE = 'h-8 truncate font-display text-[2rem] font-extrabold leading-none tabular-nums text-card-foreground';
const ACTIVE =
  'cursor-pointer touch-manipulation transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function SummaryCardView({ card, frame, sub }: { card: SummaryCard; frame: string; sub: string }) {
  const fitted = card.fit
    ? {
        fontSize: `min(2rem, calc((100cqi - ${card.fit.currency ? CURRENCY_PX : 0}px) / ${(Math.max(card.fit.text.length, 1) * EM_PER_CHAR).toFixed(2)}))`,
      }
    : undefined;
  const body = (
    <div className={BODY}>
      <StatHead icon={card.icon} tone={card.tone} label={card.label} iconTestId="summary-card-icon" />
      {card.subject && (
          <LatinText truncate className="text-sm font-bold text-card-foreground">
            {card.subject}
          </LatinText>
        )}
      <div
        className={FIGURE}
        style={fitted}
        // The length the type is fitted to (jsdom drops `cqi` from style).
        data-fit-chars={card.fit?.text.length}
      >
        {card.value}
      </div>
      {card.sub && <div className={sub}>{card.sub}</div>}
    </div>
  );
  if (card.href) {
    return (
      <Link href={card.href} data-testid="summary-card" data-tone={card.tone} className={cn(statFrame(card.tone), frame, ACTIVE)}>
        {body}
      </Link>
    );
  }
  if (card.onClick) {
    return (
      <button type="button" data-testid="summary-card" data-tone={card.tone} onClick={card.onClick} className={cn(statFrame(card.tone), frame, ACTIVE)}>
        {body}
      </button>
    );
  }
  return (
    <div data-testid="summary-card" data-tone={card.tone} className={cn(statFrame(card.tone), frame)}>
      {body}
    </div>
  );
}

/**
 * A card that has not arrived, traced from the real one: the label's line and
 * icon, and the subject, figure and sub lines at their sizes (`subject: false` for a count
 * card, which has none).
 */
function SummaryCardSkeleton({ subject = true, frame }: { subject?: boolean; frame: string }) {
  return (
    <div data-testid="summary-card-skeleton" className={cn(statFrame(), frame)}>
      <div className={BODY}>
        <StatHeadSkeleton label="w-24" />
        {subject && <SkeletonText size="sm" className="w-32" />}
        <SkeletonText size="lg" lineClassName="h-8" className="h-6 w-32" />
        <SkeletonText size="xs" className="w-36" />
      </div>
    </div>
  );
}
