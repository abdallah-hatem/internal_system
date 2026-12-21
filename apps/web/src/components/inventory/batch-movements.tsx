'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useCodeLabel } from '@/lib/labels';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { viewPath } from '@/lib/page-views';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Clock,
  Inbox,
  ShoppingCart,
  Store,
  Undo2,
  type IconComponent,
} from '@/components/ui/icons';

/**
 * One batch's stock movements as a ledger with a running balance (owner
 * 2026-12-17, option B). Shared by the product page and the inventory page:
 * the same table, written once.
 *
 * Each row: what happened (an icon chip in the movement's colour and its short
 * name), the signed quantity, the units **left after** it, who it went to or
 * came back from, the price per unit, the record it came from by the number a
 * person knows it by (ORD-…, RET-…, PO-…) as a link that opens it, and when.
 *
 * "Left after" is worked out here: the sum of every `qtyDelta` from the oldest
 * movement up to that one. The footer checks the last figure against what the
 * batch itself says is left. When they differ, it says so plainly — that is
 * stored data the business could not have produced (CLAUDE.md §7), and the
 * owner must see it rather than a ledger that quietly does not add up.
 *
 * Nothing wraps: every cell is one line, and the table scrolls sideways inside
 * its own frame on a narrow screen.
 */

export interface BatchMovement {
  id: string;
  movementType: string;
  qtyDelta: number | string;
  occurredAt: string;
  referenceType?: string | null;
  referenceId?: string | null;
  /** The record by its own number, and what to open (GET /inventory/batches/:id/movements). */
  reference?: { number: string; saleOrderId?: string; purchaseOrderId?: string } | null;
  /** The order's customer; null for the walk-in record, a receipt, a transfer. */
  customerName?: string | null;
  /** The shared walk-in record: said as "Walk-in", never by its stored name. */
  walkIn?: boolean;
  branchName?: string | null;
  /** Per unit, in `currency`. Null: nothing to show ("—"). */
  unitPrice?: string | null;
  priceKind?: 'sale' | 'refund' | 'cost' | null;
  currency?: string | null;
}

/** Where a movement's record opens: a sale order's popup, or a purchase order's. */
export function referenceHref(ref: BatchMovement['reference']): string | null {
  if (!ref) return null;
  if (ref.saleOrderId) return `/sales?order=${encodeURIComponent(ref.saleOrderId)}`;
  if (ref.purchaseOrderId) return viewPath('purchases', { open: ref.purchaseOrderId });
  return null;
}

/**
 * How many movements a batch shows before "All N movements": a batch sold
 * piece by piece has 20 (UI re-check P7). The running balance is worked out
 * over all of them either way.
 */
export const FIRST_MOVEMENTS = 10;

/** Quantities are summed as decimals; 0.1 + 0.2 must still equal 0.3. */
const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Newest first, each with the units left after it. A stable sort on the time,
 * so two movements at the same moment keep the order the API gave them
 * (newest first), and the sum runs from the far end.
 */
export function withRunningBalance(movements: readonly BatchMovement[]) {
  const ordered = movements
    .map((m, i) => ({ m, i, at: Date.parse(m.occurredAt) || 0 }))
    .sort((a, b) => b.at - a.at || a.i - b.i)
    .map(({ m }) => m);
  const after = new Array<number>(ordered.length);
  let run = 0;
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    run = round(run + (Number(ordered[i].qtyDelta) || 0));
    after[i] = run;
  }
  let totalIn = 0;
  let totalOut = 0;
  for (const m of ordered) {
    const q = Number(m.qtyDelta) || 0;
    if (q > 0) totalIn = round(totalIn + q);
    else totalOut = round(totalOut - q);
  }
  return { rows: ordered.map((m, i) => ({ m, after: after[i] })), totalIn, totalOut, final: run };
}

type Tone = 'in' | 'out' | 'sample' | 'damage' | 'hold';

const CHIP: Record<Tone, string> = {
  in: 'bg-chip-success',
  out: 'bg-chip-destructive',
  sample: 'bg-chip-stock',
  damage: 'bg-chip-warning',
  hold: 'bg-chip-info',
};

