'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { statLabelFace } from '@/components/ui/stat-head';
import { ExchangeAccountLine, ExchangeAmount } from '@/components/lenders/exchange-result';
import { Dialog } from '@/components/ui/dialog';
import { SkeletonRegion, SkeletonText, Skeleton, repeat } from '@/components/ui/skeleton';
import { splitPound, type SharePart } from './pnl-share';

/**
 * What made one bar of the profit and loss chart (owner 2026-10-28: "clicking
 * on a day or a month should open a popup or show me the details of loss";
 * BUSINESS_LOGIC §9 "What made a bar").
 *
 * Every figure is the API's (`GET /analytics/profit-and-loss/breakdown`),
 * which reads the very parts the bar adds up and groups them by the record
 * each came from — so the totals here are the bar's, and nothing is added up
 * in the browser (CLAUDE.md §11). Each list is paged by the API; "Show more"
 * asks for its next page and its totals stay those of every row.
 *
 * Drawn as "Where each pound went" (owner's pick 2026-12-27): sales, gross and
 * net across the top, one bar of what the money became, then the orders beside
 * the expenses. The bar's widths are the only thing worked out here
 * (`pnl-share.ts`).
 */

type Ref = { id: string; code: string } | null;

export interface BreakdownOrder {
  id: string;
  orderNo: string;
  soldOn: string;
  status: string;
  customer: string;
  customerId: string;
  branch: string | null;
}

export interface BreakdownEntry {
  id: string;
  type: string;
  reason: string | null;
  cycle: Ref;
  paidBy: { id: string; name: string } | null;
}

export interface OrderRow {
  day: string;
  orderId: string;
  order: BreakdownOrder | null;
  saleEgp: number;
  returnsEgp: number;
  priceCutsEgp: number;
  revenueEgp: number;
  cogsEgp: number;
  grossProfitEgp: number;
  events: { kind: 'return' | 'priceCut'; id: string; day: string; revenueEgp: number; cogsEgp: number }[];
}

export interface ExpenseRow {
  kind: 'ledger' | 'loss' | 'samples' | 'damaged';
  id: string;
  day: string;
  category: string | null;
  amountEgp: number;
  entry: BreakdownEntry | null;
  order: BreakdownOrder | null;
  loss: { qty: number; reason: string | null; product: string; leg: number; cycle: Ref } | null;
  /** Goods damaged in storage (§3, 2026-11-28). */
  damage?: { qty: number; note: string | null; product: string; cycle: Ref } | null;
}

export interface ExchangeRow {
  id: string;
  day: string;
  amountEgp: number;
  repayment: {
    paidEgp: number;
    rateToEgp: number;
    currency: string;
    lender: string;
    cycle: Ref;
    purchaseOrder: { id: string; reference: string } | null;
  } | null;
}

export interface OtherRow {
  line: 'recovered' | 'otherIncome' | 'deliveryFees';
  id: string;
  day: string;
  category: string | null;
  amountEgp: number;
  entry: BreakdownEntry | null;
}

interface Page<R, T> {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  rows: R[];
  totals: T;
}

export interface PnlBreakdownData {
  from: string;
  to: string;
  empty: boolean;
  totals: {
    salesEgp: number;
    cogsEgp: number;
    grossProfitEgp: number;
    expensesEgp: number;
    recoveredEgp: number;
    otherIncomeEgp: number;
    deliveryFeesEgp: number;
    exchangeDifferenceEgp: number;
    netProfitEgp: number;
  };
  sections: {
    orders?: Page<OrderRow, { saleEgp: number; returnsEgp: number; priceCutsEgp: number; revenueEgp: number; cogsEgp: number; grossProfitEgp: number }>;
    expenses?: Page<ExpenseRow, { amountEgp: number }>;
    exchange?: Page<ExchangeRow, { amountEgp: number }>;
    other?: Page<OtherRow, { recoveredEgp: number; otherIncomeEgp: number; deliveryFeesEgp: number }>;
  };
}

type Section = keyof PnlBreakdownData['sections'];

const PATH = '/analytics/profit-and-loss/breakdown';
const tone = (v: number) => (v < 0 ? 'text-destructive' : v > 0 ? 'text-success' : 'text-muted-foreground');
const linkClass = 'font-medium text-primary underline-offset-2 hover:underline';

