import type { IconComponent } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { Money } from '@/components/ui/money';
import { formatAmount, parseDisplayedMoney, useNumberFormat } from '@/lib/numbers';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { Info } from '@/components/ui/icons';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { STAT_BADGE, STAT_CURRENCY, StatHead, StatHeadSkeleton, statFrame, type StatTone, CURRENCY_PX, EM_PER_CHAR } from '@/components/ui/stat-head';
import { useId } from 'react';

export type { StatTone } from '@/components/ui/stat-head';

/**
 * A small pill on a tile. `label` is what is shown; `srLabel` what a screen
 * reader hears instead ("22 units in stock"). A count (a string label, Stock's
 * units) sits beside the title; a worded pill (the cash tiles'
 * "+25,502 profit", owner 2026-11-06) on its own line under the figure.
 * `tone` colours the worded pill: success for a profit, danger for a loss.
 */
export interface StatTileBadge {
  label: React.ReactNode;
  srLabel: string;
  tone?: 'muted' | 'success' | 'danger';
  /**
   * The words `label` shows, as plain text ("+25,502 profit"), for their
   * length: a worded pill steps its type down to fit its line
   * (PHONE_PILL_FONT). Without it the pill keeps its size and wraps instead.
   */
  text?: string;
  /**
   * What the figure is, behind a small (i) right after the pill (owner
   * 2026-11-06, the profit pills). Opens on a tap, not a hover, so a phone
   * can read it too.
   */
  info?: { buttonLabel: string; title: string; body: string };
}

export interface StatTileProps {
  label: string;
  /**
   * The figure. A number, or a formatted string such as "1,234.00 EGP" — either
   * way it is re-rendered through the shared formatters, so a tile shows money
   * exactly as `Money` does everywhere else (number first, Latin digits) and a
   * count with Latin digits. Text that is not a figure is shown as given.
   */
  value: string | number;
  icon: IconComponent;
  /** What the figure means, which colours its top rule and icon (stat-head.tsx). */
  tone: StatTone;
  /** The list behind the figure. Null renders a plain tile (the role cannot open it). */
  href: string | null;
  testId?: string;
  /** A last line under the figure — what it is made of. */
  sub?: React.ReactNode;
  /**
   * A small pill — the Stock tile's units beside the label, the cash tiles' profit
   * under the figure (owner 2026-11-06).
   */
  badge?: StatTileBadge;
  /** `headline` for the dashboard's three lead figures. */
  size?: StatTileSize;
  /** Extra classes for the frame — a grid span, say. */
  className?: string;
}

/**
 * The figure's size at each width, as a variable set on the tile's body, read
 * off the width of the group the tile sits in (an `@container`, the
 * dashboard's TileGroup), not the screen: from 68rem, where the groups go
 * three and four across, a step down, and back up from 76rem. The body is also
 * the container the figure fits itself against (below); set there, the
 * `@[68rem]` steps still read the TileGroup's width, as an element's own
 * container queries look at its ancestors, never at itself.
 */
const FIGURE_SIZE =
  '[--figure:1.75rem] sm:[--figure:2.25rem] @[68rem]:[--figure:2rem] @[76rem]:[--figure:2.375rem]';
/**
 * The dashboard's three headline figures ("Briefing", owner 2026-12-22): one
 * step bigger than a tile, 30px on a phone and 46px once the group is wide.
 * Read off the group's width like FIGURE_SIZE, and still fitted to one line.
 */
const HEADLINE_FIGURE_SIZE = '[--figure:1.875rem] sm:[--figure:2.5rem] @[60rem]:[--figure:2.875rem]';
export type StatTileSize = 'default' | 'headline';
const figureSize = (size: StatTileSize) => (size === 'headline' ? HEADLINE_FIGURE_SIZE : FIGURE_SIZE);
/**
 * The figure's line is as tall as its largest size at that width (line-height
 * 1, "Big number" option F, owner 2026-12-17), so a figure fitted smaller keeps
 * the tile the height its skeleton draws — the skeleton sets the same variable.
 */