const OUT_OF_THE_ORDINARY = new Set(['ADJUSTMENT', 'WRITE_OFF']);

/** The movement's colour and icon: what it did to the shelf. */
function kindOf(mov: BatchMovement): { tone: Tone; icon: IconComponent } {
  const q = Number(mov.qtyDelta) || 0;
  if (mov.referenceType === 'STOCK_DAMAGE') return q < 0 ? { tone: 'damage', icon: AlertTriangle } : { tone: 'in', icon: Undo2 };
  if (OUT_OF_THE_ORDINARY.has(mov.movementType)) return { tone: 'damage', icon: AlertTriangle };
  switch (mov.movementType) {
    case 'RECEIVE':
    case 'PURCHASE_RECEIPT':
      return { tone: 'in', icon: Inbox };
    case 'RETURN':
      return { tone: 'in', icon: Undo2 };
    case 'TRANSFER_IN':
      return { tone: 'in', icon: ArrowLeftRight };
    case 'TRANSFER_OUT':
      return { tone: 'out', icon: ArrowLeftRight };
    case 'SALE':
    case 'SALE_ALLOCATION':
      return { tone: 'out', icon: ShoppingCart };
    case 'SAMPLE_OUT':
      return { tone: 'sample', icon: Store };
    case 'SAMPLE_BACK':
      return { tone: 'in', icon: Store };
    case 'RESERVE':
    case 'RELEASE':
      return { tone: 'hold', icon: Clock };
    default:
      return q < 0 ? { tone: 'out', icon: ShoppingCart } : { tone: 'in', icon: Inbox };
  }
}

/** Every cell: one line, never cut. */
const CELL = 'whitespace-nowrap px-3 py-2.5 first:ps-4 last:pe-4';

/**
 * White in both themes, for what sits on a solid chip or the obsidian header:
 * the chips are `--apex-chip-*`, the same mid-tones in both themes. Not
 * `destructive-foreground`, which is dark ink in dark mode (it pairs with the
 * light rose destructive fill there).
 */
const ON_SOLID = 'text-white';

/**
 * The header row: the sidebar's obsidian in light; in dark, the canvas, a
 * shade deeper than the graphite card so the row still reads as a band.
 */
const OBSIDIAN = 'bg-[var(--apex-sidebar)] dark:bg-[var(--apex-canvas)]';