/** The popup for the days `from`–`to`, titled `label` (the bar's own name). */
export function PnlBreakdown({ from, to, label, onClose }: { from: string; to: string; label: string; onClose: () => void }) {
  const t = useTranslations('analytics.pnl');
  const apiError = useApiError();
  const { data, isLoading, error } = useQuery<PnlBreakdownData>({
    queryKey: ['analytics', 'pnl-breakdown', from, to],
    queryFn: () => api.get(PATH, { params: { from, to } }).then((r) => r.data.data ?? r.data),
  });

  return (
    <Dialog
      size="wide"
      title={label}
      description={t('breakdown.note')}
      onClose={onClose}
      cardProps={{ 'data-testid': 'pnl-breakdown', 'data-from': from, 'data-to': to }}
    >
      {error ? (
        <p role="alert" data-testid="pnl-breakdown-error" className="text-sm text-destructive">
          {apiError(error, t('breakdown.loadFailed'))}
        </p>
      ) : isLoading || !data ? (
        <BreakdownSkeleton />
      ) : data.empty ? (
        <p data-testid="pnl-breakdown-empty" className="rounded-lg bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">
          {t('breakdown.empty')}
        </p>
      ) : (
        <Body data={data} from={from} to={to} />
      )}
    </Dialog>
  );
}

/** A figure as it moves profit: "+2,508.00 EGP" green, "-2,150.56 EGP" red. Zero has no sign. */
function Signed({ value, className, testId }: { value: number; className?: string; testId?: string }) {
  return (
    <span data-testid={testId} dir="ltr" style={{ unicodeBidi: 'isolate' }} className={cn('whitespace-nowrap tabular-nums', tone(value), className)}>
      {value > 0 ? '+' : ''}
      {/* `|| 0`: a cost of nothing, turned round, would read "-0.00". */}
      <Money value={value || 0} />
    </span>
  );
}

function Body({ data, from, to }: { data: PnlBreakdownData; from: string; to: string }) {
  const t = useTranslations('analytics.pnl');
  const { orders, expenses, exchange, other } = data.sections;
  const has = (s: { total: number } | undefined) => !!s && s.total > 0;
  const beside = has(orders) && (has(expenses) || has(exchange) || has(other));
  return (
    <div className="space-y-6">
      <Totals totals={data.totals} />
      <div className={cn('grid grid-cols-1 gap-x-8 gap-y-6', beside && 'md:grid-cols-2')}>
        {has(orders) && (
          <Paged section="orders" first={orders} from={from} to={to} title={t('breakdown.ordersTitle')}>
            {(rows: OrderRow[]) => rows.map((r) => <OrderLine key={r.orderId} row={r} />)}
          </Paged>
        )}
        <div className="min-w-0 space-y-6 empty:hidden">
          <Paged section="expenses" first={expenses} from={from} to={to} title={t('breakdown.expensesTitle')}>
            {(rows: ExpenseRow[]) => rows.map((r) => <ExpenseLine key={`${r.kind}-${r.id}`} row={r} />)}
          </Paged>
          <Paged section="exchange" first={exchange} from={from} to={to} title={t('breakdown.exchangeTitle')}>
            {(rows: ExchangeRow[]) => rows.map((r) => <ExchangeLine key={r.id} row={r} />)}
          </Paged>
          <Paged section="other" first={other} from={from} to={to} title={t('breakdown.otherTitle')}>
            {(rows: OtherRow[]) => rows.map((r) => <OtherLine key={r.id} row={r} />)}
          </Paged>
        </div>
      </div>
    </div>
  );
}

/** The bar's colours: a part and its pill's dot read the same one. `text-card` on them is legible in both themes. */
const PART_FILL: Record<SharePart['key'], string> = {
  cogs: 'bg-muted-foreground',
  expenses: 'bg-destructive',
  exchange: 'bg-warning',
  kept: 'bg-success',
};