const FIGURE_LINE = 'h-[var(--figure)]';


/** Inside the frame: the label's line, the figure, the worded pill's line, the last line. */
const BODY = 'px-3.5 pb-3.5 pt-4 sm:px-4';

/**
 * The worded pill, on its own line under the figure at every width (owner
 * 2026-12-17). It used to sit beside the label from sm up and on a line of its
 * own on a phone only, so the tile had two copies and two heights; under the
 * big figure it has the one place. It may shrink to the tile
 * and wrap its words; only the figure inside it stays whole (useProfitPill).
 * rounded-lg is a full round on one line and still a pill on two.
 */
const WORDED_PILL =
  'inline-flex min-w-0 max-w-full items-center rounded-lg px-1.5 text-[11px] font-medium leading-4 tabular-nums';
/**
 * A worded pill keeps to one line by stepping its type down from 11px as far
 * as its length needs, as the figure does (EM_PER_CHAR): at 320, "+1,234,568
 * profit" in 11px wrapped to two lines and the tile came out 14px taller than
 * its skeleton. Measured 0.47–0.49 of an em a character in the pill's face, en
 * and ar (2026-11-07); 0.55 leaves room. The line is the pill line's width
 * (`cqi`, PILL_LINE) less the (i) and its gap (20px) and the pill's own padding
 * (12px). It stops at 9px: a figure too long even then wraps its words inside
 * the tile, never past it (WORDED_PILL).
 */
const PILL_EM_PER_CHAR = 0.55;
export const PHONE_PILL_FONT = (text: string | undefined) =>
  text
    ? `max(9px, min(11px, calc((100cqi - 32px) / ${(Math.max(text.length, 1) * PILL_EM_PER_CHAR).toFixed(2)})))`
    : undefined;
/** The worded pill's line under the figure; the container its type measures against. */
const PILL_LINE = '@container mt-1.5 flex w-full';
const PILL_TONE: Record<NonNullable<StatTileBadge['tone']>, string> = {
  muted: 'bg-muted text-muted-foreground',
  success: 'bg-success/10 text-success',
  danger: 'bg-destructive/10 text-destructive',
};

/**
 * One dashboard figure, "Big number" (owner 2026-12-17, option F): a plain card
 * with a top rule in the tile's `tone`, the label in the display face with a
 * small round icon in the corner, the figure big with its currency small
 * beside it, then the worded pill and the last line. With an
 * `href` the whole tile is the link, so the target is the full card on a phone
 * rather than a small "view" word.
 */