function useMovementParts() {
  const t = useTranslations('inventory');
  const td = useTranslations('damages');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();

  const signed = (q: number) => `${q > 0 ? '+' : q < 0 ? '−' : ''}${formatNumber(Math.abs(q))}`;

  /** The short name: "Sold", "Sample out", "Moved in" — the long one is the chip's title. */
  const label = (mov: BatchMovement) => {
    if (mov.referenceType === 'STOCK_DAMAGE') return td(Number(mov.qtyDelta) < 0 ? 'movementMarked' : 'movementUndone');
    return codeLabel('movementShort', mov.movementType);
  };

  const movement = (mov: BatchMovement) => {
    const { tone, icon: Icon } = kindOf(mov);
    const long = mov.referenceType === 'STOCK_DAMAGE' ? undefined : codeLabel('movementType', mov.movementType);
    return (
      <span data-testid="movement-kind" data-tone={tone} className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-md', ON_SOLID, CHIP[tone])}
        >
          <Icon className="size-3.5" />
        </span>
        <span data-testid="movement-label" title={long !== label(mov) ? long : undefined} className="font-bold text-foreground">
          {label(mov)}
        </span>
      </span>
    );
  };

  const qty = (mov: BatchMovement) => {
    const q = Number(mov.qtyDelta) || 0;
    return (
      <bdi
        dir="ltr"
        data-testid="movement-qty"
        className={cn('font-extrabold tabular-nums', q > 0 ? 'text-success' : q < 0 ? 'text-destructive' : 'text-muted-foreground')}
      >
        {signed(q)}
      </bdi>
    );
  };

  /** The running figure, as a small tinted box; rose when it went below zero. */
  const leftAfter = (n: number, testId = 'movement-left-after', onTint = false) => (
    <span
      data-testid={testId}
      data-negative={n < 0 ? 'true' : undefined}
      className={cn(
        'inline-block min-w-9 rounded-md px-1.5 py-0.5 text-center font-extrabold tabular-nums',
        n < 0 ? 'bg-destructive/10 text-destructive' : onTint ? 'bg-card text-foreground' : 'bg-muted text-foreground',
      )}
    >
      <bdi dir="ltr">{n < 0 ? signed(n) : formatNumber(n)}</bdi>
    </span>
  );

  const customerText = (mov: BatchMovement) => (mov.walkIn ? t('movementWalkIn') : (mov.customerName ?? null));

  /** The name, then "· branch" muted; each a direction box of its own. */
  const who = (mov: BatchMovement) => {
    const name = customerText(mov);
    if (!name) return <span className="text-muted-foreground">—</span>;
    // One line, cut at 14rem with the whole of it on hover: a long shop name
    // ("Al-Mansoura Motorcycle Spare Parts Trading and Distribution Company")
    // otherwise widened the table past its card at 1440 and pushed Date out of
    // sight (TC-COL-04.10).
    return (
      <span
        data-testid="movement-customer"
        title={mov.branchName ? `${name} · ${mov.branchName}` : name}
        className="inline-block max-w-[14rem] truncate align-bottom"
      >
        {mov.walkIn ? (
          <span data-testid="movement-customer-name" className="font-semibold text-foreground">
            {name}
          </span>
        ) : (
          <LatinText className="font-semibold text-foreground">
            <span data-testid="movement-customer-name">{name}</span>
          </LatinText>
        )}
        {mov.branchName && (
          <span className="text-muted-foreground">
            {' · '}
            <span data-testid="movement-branch">
              <LatinText>{mov.branchName}</LatinText>
            </span>
          </span>
        )}
      </span>
    );
  };

  const price = (mov: BatchMovement) => {
    if (!mov.unitPrice || !mov.priceKind) {
      return (
        <span data-testid="movement-price" className="text-muted-foreground">
          —
        </span>
      );
    }
    return (
      <span data-testid="movement-price" data-kind={mov.priceKind}>
        <Money
          value={mov.unitPrice}
          currency={mov.currency ?? undefined}
          className={mov.priceKind === 'cost' ? 'text-muted-foreground' : 'font-semibold text-foreground'}
        />
        {mov.priceKind === 'cost' && (
          <>
            {' '}
            <span data-testid="movement-cost-label" title={t('movementCostHint')} className="text-xs text-muted-foreground">
              {t('movementCost')}
            </span>
          </>
        )}
      </span>
    );
  };

  /** The record's number as a link that opens it; without one, the record's kind in words. */
  const record = (mov: BatchMovement) => {
    const href = referenceHref(mov.reference);
    const kind = mov.referenceType ? codeLabel('referenceType', mov.referenceType) : null;
    if (mov.reference && href) {
      return (
        // A 35px target around a 15px line (P6): the padding is given back by
        // the negative margin, so the row does not grow.
        <Link
          href={href}
          title={kind ?? undefined}
          data-testid="movement-reference"
          className="-my-2.5 inline-block py-2.5 font-mono text-xs font-semibold text-primary hover:underline"
        >
          <bdi dir="ltr">{mov.reference.number}</bdi>
        </Link>
      );
    }
    if (mov.reference) {
      return (
        <span data-testid="movement-record" title={kind ?? undefined} className="font-mono text-xs font-semibold text-muted-foreground">
          <bdi dir="ltr">{mov.reference.number}</bdi>
        </span>
      );
    }
    if (kind) {
      return (
        <span data-testid="movement-record" className="font-semibold text-muted-foreground">
          {kind}
        </span>
      );
    }
    return <span className="text-muted-foreground">—</span>;
  };

  const date = (mov: BatchMovement) => (
    <span data-testid="movement-date" className="text-muted-foreground">
      {formatDate(mov.occurredAt, { includeTime: true })}
    </span>
  );

  return { t, formatNumber, signed, movement, qty, leftAfter, who, price, record, date };
}