/** The period's account: three figures, where each pound went, and the lines between them. */
function Totals({ totals }: { totals: PnlBreakdownData['totals'] }) {
  const t = useTranslations('analytics.pnl');
  const label = cn(statLabelFace(useLocale() === 'ar'), 'truncate text-muted-foreground');
  const figures = [
    { key: 'sales', label: t('sales'), value: totals.salesEgp, tone: 'text-foreground' },
    { key: 'gross', label: t('grossProfit'), value: totals.grossProfitEgp, tone: totals.grossProfitEgp < 0 ? 'text-destructive' : 'text-foreground' },
    { key: 'net', label: t('netProfit'), value: totals.netProfitEgp, tone: tone(totals.netProfitEgp) },
  ];
  const pills: { key: string; label: string; value: number; dot: string; sign?: string }[] = [
    { key: 'cogs', label: t('breakdown.cogs'), value: totals.cogsEgp, dot: PART_FILL.cogs },
    { key: 'expenses', label: t('expenses'), value: totals.expensesEgp, dot: PART_FILL.expenses },
    // Money in beside sales: no part of the bar, so a plus and the money-in blue.
    ...[
      { key: 'recovered', label: t('recovered'), value: totals.recoveredEgp },
      { key: 'deliveryFees', label: t('deliveryFees'), value: totals.deliveryFeesEgp },
      { key: 'otherIncome', label: t('otherIncome'), value: totals.otherIncomeEgp },
    ]
      .filter((l) => l.value !== 0)
      .map((l) => ({ ...l, dot: 'bg-info', sign: l.value > 0 ? '+' : '' })),
  ];
  return (
    <div data-testid="pnl-breakdown-totals" className="space-y-3">
      <dl className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-card">
        {figures.map((f) => (
          <div key={f.key} data-line={f.key} className="min-w-0 px-2 py-3 sm:px-4">
            <dt className={label} title={f.label}>
              {f.label}
            </dt>
            <dd
              className={cn(
                'font-display leading-tight font-extrabold tabular-nums [overflow-wrap:anywhere] sm:text-3xl',
                // Millions with a minus still fit a third of a phone.
                Math.abs(f.value) >= 1_000_000 ? 'text-[13px]' : 'text-[clamp(0.875rem,4.4vw,1.25rem)]',
                f.tone,
              )}
            >
              <Money value={f.value} currencyClassName="font-sans text-xs font-medium text-muted-foreground max-sm:hidden" />
            </dd>
          </div>
        ))}
      </dl>
      <PoundBar totals={totals} />
      <dl className="flex flex-wrap gap-2 text-[13px]">
        {pills.map((p) => (
          <div key={p.key} data-line={p.key} className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', p.dot)} />
            <dt className="text-foreground">{p.label}</dt>
            <dd dir="ltr" className="whitespace-nowrap font-semibold tabular-nums text-foreground">
              {p.sign}
              <Money value={p.value} />
            </dd>
          </div>
        ))}
      </dl>
      {/* A loss or a gain, never "difference" (owner 2026-11-06), with why under it. */}
      {totals.exchangeDifferenceEgp !== 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-muted px-2.5 py-1 text-sm">
          <span aria-hidden="true" className={cn('mt-2.5 size-2 shrink-0 rounded-full', totals.exchangeDifferenceEgp > 0 ? PART_FILL.exchange : 'bg-info')} />
          <dl className="min-w-0 flex-1">
            <ExchangeAccountLine diffEgp={totals.exchangeDifferenceEgp} operatorColumn={false} />
          </dl>
        </div>
      )}
    </div>
  );
}

/** What the money that came in became. A loss, or a figure that went backwards, is said instead of drawn. */
function PoundBar({ totals }: { totals: PnlBreakdownData['totals'] }) {
  const t = useTranslations('analytics.pnl.breakdown');
  const { formatNumber } = useNumberFormat();
  const split = splitPound(totals);
  if (!split) return null;
  if (split.kind === 'loss') {
    return (
      <p data-testid="pnl-breakdown-loss" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
        <span className="font-semibold">
          {t.rich('lossTitle', { amount: () => <Money value={Math.abs(totals.netProfitEgp)} /> })}
        </span>{' '}
        {t(`lossWhy.${split.why}`)}
      </p>
    );
  }
  if (split.kind === 'backwards') {
    return (
      <p data-testid="pnl-breakdown-no-bar" className="text-xs text-muted-foreground">
        {t('noBar')}
      </p>
    );
  }
  const pct = (v: number) => (v < 1 ? '<1%' : `${formatNumber(v, { maximumFractionDigits: 0 })}%`);
  return (
    <figure data-testid="pnl-breakdown-bar" data-of={split.of}>
      <ul className="flex h-11 gap-0.5 overflow-hidden rounded-lg">
        {split.parts.map((p) => {
          const name = t(`part.${p.key}`);
          return (
            <li
              key={p.key}
              data-part={p.key}
              title={`${name} ${pct(p.pct)}`}
              style={{ width: `${p.pct}%` }}
              className={cn('flex min-w-0 items-center overflow-hidden text-sm font-bold whitespace-nowrap text-card', PART_FILL[p.key], p.pct >= 10 && 'px-2')}
            >
              {/* A narrow part keeps its share, then only its colour; a screen reader hears them all. */}
              <span className={p.pct >= 32 ? undefined : p.pct >= 18 ? 'max-sm:sr-only' : 'sr-only'}>{name}&nbsp;</span>
              <bdi dir="ltr" className={p.pct >= 14 ? undefined : 'sr-only'}>
                {pct(p.pct)}
              </bdi>
            </li>
          );
        })}
      </ul>
      <figcaption className="mt-1.5 text-xs text-muted-foreground">{t(split.of === 'sales' ? 'ofSales' : 'ofAll')}</figcaption>
    </figure>
  );
}