export function StatTile({ label, value, icon, tone, href, testId, sub, badge, size = 'default', className = '' }: StatTileProps) {
  const figure = <TileFigure value={value} />;
  const { number: figureText, currency } = useFigureText(value);
  const chars = figureText.length;
  // A count ("42") sits beside the title; words ("+25,502 profit") do not fit
  // there at any width and take their own line.
  const worded = badge !== undefined && typeof badge.label !== 'string';
  const ids = useId();
  const labelId = `${ids}-label`;
  const srId = `${ids}-sr`;
  const figureId = `${ids}-figure`;
  const subId = `${ids}-sub`;

  const count = badge && !worded && (
    <span data-testid="stat-badge" data-tone={badge.tone ?? 'muted'} aria-hidden="true" dir="ltr" className={STAT_BADGE}>
      {badge.label}
    </span>
  );
  const pill = badge && worded && (
    <span
      data-testid="stat-badge"
      data-tone={badge.tone ?? 'muted'}
      aria-hidden="true"
      className={`${WORDED_PILL} ${PILL_TONE[badge.tone ?? 'muted']}`}
      style={{ fontSize: PHONE_PILL_FONT(badge.text) }}
      // The length the pill's type is fitted to (jsdom drops `cqi` from style).
      data-fit-chars={badge.text?.length}
    >
      {/* One inline run: as flex items the figure and the word lost the
          space between them ("+308,513profit"). */}
      <span>{badge.label}</span>
    </span>
  );

  const body = (
    <div data-testid="stat-body" className={`@container min-w-0 ${BODY} ${figureSize(size)}`}>
      <StatHead icon={icon} tone={tone} label={label} labelId={labelId} labelTestId="stat-label">
        {count}
        {badge && (
          <span id={srId} className="sr-only">
            {badge.srLabel}
          </span>
        )}
      </StatHead>
        <p
          data-testid="stat-figure"
          id={figureId}
          className={`flex items-end whitespace-nowrap font-display font-extrabold tabular-nums text-card-foreground ${FIGURE_LINE}`}
          style={{
            fontSize: `min(var(--figure), calc((100cqi - ${currency ? CURRENCY_PX : 0}px) / ${(Math.max(chars, 1) * EM_PER_CHAR).toFixed(2)}))`,
            lineHeight: 1,
          }}
        >
          {figure}
        </p>
        {pill && (
          <div data-testid="stat-pill-line" className={PILL_LINE}>
            {badge.info ? (
              <span data-testid="stat-badge-group" className="inline-flex min-w-0 max-w-full items-center gap-1">
                {pill}
                <BadgeInfo info={badge.info} testId="stat-badge-info" />
              </span>
            ) : (
              pill
            )}
          </div>
        )}
        {sub && (
          <div id={subId} data-testid="stat-sub" className="mt-1.5 text-xs font-medium leading-4 text-muted-foreground">
            {sub}
          </div>
        )}
    </div>
  );

  const frame = `${statFrame(tone)} ${className}`;

  if (!href) {
    return (
      <div className={frame} data-testid={testId} data-tone={tone}>
        {body}
      </div>
    );
  }

  const linkClass = 'cursor-pointer touch-manipulation transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.99]';

  if (!badge?.info) {
    return (
      <Link href={href} data-testid={testId} data-tone={tone} className={`${frame} ${linkClass}`}>
        {body}
      </Link>
    );
  }

  // A tile whose pill has an (i) still opens its list, but cannot be one <a>:
  // the (i) is a button, and a button inside a link is invalid and navigates
  // when tapped (2026-11-06). The link is laid over the tile instead (a
  // stretched link): first in the DOM, so Tab reaches the tile before its (i);
  // positioned, so it paints above the text and takes every click; named by
  // the label, figure and last line, as the whole tile was. The (i) sits above
  // it again (`BadgeInfo`, z-10). The frame carries the link's hover, press and
  // focus ring, as the link did when it was the frame.
  const labelledBy = [labelId, srId, figureId, sub ? subId : null].filter(Boolean).join(' ');
  return (
    <div
      data-testid={testId}
      data-tone={tone}
      className={`${frame} transition-colors hover:border-primary/40 has-[>a:active]:scale-[0.99] has-[>a:focus-visible]:ring-2 has-[>a:focus-visible]:ring-primary`}
    >
      <Link
        href={href}
        data-testid="stat-tile-link"
        aria-labelledby={labelledBy}
        className="absolute inset-0 cursor-pointer touch-manipulation rounded-[10px] focus-visible:outline-none"
      />
      {body}
    </div>
  );
}

/**
 * The (i) after a pill. A real button (not a hover tooltip), so a tap on a
 * phone opens it; Radix closes it on Escape and on a click outside. 14px, with
 * a hit area grown past its box so the label row keeps its 16px pill height.
 */