/** The obsidian header row, in the display face (Cairo, normal case, in Arabic). */
function Head() {
  const t = useTranslations('inventory');
  const ar = useLocale() === 'ar';
  const th = cn(
    'whitespace-nowrap px-3 py-2 text-start font-bold first:ps-4 last:pe-4',
    OBSIDIAN,
    ON_SOLID,
    ar ? 'font-sans text-[13px]' : 'font-display text-[13px] uppercase tracking-[0.06em]',
  );
  const end = 'text-end';
  return (
    <thead>
      <tr>
        <th scope="col" className={th}>{t('movementColumn')}</th>
        <th scope="col" className={cn(th, end)}>{t('movementQty')}</th>
        <th scope="col" className={cn(th, end)} title={t('movementLeftAfterHint')}>{t('movementLeftAfter')}</th>
        <th scope="col" className={th}>{t('movementWho')}</th>
        <th scope="col" className={cn(th, end)} title={t('movementPriceHint')}>{t('movementUnitPrice')}</th>
        <th scope="col" className={th}>{t('movementRecord')}</th>
        <th scope="col" className={cn(th, end)}>{t('movementDate')}</th>
      </tr>
    </thead>
  );
}

/** Whether the movements add up to what the batch says is left. */
function useCheck(final: number, remaining: number | string | null | undefined) {
  const has = remaining !== undefined && remaining !== null && remaining !== '' && Number.isFinite(Number(remaining));
  const batch = has ? round(Number(remaining)) : null;
  return { batch, matches: batch === null ? null : batch === final };
}