/**
 * One list: its first page from the popup's answer, the next ones asked for
 * by "Show more" (`section`, `page`), appended. Hidden when the period has
 * none of its kind. Its total is the API's, of every row, whatever is shown.
 */
function Paged<R, T>({
  section,
  first,
  from,
  to,
  title,
  children,
}: {
  section: Section;
  first: Page<R, T> | undefined;
  from: string;
  to: string;
  title: string;
  children: (rows: R[]) => React.ReactNode;
}) {
  const t = useTranslations('analytics.pnl');
  const apiError = useApiError();
  const [more, setMore] = useState<{ page: number; rows: R[] }>({ page: first?.page ?? 1, rows: [] });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  if (!first || first.total === 0) return null;
  const rows = [...first.rows, ...more.rows];
  const left = first.total - rows.length;

  const showMore = async () => {
    setLoading(true);
    setFailed(null);
    try {
      const next = more.page + 1;
      const r = await api.get(PATH, { params: { from, to, section, page: String(next), pageSize: String(first.pageSize) } });
      const body = (r.data.data ?? r.data) as PnlBreakdownData;
      const page = body.sections[section] as Page<R, T> | undefined;
      setMore({ page: next, rows: [...more.rows, ...(page?.rows ?? [])] });
    } catch (e) {
      setFailed(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section data-testid={`pnl-breakdown-${section}`} data-count={first.total} className="min-w-0">
      <h3 className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-semibold text-foreground">
        <span>{title}</span>
        <SectionTotal section={section} totals={first.totals} />
      </h3>
      <ul className="divide-y divide-border border-b border-border">{children(rows)}</ul>
      {failed !== null && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {apiError(failed, t('breakdown.loadFailed'))}
        </p>
      )}
      {left > 0 && (
        <button
          type="button"
          data-testid={`pnl-breakdown-${section}-more`}
          disabled={loading}
          aria-busy={loading || undefined}
          onClick={() => void showMore()}
          className="mt-3 min-h-11 w-full cursor-pointer rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-10"
        >
          {t('breakdown.showMore', { count: Math.min(left, first.pageSize) })}
        </button>
      )}
    </section>
  );
}

function SectionTotal({ section, totals }: { section: Section; totals: unknown }) {
  const t = useTranslations('analytics.pnl');
  const v = totals as Record<string, number>;
  const amount =
    section === 'orders'
      ? v.grossProfitEgp
      : section === 'other'
        ? (v.recoveredEgp ?? 0) + (v.otherIncomeEgp ?? 0) + (v.deliveryFeesEgp ?? 0)
        : v.amountEgp;
  return (
    <span data-testid={`pnl-breakdown-${section}-total`} className="text-xs font-normal text-muted-foreground">
      {section === 'orders' ? t('breakdown.gross') : t('breakdown.total')} <Money value={Math.round(amount * 100) / 100} className="font-semibold text-foreground" />
    </span>
  );
}

/**
 * One order: whose it is and what it left, its number and day, and how its
 * money split. The bar is drawn only where the split has honest widths: a loss
 * or a return says its figures and draws nothing.
 */
function OrderLine({ row }: { row: OrderRow }) {
  const t = useTranslations('analytics.pnl');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const o = row.order;
  const splits = row.revenueEgp > 0 && row.cogsEgp >= 0 && row.grossProfitEgp >= 0;
  const kept = row.revenueEgp > 0 && row.grossProfitEgp >= 0 ? (row.grossProfitEgp / row.revenueEgp) * 100 : null;
  return (
    <li data-order={row.orderId} data-loss={row.grossProfitEgp < 0 || undefined} className="space-y-1 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 [overflow-wrap:anywhere] font-semibold text-foreground">
          <bdi>{o?.customer ?? '—'}</bdi>
          {o?.branch && (
            <span className="font-normal text-muted-foreground">
              {' · '}
              <bdi>{o.branch}</bdi>
            </span>
          )}
        </p>
        <span className="shrink-0">
          <span className="sr-only">{t('breakdown.gross')} </span>
          <Signed value={row.grossProfitEgp} className="font-semibold" testId="pnl-bd-gross" />
        </span>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
        <span>
          <Link href={`/sales?order=${row.orderId}`} className={cn(linkClass, 'font-mono')}>
            {o?.orderNo ?? row.orderId.slice(0, 8)}
          </Link>
          {row.saleEgp !== 0 && <> · {t('breakdown.soldOn', { day: formatDate(o?.soldOn ?? row.day) })}</>}
        </span>
        {kept !== null && (
          <span data-testid="pnl-bd-kept">
            {t.rich('breakdown.keptOf', {
              pct: () => <bdi dir="ltr">{formatNumber(kept, { maximumFractionDigits: 0 })}%</bdi>,
            })}
          </span>
        )}
      </div>
      {row.events.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {row.events.map((e) => (
            <li key={e.id} data-event={e.kind}>
              {t(e.kind === 'return' ? 'breakdown.returnOn' : 'breakdown.priceCutOn', { day: formatDate(e.day) })}
              {' · '}
              <Money value={e.revenueEgp} className="text-destructive" />
            </li>
          ))}
        </ul>
      )}
      {splits && (
        <div aria-hidden="true" data-testid="pnl-bd-split" className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
          <span className={PART_FILL.cogs} style={{ width: `${(row.cogsEgp / row.revenueEgp) * 100}%` }} />
          <span className={PART_FILL.kept} style={{ width: `${kept}%` }} />
        </div>
      )}
      <dl data-testid="pnl-bd-figures" className="flex flex-wrap justify-between gap-x-3 text-xs">
        {[
          { key: 'cogs', label: t('breakdown.cogs'), value: row.cogsEgp },
          { key: 'revenue', label: t('breakdown.revenue'), value: row.revenueEgp },
        ].map((f) => (
          <div key={f.key} className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">{f.label}</dt>
            <dd data-testid={`pnl-bd-${f.key}`} className="whitespace-nowrap font-medium tabular-nums text-foreground">
              <Money value={f.value} />
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function CycleLink({ cycle }: { cycle: Ref }) {
  if (!cycle) return null;
  return (
    <Link href={`/cycles/${cycle.id}/details`} className={cn(linkClass, 'font-mono')}>
      {cycle.code}
    </Link>
  );
}

function EntryMeta({ entry }: { entry: BreakdownEntry | null }) {
  const t = useTranslations('analytics.pnl');
  if (!entry) return null;
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
      <span data-testid="pnl-bd-paid-by">
        {entry.paidBy ? t('breakdown.paidBy', { name: entry.paidBy.name }) : t('breakdown.paidByBusiness')}
      </span>
      {entry.cycle && (
        <>
          <span aria-hidden="true">·</span>
          <CycleLink cycle={entry.cycle} />
        </>
      )}
    </p>
  );
}

function ExpenseLine({ row }: { row: ExpenseRow }) {
  const t = useTranslations('analytics.pnl');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  let name: React.ReactNode;
  let meta: React.ReactNode = null;
  if (row.kind === 'ledger') {
    name = (
      <Link href={`/ledger?entry=${row.id}`} className={linkClass}>
        <bdi>{row.category ? codeLabel('ledgerCategory', row.category) : '—'}</bdi>
      </Link>
    );
    meta = (
      <>
        {row.entry?.reason && <p className="truncate text-muted-foreground">{row.entry.reason}</p>}
        <EntryMeta entry={row.entry} />
      </>
    );
  } else if (row.kind === 'loss') {
    name = row.loss ? t('breakdown.goodsLost', { product: row.loss.product, qty: row.loss.qty, leg: row.loss.leg }) : t('goodsLost');
    meta = row.loss?.cycle ? (
      <p className="text-xs">
        <CycleLink cycle={row.loss.cycle} />
      </p>
    ) : null;
  } else if (row.kind === 'damaged') {
    name = row.damage ? t('breakdown.damaged', { product: row.damage.product, qty: row.damage.qty }) : t('damagedInStorage');
    meta = (
      <>
        {row.damage?.note && <p className="truncate text-muted-foreground">{row.damage.note}</p>}
        {row.damage?.cycle && (
          <p className="text-xs">
            <CycleLink cycle={row.damage.cycle} />
          </p>
        )}
      </>
    );
  } else {
    name = t('breakdown.samplesWrittenOff');
    meta = (
      <p className="text-xs">
        <Link href={`/sales?order=${row.id}`} className={cn(linkClass, 'font-mono')}>
          {row.order?.orderNo ?? row.id.slice(0, 8)}
        </Link>
        {row.order && <span className="text-muted-foreground"> · <bdi>{row.order.customer}</bdi></span>}
      </p>
    );
  }
  return (
    <li data-expense={row.id} data-kind={row.kind} className="flex items-start justify-between gap-4 py-3 text-sm">
      <div className="min-w-0">
        <div className="[overflow-wrap:anywhere] font-semibold text-foreground">{name}</div>
        {meta}
        <p className="text-xs text-muted-foreground">{formatDate(row.day)}</p>
      </div>
      <Signed value={-row.amountEgp} className="font-semibold" />
    </li>
  );
}

function ExchangeLine({ row }: { row: ExchangeRow }) {
  const t = useTranslations('analytics.pnl');
  const { formatDate } = useDateFormat();
  const { formatAmount, formatNumber } = useNumberFormat();
  const r = row.repayment;
  return (
    <li data-repayment={row.id} className="flex items-start justify-between gap-4 py-3 text-sm">
      <div className="min-w-0">
        <p className="text-foreground">
          {r
            ? t('breakdown.repaid', { lender: r.lender, paid: formatAmount(r.paidEgp), rate: formatNumber(r.rateToEgp, { maximumFractionDigits: 4 }) })
            : '—'}
        </p>
        <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
          {r?.cycle && <CycleLink cycle={r.cycle} />}
          {r?.purchaseOrder && <span className="font-mono">{r.purchaseOrder.reference}</span>}
          <span>{formatDate(row.day)}</span>
        </p>
      </div>
      <ExchangeAmount diffEgp={row.amountEgp} className="whitespace-nowrap" />
    </li>
  );
}

function OtherLine({ row }: { row: OtherRow }) {
  const t = useTranslations('analytics.pnl');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  return (
    <li data-other={row.id} className="flex items-start justify-between gap-4 py-3 text-sm">
      <div className="min-w-0">
        <Link href={`/ledger?entry=${row.id}`} className={linkClass}>
          {t(`breakdown.${row.line}`)}
        </Link>
        {row.category && row.line !== 'deliveryFees' && (
          <span className="text-muted-foreground">
            {' · '}
            <bdi>{codeLabel('ledgerCategory', row.category)}</bdi>
          </span>
        )}
        <EntryMeta entry={row.entry} />
        <p className="text-xs text-muted-foreground">{formatDate(row.day)}</p>
      </div>
      <Signed value={row.amountEgp} className="font-semibold" />
    </li>
  );
}

/** The popup's shape while it loads: three figures, the bar, then two lists. */
function BreakdownSkeleton() {
  return (
    <SkeletonRegion testId="pnl-breakdown-skeleton" className="space-y-6">
      <div className="space-y-3">
        <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border">
          {repeat(3, (i) => (
            <div key={i} className="space-y-2 px-2 py-3 sm:px-4">
              <SkeletonText size="xs" className="w-14" />
              <Skeleton className="h-6 w-4/5 rounded" />
            </div>
          ))}
        </div>
        <Skeleton className="h-11 w-full rounded-lg" />
        <div className="flex gap-2">
          <Skeleton className="h-7 w-36 rounded-full" />
          <Skeleton className="h-7 w-28 rounded-full" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
        {repeat(2, (i) => (
          <div key={i} className="space-y-3">
            <SkeletonText className="w-32" />
            {repeat(3, (j) => (
              <Skeleton key={j} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