function BadgeInfo({ info, testId }: { info: NonNullable<StatTileBadge['info']>; testId: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId}
          aria-label={info.buttonLabel}
          className="relative z-10 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors after:absolute after:-inset-2.5 after:content-[''] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Info className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent data-testid={`${testId}-panel`} collisionPadding={12} className="w-72 max-w-[calc(100vw-1.5rem)]">
        <PopoverHeader>
          <PopoverTitle>{info.title}</PopoverTitle>
          <PopoverDescription className="text-xs leading-5">{info.body}</PopoverDescription>
        </PopoverHeader>
      </PopoverContent>
    </Popover>
  );
}


/**
 * A tile that has not arrived, traced from `StatTile`: the same frame and top
 * rule, the label's line and the icon's circle (StatHeadSkeleton), the
 * figure's line at its responsive heights (FIGURE_LINE), and the lines a tile
 * carries under it — `badge: 'wide'` the worded pill's line with its (i), `sub`
 * the last line. `badge: true` is a count beside the label (the Stock tile's
 * units).
 */
export function StatTileSkeleton({
  sub = false,
  badge = false,
  size = 'default',
  className = '',
}: {
  sub?: boolean;
  /** `'wide'` for a worded pill ("+25,502 profit"), `true` for a count. */
  badge?: boolean | 'wide';
  size?: StatTileSize;
  className?: string;
}) {
  return (
    <div data-testid="skeleton-row" className={`${statFrame()} ${className}`}>
      <div data-testid="skeleton-body" className={`${BODY} ${figureSize(size)}`}>
        <StatHeadSkeleton badge={badge === true} />
        <SkeletonText size="base" lineClassName={`items-end ${FIGURE_LINE}`} className="h-5 w-28 sm:h-6 sm:w-40" />
        {badge === 'wide' && (
          <div data-testid="skeleton-pill-line" className={PILL_LINE}>
            <span className="inline-flex shrink-0 items-center gap-1">
              <Skeleton data-testid="skeleton-badge" className="h-4 w-20 shrink-0 rounded-full" />
              <Skeleton data-testid="skeleton-badge-info" className="size-4 shrink-0 rounded-full" />
            </span>
          </div>
        )}
        {sub && <SkeletonText size="xs" lineClassName="mt-1.5" className="w-28" />}
      </div>
    </div>
  );
}

/**
 * Callers pass the tile a string they formatted themselves, and in Arabic that
 * string read "EGP 1,234.00" — the bare text sat in an RTL paragraph, so the
 * currency drifted in front of the number, unlike every `Money` on the same
 * screen (finding #38). Reading the figure back and rendering it through the
 * shared pieces fixes every tile without each caller having to.
 */
/**
 * The figure as `TileFigure` draws it, as text — for its length: the number in
 * the big face, and the currency drawn small beside it, if any.
 */
function useFigureText(value: string | number): { number: string; currency: string | null } {
  const { formatNumber, locale } = useNumberFormat();
  const parsed = typeof value === 'number' ? { value, currency: null } : parseDisplayedMoney(value);
  if (!parsed) return { number: String(value), currency: null };
  if (parsed.currency) return { number: formatAmount(parsed.value, locale), currency: parsed.currency };
  const decimals = typeof value === 'string' && /[.\u066b]\d/.test(value);
  return {
    number: formatNumber(parsed.value, decimals ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {}),
    currency: null,
  };
}

/** A figure with its currency small beside it, as every tile and dashboard row draws it. */
export function TileFigure({ value }: { value: string | number }) {
  const { formatNumber } = useNumberFormat();
  const parsed = typeof value === 'number' ? { value, currency: null } : parseDisplayedMoney(value);
  if (!parsed) return <bdi>{value}</bdi>;
  // The currency small and muted beside the big number, through `Money`: the
  // same LTR run and the same words ("222,225.00 EGP") for a screen reader.
  if (parsed.currency) return <Money value={parsed.value} currency={parsed.currency} currencyClassName={STAT_CURRENCY} />;
  const decimals = typeof value === 'string' && /[.\u066b]\d/.test(value);
  return (
    <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>
      {formatNumber(parsed.value, decimals ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {})}
    </span>
  );
}
