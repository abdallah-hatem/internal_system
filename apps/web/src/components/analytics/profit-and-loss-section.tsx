'use client';

import { useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { intlFor, useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { Dialog } from '@/components/ui/dialog';
import { weeksOfDays, type PnlWeek } from './pnl-weeks';
import { PnlBreakdown } from './pnl-breakdown';
import { useExchangeWords } from '@/components/lenders/exchange-result';
import { DateRangeFilter, type DayRange } from '@/components/ui/date-range-filter';
import { SkeletonRegion, SkeletonText, Skeleton, repeat } from '@/components/ui/skeleton';

/**
 * Profit and loss at the top of Analytics (owner 2026-10-18: "a proper place
 * to see total net profit, with time, and with expenses and sales as summary,
 * not details"). Redesigned 2026-12-01 as "Where the money went" (owner picked
 * option A of three mockups, BUSINESS_LOGIC §9 "Profit and loss"): the net
 * profit as one large line, a waterfall from sales down to net profit, and
 * under it the largest expenses beside a strip of the period's days, weeks or
 * months.
 *
 * Every figure is the API's (`GET /analytics/profit-and-loss`), which is the
 * dashboard's own computation cut to the period and to its buckets — nothing
 * is added up here, so the screen cannot disagree with the dashboard
 * (CLAUDE.md rule 11). The bars' positions are drawn from those figures; no
 * figure shown is computed. The period lives in the address (`?period=`,
 * `?from=&to=`), so a refresh or Back keeps it.
 */

export type Granularity = 'day' | 'week' | 'month';

/** One bucket of the period: a day, a Saturday–Friday week or a month, cut to the period. */
export interface PnlBucket {
  key: string;
  from: string;
  to: string;
  salesEgp: number;
  grossProfitEgp: number;
  expensesEgp: number;
  netProfitEgp: number;
}

export interface ProfitAndLoss {
  from: string | null;
  to: string;
  allTime: boolean;
  salesEgp: number;
  cogsEgp: number;
  grossProfitEgp: number;
  grossProfitPctOfSales: number | null;
  expensesEgp: number;
  recoveredEgp: number;
  otherIncomeEgp: number;
  deliveryFeesEgp: number;
  exchangeDifferenceEgp: number;
  netProfitEgp: number;
  netProfitPctOfSales: number | null;
  expensesByCategory: { category: string; amountEgp: number }[];
  granularity: Granularity;
  buckets: PnlBucket[];
}

export const PERIODS = ['month', 'lastMonth', 'year', 'all', 'custom'] as const;
export type PeriodKey = (typeof PERIODS)[number];
/** What the section opens on when the address names no period. */
export const DEFAULT_PERIOD: PeriodKey = 'month';

/** How many expense categories show before the rest fold away. */
export const TOP_CATEGORIES = 4;

/**
 * The longest period a breakdown covers (API `BREAKDOWN_MAX_DAYS`,
 * `profit-breakdown.ts`): the waterfall's lines open the whole period only up
 * to this; a longer period is opened a bucket at a time from the strip.
 */
export const BREAKDOWN_MAX_DAYS = 31;

/** Goods lost on the way: an expense with no ledger row, named here (API `LOSSES_CATEGORY`). */
const LOSSES_CATEGORY = 'goods_lost';
/** Samples the shops kept or lost (§4, samples at shops): named here too (API `SAMPLES_WRITTEN_OFF_CATEGORY`). */
const SAMPLES_WRITTEN_OFF_CATEGORY = 'samples_written_off';
/** Goods damaged in storage (§3, 2026-11-28): named here too (API `DAMAGED_IN_STORAGE_CATEGORY`). */
const DAMAGED_IN_STORAGE_CATEGORY = 'damaged_in_storage';

const pad = (n: number) => String(n).padStart(2, '0');
/** Last day of a month; month is 1-12 and may overflow into the next year. */
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

/**
 * The days a period asks for, from Cairo's today. The API caps a `to` after
 * today at today, so "this month" can name the month's last day. All time and
 * an empty custom range ask for nothing: all time.
 */
export function periodParams(key: PeriodKey, today: string, custom: DayRange): { from?: string; to?: string } {
  const [y, m] = today.split('-').map(Number);
  switch (key) {
    case 'month':
      return { from: `${y}-${pad(m)}-01`, to: lastDay(y, m) };
    case 'lastMonth': {
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      return { from: `${py}-${pad(pm)}-01`, to: lastDay(py, pm) };
    }
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'custom':
      return {
        ...(custom.from ? { from: custom.from } : {}),
        ...(custom.to ? { to: custom.to } : {}),
      };
    case 'all':
    default:
      return {};
  }
}

/**
 * The period the address names; anything unknown is the default, this month
 * (owner 2026-10-19 — it was all time). Days with no period are a custom range.
 */
export function periodOf(value: string | null, hasDays: boolean): PeriodKey {
  if (value && (PERIODS as readonly string[]).includes(value)) return value as PeriodKey;
  return hasDays ? 'custom' : DEFAULT_PERIOD;
}

/** Days from `from` to `to`, both counted (Cairo days, UTC arithmetic). */
export function daysInRange(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * A Cairo day (YYYY-MM-DD) in words. Read at UTC midnight with the UTC zone,
 * so no reader's clock can move it to the day before.
 */
function dayText(day: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  const { tag, numberingSystem } = intlFor(locale);
  return new Intl.DateTimeFormat(tag, { numberingSystem, timeZone: 'UTC', ...opts }).format(
    new Date(`${day.length === 7 ? `${day}-01` : day}T00:00:00Z`),
  );
}

/**
 * A bucket's name: short on its tile ("Oct 5", "Oct 4" for the week that
 * starts then, "Sep 2026"), in full for a screen reader and a dialog's title
 * ("Mon, Oct 5, 2026", "Oct 4 – Oct 10, 2026", "September 2026").
 */
export function bucketLabel(b: Pick<PnlBucket, 'key' | 'from' | 'to'>, granularity: Granularity, locale: string, form: 'axis' | 'full'): string {
  if (granularity === 'month') {
    return dayText(b.key, locale, form === 'axis' ? { month: 'short', year: 'numeric' } : { month: 'long', year: 'numeric' });
  }
  if (granularity === 'week') {
    if (form === 'axis') return dayText(b.from, locale, { month: 'short', day: 'numeric' });
    return `${dayText(b.from, locale, { month: 'short', day: 'numeric' })} – ${dayText(b.to, locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })}`;
  }
  return form === 'axis'
    ? dayText(b.from, locale, { month: 'short', day: 'numeric' })
    : dayText(b.from, locale, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

/** A period in which nothing at all was recorded: every figure, line and bucket zero. */
export function isQuietPeriod(d: ProfitAndLoss): boolean {
  const figures = [
    d.salesEgp,
    d.cogsEgp,
    d.grossProfitEgp,
    d.expensesEgp,
    d.recoveredEgp,
    d.otherIncomeEgp,
    d.deliveryFeesEgp,
    d.exchangeDifferenceEgp,
    d.netProfitEgp,
  ];
  return (
    figures.every((v) => v === 0) &&
    d.expensesByCategory.length === 0 &&
    d.buckets.every((b) => b.salesEgp === 0 && b.grossProfitEgp === 0 && b.expensesEgp === 0 && b.netProfitEgp === 0)
  );
}

export type WaterfallKey = 'sales' | 'cogs' | 'gross' | 'expenses' | 'recovered' | 'deliveryFees' | 'otherIncome' | 'exchange' | 'net';

export interface WaterfallRow {
  key: WaterfallKey;
  /** The API's figure as it moves profit: cost of goods and expenses negative, an exchange loss negative. */
  amount: number;
  kind: 'start' | 'minus' | 'plus' | 'subtotal' | 'total';
  /** Where the bar sits along the track, in percent from the reading start. */
  start: number;
  width: number;
}

/**
 * The waterfall's lines and where each bar sits. Sales start the cascade; a
 * cost takes its bar off the running level (cost of goods ends at the gross
 * profit edge), an income adds one on; gross and net profit are drawn from
 * zero. One scale for every bar: sales, or — with nothing sold — the largest
 * line, so a loss period still draws. A running level below zero widens the
 * scale to take it in, so a loss bar is never off the track.
 *
 * Only the bars' geometry is worked out here. Every amount is the API's, as
 * sent; the running level is reset to the API's gross profit, never summed.
 *
 * Recovered, delivery fees and other income appear only when not zero; the exchange line
 * likewise, a loss when the API's figure is above zero (more pounds paid than
 * the debt was worth, `exchangeResult`) and a gain below.
 */
export function waterfallRows(d: ProfitAndLoss): { rows: WaterfallRow[]; zero: number } {
  type Raw = { key: WaterfallKey; amount: number; kind: WaterfallRow['kind']; a: number; b: number };
  const raw: Raw[] = [];
  let level = d.salesEgp;
  raw.push({ key: 'sales', amount: d.salesEgp, kind: 'start', a: 0, b: d.salesEgp });
  raw.push({ key: 'cogs', amount: -d.cogsEgp, kind: 'minus', a: level, b: level - d.cogsEgp });
  level = d.grossProfitEgp;
  raw.push({ key: 'gross', amount: d.grossProfitEgp, kind: 'subtotal', a: 0, b: d.grossProfitEgp });
  const step = (key: WaterfallKey, amount: number, kind: 'minus' | 'plus') => {
    raw.push({ key, amount, kind, a: level, b: level + amount });
    level += amount;
  };
  step('expenses', -d.expensesEgp, 'minus');
  if (d.recoveredEgp !== 0) step('recovered', d.recoveredEgp, 'plus');
  if (d.deliveryFeesEgp !== 0) step('deliveryFees', d.deliveryFeesEgp, 'plus');
  if (d.otherIncomeEgp !== 0) step('otherIncome', d.otherIncomeEgp, 'plus');
  if (d.exchangeDifferenceEgp !== 0) {
    step('exchange', -d.exchangeDifferenceEgp, d.exchangeDifferenceEgp > 0 ? 'minus' : 'plus');
  }
  raw.push({ key: 'net', amount: d.netProfitEgp, kind: 'total', a: 0, b: d.netProfitEgp });

  const ends = raw.flatMap((r) => [r.a, r.b]);
  const lo = Math.min(0, ...ends);
  const hi = Math.max(0, ...ends);
  const span = hi - lo || 1;
  const pct = (v: number) => (v / span) * 100;
  return {
    rows: raw.map((r) => ({
      key: r.key,
      amount: r.amount,
      kind: r.kind,
      start: pct(Math.min(r.a, r.b) - lo),
      width: pct(Math.abs(r.b - r.a)),
    })),
    zero: pct(-lo) || 0,
  };
}

/** What a waterfall line or a bucket tile opens: the breakdown of those days. */
type Opened = { from: string; to: string; label: string };

export function ProfitAndLossSection() {
  const t = useTranslations('analytics');
  const codeLabel = useCodeLabel();
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const custom: DayRange = { from: searchParams.get('from') ?? '', to: searchParams.get('to') ?? '' };
  const period = periodOf(searchParams.get('period'), Boolean(custom.from || custom.to));
  const today = businessToday();
  const params = periodParams(period, today, custom);

  /** Write the period into the address; the query reads it back from there. */
  const go = (next: PeriodKey, days?: DayRange) => {
    const q = new URLSearchParams(searchParams.toString());
    q.delete('from');
    q.delete('to');
    if (next === DEFAULT_PERIOD) q.delete('period');
    else q.set('period', next);
    if (next === 'custom') {
      // A fresh custom range starts on this month so far, ready to change.
      const range = days ?? { from: `${today.slice(0, 8)}01`, to: today };
      if (range.from) q.set('from', range.from);
      if (range.to) q.set('to', range.to);
    }
    const query = q.toString();
    // Keep Back/Forward for periods without navigating away from the report.
    window.history.pushState(null, '', (query ? `${pathname}?${query}` : pathname) + window.location.hash);
  };

  const { data, isLoading, isFetching, error } = useQuery<ProfitAndLoss>({
    queryKey: ['analytics', 'profit-and-loss', params.from ?? '', params.to ?? ''],
    queryFn: () => api.get('/analytics/profit-and-loss', { params }).then((r) => r.data.data ?? r.data),
    // A new period keeps the last figures on screen while it loads, never a blank.
    placeholderData: keepPreviousData,
  });

  const rangeText = data
    ? data.from
      ? `${formatDate(data.from)} – ${data.to === today ? t('pnl.today') : formatDate(data.to)}`
      : data.allTime
        ? t('pnl.nothingYet')
        : ''
    : '';

  return (
    <section data-testid="pnl" className="rounded-[10px] border border-border bg-card p-5 sm:p-6">
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h2 className="apex-heading text-xl font-extrabold text-foreground">{t('pnl.title')}</h2>
          <p data-testid="pnl-range" className="mt-0.5 min-h-5 text-sm text-muted-foreground">
            {rangeText}
          </p>
        </div>
        <div className="flex flex-col gap-2 lg:items-end">
          <div
            role="group"
            aria-label={t('pnl.period')}
            data-testid="pnl-period"
            className="inline-flex flex-wrap rounded-[6px] border border-border bg-background p-1 gap-0.5"
          >
            {PERIODS.map((p) => {
              const active = p === period;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => p !== period && go(p)}
                  className={cn(
                    'cursor-pointer rounded-[4px] px-3 py-1.5 text-xs font-bold',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t(`pnl.periods.${p}`)}
                </button>
              );
            })}
          </div>
          {period === 'custom' && (
            <DateRangeFilter
              fieldsOnly
              idPrefix="pnl"
              value={custom}
              busy={isFetching && !isLoading}
              onChange={(days) => go('custom', days)}
            />
          )}
        </div>
      </div>

      {error ? (
        <p role="alert" data-testid="pnl-error" className="text-sm text-destructive">
          {apiError(error, t('pnl.loadFailed'))}
        </p>
      ) : isLoading || !data ? (
        <ProfitAndLossSkeleton />
      ) : (
        // A new period holds the last figures, dimmed, until it arrives.
        <div aria-busy={isFetching || undefined}>
          {isQuietPeriod(data) ? (
            <p
              data-testid="pnl-empty"
              className="rounded-lg bg-muted/40 px-4 py-10 text-center text-sm text-muted-foreground"
            >
              {t('pnl.empty')}
            </p>
          ) : (
            <ProfitAndLossBody
              data={data}
              rangeLabel={rangeText}
              categoryLabel={(c) =>
                c === LOSSES_CATEGORY
                  ? t('pnl.goodsLost')
                  : c === SAMPLES_WRITTEN_OFF_CATEGORY
                    ? t('pnl.samplesWrittenOff')
                    : c === DAMAGED_IN_STORAGE_CATEGORY
                      ? t('pnl.damagedInStorage')
                      : codeLabel('ledgerCategory', c)
              }
            />
          )}
        </div>
      )}
    </section>
  );
}

const tone = (v: number) => (v < 0 ? 'text-destructive' : 'text-success');

/** "17.5%" of sales, or "—" when nothing was sold. */
function usePct() {
  const { formatNumber } = useNumberFormat();
  return (v: number | null) =>
    v === null ? '—' : `${formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** "Sales 220,725" in whole pounds with its sign: a typed minus (−) for a cost, a plus for an income on request. */
function useSigned() {
  const { formatNumber } = useNumberFormat();
  return (v: number, plus = false) => {
    const whole = formatNumber(Math.abs(v), { maximumFractionDigits: 0 });
    // Rounds to nothing: no sign in front of a zero.
    if (whole === formatNumber(0, { maximumFractionDigits: 0 })) return whole;
    return `${v < 0 ? '−' : plus ? '+' : ''}${whole}`;
  };
}

function ProfitAndLossBody({
  data,
  rangeLabel,
  categoryLabel,
}: {
  data: ProfitAndLoss;
  rangeLabel: string;
  categoryLabel: (category: string) => string;
}) {
  const t = useTranslations('analytics');
  const [opened, setOpened] = useState<Opened | null>(null);
  // The whole period opens only as far as a breakdown reaches (the API's limit).
  const whole: Opened | null =
    data.from && daysInRange(data.from, data.to) <= BREAKDOWN_MAX_DAYS
      ? { from: data.from, to: data.to, label: rangeLabel }
      : null;

  return (
    <div className="@container/chart space-y-5">
      <div className={TOP_GRID}>
        {data.buckets.length > 0 && (
          <Buckets buckets={data.buckets} granularity={data.granularity} onOpen={setOpened} />
        )}
        <Hero data={data} />
      </div>
      <div className={DETAIL_GRID}>
        <div className="min-w-0">
          <p className="mb-3 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
            {t('pnl.howItAddsUp')}
          </p>
          <Waterfall data={data} onOpen={whole ? () => setOpened(whole) : undefined} />
          <p data-testid="pnl-hint" className="mt-3 text-xs text-muted-foreground">
            {whole ? t('pnl.breakdown.clickHint') : t('pnl.breakdown.clickHintLong')}
          </p>
        </div>
        <WhereMoneyWent data={data} categoryLabel={categoryLabel} />
      </div>
      {opened && (
        <PnlBreakdown
          key={`${opened.from}…${opened.to}`}
          from={opened.from}
          to={opened.to}
          label={opened.label}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
}

/** The chart with the four figures beside it; under it in a narrow card. */
const TOP_GRID = 'grid gap-5 @[44rem]:grid-cols-[minmax(0,1fr)_15rem] @[44rem]:gap-6';
/** How the profit adds up, beside where the money went. */
const DETAIL_GRID = 'grid gap-6 border-t border-border pt-5 @[44rem]:grid-cols-[1.3fr_1fr]';
/** The four figures: two by two in a narrow card, a ruled column beside the chart. */
const KPI_GRID = 'grid grid-cols-2 content-start gap-x-5 @[44rem]:grid-cols-1';
const KPI_CELL = 'min-w-0 border-t border-border py-3';

/** Sales, gross profit, expenses and net profit for the period (Analytics C, owner 2026-12-22). */
function Hero({ data }: { data: ProfitAndLoss }) {
  const t = useTranslations('analytics');
  const pct = usePct();
  const loss = data.netProfitEgp < 0;
  const label = 'text-xs font-bold text-muted-foreground';
  // 20px holds "99,999,999.00 EGP" in half a phone card; the column beside the chart has room for more.
  const figure = 'mt-0.5 whitespace-nowrap font-display text-xl font-extrabold leading-tight text-foreground @[44rem]:text-[1.75rem]';
  return (
    <div className={KPI_GRID}>
      <div className={KPI_CELL}>
        <p className={label}>{t('pnl.sales')}</p>
        <p className={figure}>
          <Money value={data.salesEgp} className="tabular-nums" />
        </p>
      </div>

      <div className={KPI_CELL}>
        <p className={label}>{t('pnl.grossProfit')}</p>
        <p className={figure}>
          <Money value={data.grossProfitEgp} className="tabular-nums" />
        </p>
        <span
          data-testid="pnl-gross-pct"
          className="mt-1 inline-block rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-bold text-muted-foreground"
        >
          {t.rich('pnl.ofSales', {
            pct: data.grossProfitPctOfSales === null ? '—' : pct(data.grossProfitPctOfSales),
            n: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
          })}
        </span>
      </div>

      <div className={KPI_CELL}>
        <p className={label}>{t('pnl.expenses')}</p>
        <p className={figure}>
          <Money value={data.expensesEgp} className="tabular-nums" />
        </p>
      </div>

      <div data-testid="pnl-net" data-loss={loss || undefined} className={KPI_CELL}>
        <p data-testid="pnl-net-note" className={label}>
          {loss ? t('pnl.netLoss') : t('pnl.netProfit')}
        </p>
        <p data-testid="pnl-net-value" className={cn(figure, tone(data.netProfitEgp))}>
          <Money value={data.netProfitEgp} className="tabular-nums" />
        </p>
        {data.netProfitPctOfSales !== null && (
          <span
            data-testid="pnl-pct"
            className={cn(
              'mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold',
              loss ? 'bg-destructive/12 text-destructive' : 'bg-success/12 text-success',
            )}
          >
            {t.rich('pnl.ofSales', { pct: pct(data.netProfitPctOfSales), n: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}
          </span>
        )}
      </div>
    </div>
  );
}

/** Each kind of line's bar. Tokens only, so both themes hold. */
const BAR_TONE: Record<WaterfallKey, (amount: number) => string> = {
  sales: () => 'bg-primary',
  cogs: () => 'bg-muted-foreground/35',
  gross: (v) => (v < 0 ? 'bg-destructive/55' : 'bg-success/55'),
  expenses: () => 'bg-accent-400',
  recovered: () => 'bg-success/40',
  deliveryFees: () => 'bg-success/40',
  otherIncome: () => 'bg-success/40',
  exchange: (v) => (v < 0 ? 'bg-destructive/70' : 'bg-success/40'),
  net: (v) => (v < 0 ? 'bg-destructive' : 'bg-success'),
};

/** One grid for every line, so labels, tracks and amounts line up; narrower in a narrow card. */
const ROW_GRID =
  'grid grid-cols-[5.5rem_minmax(0,1fr)_4.75rem] items-center gap-2 text-xs @[35rem]:grid-cols-[7.5rem_minmax(0,1fr)_6.5rem] @[35rem]:gap-3 @[35rem]:text-sm';

/**
 * "Where the money went": sales down to net profit, one line each, every bar
 * on one scale. A line opens what made the period (the bar breakdown).
 */
function Waterfall({ data, onOpen }: { data: ProfitAndLoss; onOpen?: () => void }) {
  const t = useTranslations('analytics');
  const signed = useSigned();
  const { formatMoney } = useNumberFormat();
  const exchange = useExchangeWords(data.exchangeDifferenceEgp);
  const { rows, zero } = waterfallRows(data);
  const label: Record<WaterfallKey, string> = {
    sales: t('pnl.sales'),
    cogs: t('pnl.breakdown.cogs'),
    gross: t('pnl.grossProfit'),
    expenses: t('pnl.expenses'),
    recovered: t('pnl.recovered'),
    deliveryFees: t('pnl.deliveryFees'),
    otherIncome: t('pnl.otherIncome'),
    exchange: exchange.label,
    net: data.netProfitEgp < 0 ? t('pnl.netLoss') : t('pnl.netProfit'),
  };

  return (
    <div data-testid="pnl-waterfall">
      {rows.map((r) => {
        const isTotal = r.kind === 'total';
        const isSubtotal = r.kind === 'subtotal';
        const strong = isTotal || isSubtotal;
        const Row = onOpen ? 'button' : 'div';
        return (
          <Row
            key={r.key}
            {...(onOpen
              ? { type: 'button' as const, onClick: onOpen, 'aria-haspopup': 'dialog' as const }
              : {})}
            data-line={r.key}
            data-kind={r.kind}
            aria-label={`${label[r.key]}: ${formatMoney(r.amount)}`}
            className={cn(
              ROW_GRID,
              'w-full py-1.5 text-start',
              isTotal && 'mt-1.5 border-t border-border pt-3',
              onOpen && 'cursor-pointer rounded-[4px] hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
            )}
          >
            <span className={cn('min-w-0', strong ? 'font-semibold text-foreground' : 'text-foreground/85')}>
              <span data-label="">{label[r.key]}</span>
            </span>
            <span aria-hidden="true" className="relative h-[1.125rem] rounded-[3px] bg-muted">
              <span
                data-bar=""
                className={cn('absolute inset-y-0 rounded-[3px]', BAR_TONE[r.key](r.amount))}
                style={{ insetInlineStart: `${r.start}%`, width: `${r.amount === 0 ? 0 : Math.max(0.6, r.width)}%` }}
              />
              {/* Below zero somewhere: where nothing is. */}
              {zero > 0 && <span data-zero="" className="absolute -inset-y-0.5 w-px bg-foreground/50" style={{ insetInlineStart: `${zero}%` }} />}
            </span>
            <span
              data-amount=""
              title={formatMoney(r.amount)}
              className={cn(
                'whitespace-nowrap text-end font-bold tabular-nums',
                isTotal || r.key === 'exchange'
                  ? tone(r.amount)
                  : r.kind === 'minus'
                    ? 'text-muted-foreground'
                    : 'text-foreground',
              )}
            >
              <bdi dir="ltr">{signed(r.amount, r.kind === 'plus')}</bdi>
            </span>
          </Row>
        );
      })}
    </div>
  );
}

/** Right-side Apex box: "Where the money went" horizontal percentage bars + expandable expenses. */
function WhereMoneyWent({
  data,
  categoryLabel,
}: {
  data: ProfitAndLoss;
  categoryLabel: (category: string) => string;
}) {
  const t = useTranslations('analytics');
  const { formatMoney, formatNumber } = useNumberFormat();
  const [open, setOpen] = useState(false);
  const totalOut = data.cogsEgp + data.expensesEgp;
  const cogsShare = totalOut > 0 ? Math.min(100, (data.cogsEgp / totalOut) * 100) : 0;
  const rows = data.expensesByCategory;
  const shown = open ? rows : rows.slice(0, TOP_CATEGORIES);
  const rest = rows.slice(TOP_CATEGORIES);
  const restTotal = rest.reduce((s, c) => s + Math.round(c.amountEgp * 100), 0) / 100;

  return (
    <div data-testid="pnl-where-money-went" className="space-y-4">
      <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
        {t('pnl.whereMoneyWent')}
      </p>

      {data.cogsEgp > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-xs font-semibold">
            <span className="truncate text-foreground">{t('pnl.breakdown.cogs')}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              <bdi dir="ltr">{formatMoney(data.cogsEgp)}</bdi> ({formatNumber(cogsShare, { maximumFractionDigits: 1 })}%)
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-[4px] bg-muted">
            <div
              data-testid="pnl-cogs-bar"
              className="h-full rounded-[4px] bg-accent-500"
              style={{ width: `${Math.max(3, cogsShare)}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold text-muted-foreground">{t('pnl.largestExpenses')}</h3>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('pnl.noExpenses')}</p>
        ) : (
          <>
            <ul data-testid="pnl-categories" className="space-y-3">
              {shown.map((c) => {
                const share = totalOut > 0 ? Math.min(100, (Math.abs(c.amountEgp) / totalOut) * 100) : 0;
                return (
                  <li key={c.category} data-category={c.category} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs font-semibold">
                      <span className="min-w-0 truncate text-foreground" title={categoryLabel(c.category)}>
                        <bdi>{categoryLabel(c.category)}</bdi>
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        <bdi dir="ltr">{formatMoney(c.amountEgp)}</bdi> ({formatNumber(share, { maximumFractionDigits: 1 })}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-[4px] bg-muted">
                      <div
                        className={cn('h-full rounded-[4px]', c.amountEgp < 0 ? 'bg-success/60' : 'bg-primary')}
                        style={{ width: `${Math.max(c.amountEgp !== 0 ? 3 : 0, share)}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            {rest.length > 0 && (
              <button
                type="button"
                data-testid="pnl-more"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {open ? (
                  t('pnl.showFewer')
                ) : (
                  <>
                    {t('pnl.moreCategories', { count: rest.length })}
                    <span aria-hidden="true">·</span>
                    <Money value={restTotal} />
                  </>
                )}
                <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform', open ? 'rotate-180' : '')} />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Where a bucket's two bars sit on the chart's one scale, in percent from its foot. */
export function chartBars(buckets: Pick<PnlBucket, 'salesEgp' | 'netProfitEgp'>[]) {
  const ends = buckets.flatMap((b) => [b.salesEgp, b.netProfitEgp]);
  const lo = Math.min(0, ...ends);
  const hi = Math.max(0, ...ends);
  const span = hi - lo || 1;
  const bar = (v: number) => ({ bottom: ((Math.min(0, v) - lo) / span) * 100, height: (Math.abs(v) / span) * 100 });
  return { hi, zero: (-lo / span) * 100 || 0, bars: buckets.map((b) => ({ sales: bar(b.salesEgp), net: bar(b.netProfitEgp) })) };
}

/**
 * The period by week or month as a chart (Analytics C, owner 2026-12-22): a
 * column each, sales in grey with the net profit in front of it, green, a loss
 * red and under the line. Every column fits the card, however many — it never
 * scrolls sideways, whose clipped tiles once hid that there were more (review,
 * 2026-12-01). Time runs in the reading direction. A column opens what made it.
 *
 * A period the API sends by day is shown by week on every screen (review
 * 2026-12-01; on a phone since 2026-10-19). The weeks are the days added up
 * (`pnl-weeks.ts`), Saturday to Friday as the API's weeks are, and tapping one
 * opens its days, each of which opens its own breakdown. Weeks or months past
 * `TILES_SHOWN` (All time by week) show the newest, and "Show all (N)" opens
 * the rest in place.
 */
/** How many columns show before the rest fold behind "Show all". */
export const TILES_SHOWN = 12;
/**
 * The chart's height, its loading shape's too. By the section's own container
 * (`/chart`), never the nearest: a column is a container as well, and reading
 * that one drew the bars shorter than the lines behind them.
 */
const PLOT = 'h-44 @[44rem]/chart:h-72';
/** Names under the columns: about this many fit, wide card and narrow. */
const NAMES_WIDE = 13;
const NAMES_NARROW = 5;

function Buckets({
  buckets: given,
  granularity: givenGranularity,
  onOpen,
}: {
  buckets: PnlBucket[];
  granularity: Granularity;
  onOpen: (opened: Opened) => void;
}) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const signed = useSigned();
  const { formatMoney, formatNumber } = useNumberFormat();
  const [openWeek, setOpenWeek] = useState<string | null>(null);
  const today = businessToday();

  // Days folded into weeks, at every width: a month is about five tiles.
  const byWeek = givenGranularity === 'day';
  const weeks: PnlWeek<PnlBucket>[] = byWeek ? weeksOfDays(given) : [];
  const buckets: PnlBucket[] = byWeek ? weeks : given;
  const granularity: Granularity = byWeek ? 'week' : givenGranularity;
  const opened = byWeek && openWeek ? weeks.find((w) => w.key === openWeek) : undefined;
  const n = buckets.length;
  const [all, setAll] = useState(false);
  // Past the cap (weeks or months only), the newest tiles show, still oldest first.
  const hidden = all ? 0 : Math.max(0, n - TILES_SHOWN);

  /** On its tile: the week's first day, and the week still running is "today". */
  const tileLabel = (b: PnlBucket, i: number) =>
    byWeek && i === n - 1 && b.to === today ? t('pnl.today') : bucketLabel(b, granularity, locale, 'axis');

  const shown = buckets.slice(hidden);
  const { hi, zero, bars } = chartBars(shown);
  // Counted from the newest, so the last column always has its name.
  const named = (i: number, fit: number) => (shown.length - 1 - i) % Math.ceil(shown.length / fit) === 0;
  const key = 'inline-block size-2.5 rounded-[2px]';

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <h3 className="me-auto text-sm font-semibold">{t(`pnl.byTitle.${granularity}`)}</h3>
        <span className="flex items-center gap-1.5"><i aria-hidden="true" className={cn(key, 'bg-muted-foreground/35')} />{t('pnl.sales')}</span>
        <span className="flex items-center gap-1.5"><i aria-hidden="true" className={cn(key, 'bg-success')} />{t('pnl.netProfit')}</span>
        {shown.some((b) => b.netProfitEgp < 0) && (
          <span className="flex items-center gap-1.5"><i aria-hidden="true" className={cn(key, 'bg-destructive')} />{t('pnl.netLoss')}</span>
        )}
      </div>
      <div className="relative">
        {/* Quarters of the tallest bar, the top one with its amount. */}
        <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-0 top-0', PLOT)}>
          {[100, 75, 50, 25].map((q) => (
            <span
              key={q}
              className="absolute inset-x-0 border-t border-dashed border-border"
              style={{ bottom: `${zero + ((100 - zero) * q) / 100}%` }}
            />
          ))}
          <span data-testid="pnl-chart-top" className="absolute start-0 top-0.5 z-10 bg-card pe-1 text-[10px] leading-tight tabular-nums text-muted-foreground">
            <bdi dir="ltr">{formatNumber(hi, { maximumFractionDigits: 0 })}</bdi>
          </span>
          <span className="absolute inset-x-0 border-t border-muted-foreground/60" style={{ bottom: `${zero}%` }} />
        </div>
        <ul
          data-testid="pnl-buckets"
          data-granularity={granularity}
          data-folded={byWeek ? 'week' : undefined}
          className="relative flex"
        >
          {shown.map((b, i) => (
            <li key={b.key} className="@container/col min-w-0 flex-1">
              <button
                type="button"
                data-bucket={b.key}
                data-loss={b.netProfitEgp < 0 || undefined}
                aria-haspopup="dialog"
                aria-label={`${bucketLabel(b, granularity, locale, 'full')}: ${t('pnl.sales')} ${formatMoney(b.salesEgp)}, ${t('pnl.netProfit')} ${formatMoney(b.netProfitEgp)}`}
                title={`${bucketLabel(b, granularity, locale, 'full')}\n${t('pnl.sales')}: ${formatMoney(b.salesEgp)}\n${t('pnl.netProfit')}: ${formatMoney(b.netProfitEgp)}`}
                onClick={
                  byWeek
                    ? () => setOpenWeek(b.key)
                    : () => onOpen({ from: b.from, to: b.to, label: bucketLabel(b, granularity, locale, 'full') })
                }
                className="flex w-full cursor-pointer flex-col items-center rounded-[6px] pb-1 text-center text-[11px] leading-tight hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {/* First to be read, drawn under its bars. */}
                <span
                  className={cn(
                    'order-1 mt-1.5 flex h-4 w-full justify-center whitespace-nowrap text-muted-foreground',
                    // In a narrow card a name is wider than its column: the last one ends with it, inside the card.
                    shown.length > NAMES_NARROW && i === shown.length - 1 && 'justify-end @[44rem]/chart:justify-center',
                  )}
                >
                  <span className={named(i, NAMES_NARROW) ? cn(!named(i, NAMES_WIDE) && '@[44rem]/chart:invisible') : cn('invisible', named(i, NAMES_WIDE) && '@[44rem]/chart:visible')}>
                    {tileLabel(b, i + hidden)}
                  </span>
                </span>
                <span aria-hidden="true" className={cn('relative block w-full', PLOT)}>
                  <span
                    data-bar="sales"
                    className="absolute inset-x-0 mx-auto w-3/5 max-w-14 rounded-t-[3px] bg-muted-foreground/35"
                    style={{ bottom: `${bars[i].sales.bottom}%`, height: `${bars[i].sales.height}%` }}
                  />
                  <span
                    data-bar="net"
                    className={cn('absolute inset-x-0 mx-auto w-2/5 max-w-9', b.netProfitEgp < 0 ? 'rounded-b-[2px] bg-destructive' : 'rounded-t-[2px] bg-success')}
                    style={{ bottom: `${bars[i].net.bottom}%`, height: `${bars[i].net.height}%` }}
                  />
                </span>
                {/* The figures show where a column is wide enough to hold them; the name of the button always says them. */}
                <span
                  data-testid="pnl-bucket-net"
                  className={cn(
                    'order-2 hidden whitespace-nowrap font-bold tabular-nums @[4.25rem]/col:block',
                    b.netProfitEgp === 0 ? 'text-muted-foreground' : tone(b.netProfitEgp),
                  )}
                >
                  <bdi dir="ltr">{signed(b.netProfitEgp, true)}</bdi>
                </span>
                <span data-testid="pnl-bucket-sales" className="order-3 hidden whitespace-nowrap text-muted-foreground @[6rem]/col:block">
                  {b.salesEgp === 0
                    ? t('pnl.noSales')
                    : t.rich('pnl.sold', {
                        amount: formatNumber(b.salesEgp, { maximumFractionDigits: 0 }),
                        n: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
                      })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {n > TILES_SHOWN && (
        <button
          type="button"
          data-testid="pnl-buckets-more"
          aria-expanded={all}
          onClick={() => setAll((a) => !a)}
          className="mt-3 inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {all ? t('pnl.showFewer') : t('pnl.showAllPeriods', { count: n })}
          <ChevronDown aria-hidden="true" className={cn('size-4 transition-transform', all ? 'rotate-180' : '')} />
        </button>
      )}

      {opened && (
        <WeekDays
          week={opened}
          onClose={() => setOpenWeek(null)}
          onOpen={(from, to, label) => {
            // One dialog at a time: the week gives way to what made it.
            setOpenWeek(null);
            onOpen({ from, to, label });
          }}
        />
      )}
    </div>
  );
}

/**
 * A folded week's own days, opened by tapping its tile on a phone: each
 * day's sales and net profit (a loss in red, its minus kept in an LTR run),
 * the week's total under them. Amounts are exact; the currency is said once.
 */
function WeekDays({
  week,
  onClose,
  onOpen,
}: {
  week: PnlWeek<PnlBucket>;
  onClose: () => void;
  /** Open what made a day, or the whole week (owner 2026-10-28). */
  onOpen: (from: string, to: string, label: string) => void;
}) {
  const t = useTranslations('analytics');
  const locale = useLocale();
  const { formatAmount } = useNumberFormat();
  const today = businessToday();
  const amount = (v: number, testId: string, net: boolean) => (
    <span
      data-testid={testId}
      // A quiet day reads as quiet: zero is neither a profit nor a loss.
      className={cn('whitespace-nowrap text-end tabular-nums', v === 0 ? 'text-muted-foreground' : net ? tone(v) : 'text-foreground')}
    >
      {/* The digits and their minus are one LTR run; the cell aligns to the page's own end. */}
      <bdi dir="ltr">{formatAmount(v)}</bdi>
    </span>
  );
  // One grid for the header, the days and the total, so every figure lines up
  // under its column whatever its width; each row is a subgrid of it.
  const row = 'col-span-3 grid grid-cols-subgrid items-baseline py-2';
  return (
    <Dialog
      size="sm"
      title={bucketLabel(week, 'week', locale, 'full')}
      description={t('pnl.weekDaysNote')}
      onClose={onClose}
      cardProps={{ 'data-testid': 'pnl-week', 'data-week': week.key }}
      bodyClassName="py-3"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 text-sm">
        <div className={cn(row, 'border-b border-border pt-0 text-xs font-medium text-muted-foreground')}>
          <span>{t('pnl.day')}</span>
          <span className="text-end">{t('pnl.sales')}</span>
          <span className="text-end">{t('pnl.netProfit')}</span>
        </div>
        <ul data-testid="pnl-week-days" className="col-span-3 grid grid-cols-subgrid">
          {week.days.map((d) => (
            <li key={d.key} data-day={d.key} data-loss={d.netProfitEgp < 0 || undefined} className="col-span-3 grid grid-cols-subgrid border-b border-border/60">
              {/* The whole row opens what made that day. */}
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={t('pnl.breakdown.dayOpen', { label: bucketLabel(d, 'day', locale, 'full') })}
                onClick={() => onOpen(d.from, d.to, bucketLabel(d, 'day', locale, 'full'))}
                className={cn(row, 'col-span-3 text-start hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary')}
              >
                <span className="min-w-0 truncate text-primary">
                  {d.from === today ? t('pnl.today') : dayText(d.from, locale, { weekday: 'short', month: 'short', day: 'numeric' })}
                </span>
                {amount(d.salesEgp, 'pnl-day-sales', false)}
                {amount(d.netProfitEgp, 'pnl-day-net', true)}
              </button>
            </li>
          ))}
        </ul>
        <div data-testid="pnl-week-total" className={cn(row, 'font-semibold')}>
          <span className="text-foreground">{t('pnl.weekTotal')}</span>
          {amount(week.salesEgp, 'pnl-week-sales', false)}
          {amount(week.netProfitEgp, 'pnl-week-net', true)}
        </div>
      </div>
      <button
        type="button"
        data-testid="pnl-week-open"
        aria-haspopup="dialog"
        onClick={() => onOpen(week.days[0].from, week.days[week.days.length - 1].to, bucketLabel(week, 'week', locale, 'full'))}
        className="mt-2 rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {t('pnl.breakdown.wholeWeek')}
      </button>
    </Dialog>
  );
}

/** How many waterfall lines the skeleton traces: sales to net with the usual expenses, no extras. */
const SKELETON_LINES = 5;
/** How many columns the skeleton's chart traces, as shares of its height: a month is about five weeks. */
const SKELETON_COLUMNS = ['h-2/5', 'h-3/4', 'h-3/5', 'h-full', 'h-1/2'];

/**
 * The section's shape while it loads: the chart with the four figures beside
 * it, then the waterfall's rows (label, track, amount) beside where the money
 * went.
 */
export function ProfitAndLossSkeleton() {
  return (
    <SkeletonRegion testId="pnl-skeleton" className="@container/chart space-y-5">
      <div className={TOP_GRID}>
        <div>
          <SkeletonText className="mb-3 w-24" />
          <div data-testid="pnl-skeleton-chart" className={cn('flex items-end', PLOT)}>
            {SKELETON_COLUMNS.map((h, i) => (
              <div key={i} data-skeleton-column className="flex h-full flex-1 items-end justify-center">
                <Skeleton className={cn('w-3/5 max-w-14 rounded-t-[3px] rounded-b-none', h)} />
              </div>
            ))}
          </div>
          <SkeletonText size="xs" className="mt-1.5 w-full" />
        </div>
        <div data-testid="pnl-skeleton-hero" className={KPI_GRID}>
          {repeat(4, (i) => (
            <div key={i} className={KPI_CELL}>
              <SkeletonText size="xs" className="w-20" />
              <Skeleton className="mt-1 h-7 w-32 max-w-full @[44rem]:h-8 @[44rem]:w-44" />
            </div>
          ))}
        </div>
      </div>
      <div className={DETAIL_GRID}>
        <div>
          <SkeletonText size="xs" className="mb-3 w-28" />
          <div data-testid="pnl-skeleton-waterfall">
            {repeat(SKELETON_LINES, (i) => (
              <div
                key={i}
                data-skeleton-line
                className={cn(ROW_GRID, 'py-1.5', i === SKELETON_LINES - 1 && 'mt-1.5 border-t border-border pt-3')}
              >
                <SkeletonText className="w-16 @[35rem]:w-20" />
                <Skeleton className="h-[1.125rem] w-full rounded-[3px]" />
                <SkeletonText className="w-14" lineClassName="justify-end" />
              </div>
            ))}
          </div>
        </div>
        <div>
          <SkeletonText size="xs" className="mb-3 w-32" />
          <div className="flex flex-col gap-3">
            {repeat(TOP_CATEGORIES, (i) => (
              <div key={i}>
                <div className="flex justify-between gap-3">
                  <SkeletonText className="w-24" />
                  <SkeletonText className="w-20" />
                </div>
                <Skeleton className="mt-1.5 h-2 w-full rounded-[4px]" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
}