/** The footer's verdict: "Matches the batch: N left ✓", or what does not add up. */
function Verdict({
  final,
  batch,
  matches,
  testId = 'movements-check-result',
}: {
  final: number;
  batch: number | null;
  matches: boolean | null;
  testId?: string;
}) {
  const t = useTranslations('inventory');
  const { formatNumber } = useNumberFormat();
  if (matches === null || batch === null) return null;
  const num = (n: number) => <bdi dir="ltr" className="tabular-nums">{formatNumber(n)}</bdi>;
  if (matches) {
    return (
      <span data-testid={testId} data-matches="true" className="inline-flex items-center gap-1.5 text-success">
        <span>{t.rich('movementCheckMatch', { count: batch, n: () => num(batch) })}</span>
        <Check className="size-3.5 shrink-0" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      role="alert"
      data-testid={testId}
      data-matches="false"
      className="inline-flex items-center gap-1.5 font-bold text-destructive"
    >
      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
      <span>
        {t.rich('movementCheckMismatch', {
          movements: final,
          batch,
          m: () => num(final),
          b: () => num(batch),
        })}
      </span>
    </span>
  );
}

function SkeletonRows() {
  return (
    <SkeletonGroup as="tbody">
      {repeat(2, (i) => (
        <tr key={i} data-testid="skeleton-row">
          <td className={CELL}>
            <span className="flex items-center gap-2">
              <Skeleton className="size-6 rounded-md" />
              <SkeletonText className="w-16" />
            </span>
          </td>
          <td className={CELL}><SkeletonText className="w-8" lineClassName="justify-end" /></td>
          <td className={CELL}><SkeletonText className="w-9" lineClassName="justify-end" /></td>
          <td className={CELL}><SkeletonText className="w-24" /></td>
          <td className={CELL}><SkeletonText className="w-20" lineClassName="justify-end" /></td>
          <td className={CELL}><SkeletonText size="xs" className="w-24" /></td>
          <td className={CELL}><SkeletonText size="xs" className="w-32" lineClassName="justify-end" /></td>
        </tr>
      ))}
    </SkeletonGroup>
  );
}

/** The frame the table scrolls sideways in. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div data-testid="batch-movements-frame" className="scrollbar-clean overflow-x-auto rounded-lg border border-border bg-card">
      {children}
    </div>
  );
}

export function BatchMovementList({
  movements,
  loading = false,
  remaining,
}: {
  movements: readonly BatchMovement[];
  loading?: boolean;
  /** What the batch itself says is left; the footer checks the movements against it. */
  remaining?: number | string | null;
}) {
  const parts = useMovementParts();
  const { t } = parts;
  const [all, setAll] = useState(false);
  const ledger = useMemo(() => withRunningBalance(movements), [movements]);
  const { batch, matches } = useCheck(ledger.final, remaining);

  if (!loading && movements.length === 0) {
    return (
      <>
        <EmptyState size="compact" icon={null} title={t('noMovementsTitle')} />
        {/* No movements and stock on the batch: nothing explains where it came from. */}
        {matches === false && (
          <p className="mt-2 text-sm">
            <Verdict final={0} batch={batch} matches={false} />
          </p>
        )}
      </>
    );
  }

  const long = !loading && ledger.rows.length > FIRST_MOVEMENTS;
  const shown = long && !all ? ledger.rows.slice(0, FIRST_MOVEMENTS) : ledger.rows;
  const end = 'text-end';

  return (
    <>
      {loading && <LoadingStatus />}
      <Frame>
        <table data-testid="batch-movements" className="w-full border-separate border-spacing-0 text-[13px]">
          <Head />
          {loading ? (
            <SkeletonRows />
          ) : (
            <tbody>
              {shown.map(({ m, after }) => (
                <tr key={m.id} data-testid="batch-movement" className="[&>td]:border-b [&>td]:border-border">
                  <td className={CELL}>{parts.movement(m)}</td>
                  <td className={cn(CELL, end)}>{parts.qty(m)}</td>
                  <td className={cn(CELL, end)}>{parts.leftAfter(after)}</td>
                  <td className={CELL}>{parts.who(m)}</td>
                  <td className={cn(CELL, end, 'tabular-nums')}>{parts.price(m)}</td>
                  <td className={CELL}>{parts.record(m)}</td>
                  <td className={cn(CELL, end)}>{parts.date(m)}</td>
                </tr>
              ))}
            </tbody>
          )}
          {!loading && (
            <tfoot data-testid="movements-check">
              <tr className="[&>*]:bg-muted [&>*]:font-bold">
                <th scope="row" className={cn(CELL, 'text-start')}>
                  {t('movementCheck')}
                </th>
                <td className={cn(CELL, end)} title={t('movementCheckTotalsHint')}>
                  <bdi dir="ltr" data-testid="movements-check-totals" className="tabular-nums">
                    <span className="text-success">+{parts.formatNumber(ledger.totalIn)}</span>
                    <span className="text-muted-foreground"> / </span>
                    <span className="text-destructive">−{parts.formatNumber(ledger.totalOut)}</span>
                  </bdi>
                </td>
                <td className={cn(CELL, end)}>{parts.leftAfter(ledger.final, 'movements-check-final', true)}</td>
                <td className={CELL} colSpan={4}>
                  <Verdict final={ledger.final} batch={batch} matches={matches} />
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </Frame>
      {/* On a phone the table scrolls and the footer's verdict starts off
          screen to the side; a ledger that does not add up must not hide
          there, so it is said again under the table. */}
      {!loading && matches !== null && (
        <p className="mt-2 text-[13px] sm:hidden">
          <Verdict final={ledger.final} batch={batch} matches={matches} testId="movements-check-result-phone" />
        </p>
      )}
      {/* Under the list, where a long one ends: "All N" opens the rest, "Fewer"
          folds it back without scrolling up to the batch's chevron (P7). */}
      {long && (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            data-testid="movements-show-all"
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
            className="min-h-11 px-2 text-sm font-medium text-muted-foreground hover:text-foreground sm:min-h-8"
          >
            {all ? t('movementsShowFewer') : t('movementsShowAll', { count: movements.length })}
          </button>
        </div>
      )}
    </>
  );
}
