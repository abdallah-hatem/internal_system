'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, Printer } from '@/components/ui/icons';

import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { isDay, useDateFormat } from '@/lib/dates';
import { useListAddress } from '@/lib/list-address';
import { useCodeLabel } from '@/lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { downloadCsv, datedFilename } from '@/lib/export-csv';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { DateRangeFilter, type DayRange } from '@/components/ui/date-range-filter';
import { isolateCodes } from '@/components/layout/isolate-codes';
import { LoadingStatus, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { DataTable, PAPER_FIT, cellPadding, type Column } from '@/components/ui/data-table';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { cn } from '@/lib/utils';

/** One row of `GET /customers/:id/statement` (api common/customer-statement.ts). */
export interface StatementRow {
  /** BALANCE_USED: an order paid from money he had with us. GIVEN_BACK: some of that money handed back, nothing owed moved (§7c). */
  kind: 'SALE' | 'PAYMENT' | 'BALANCE_USED' | 'GIVEN_BACK' | 'RETURN' | 'REVERSAL' | 'ADJUSTMENT';
  date: string;
  reference: string | null;
  orders: string[];
  /** The branches of the orders it touched (§7, 2026-10-25). Absent before then. */
  branches?: string[];
  amount: string;
  effect: string;
  balance: string;
  method: string | null;
  /** What it did to the profit; null for cash moving. Absent from an API before 2026-10-23. */
  profit?: string | null;
  /** Of a payment: kept as his balance, so it changed nothing owed (§7c). */
  unapplied?: string;
  /** His money with us after the row; absent when he has none, and on a branch's statement. */
  withUs?: string;
  /** What a payment was for, in the partner's words. */
  note?: string;
}

export interface Statement {
  customer: { id: string; displayName: string; phone: string | null };
  from: string | null;
  to: string | null;
  openingBalance: string;
  rows: StatementRow[];
  debits: string;
  credits: string;
  closingBalance: string;
  /** His money with us at the end (§7c); null on a branch's statement, absent from an older API. */
  closingWithUs?: string | null;
  /** The shop's profit in the range. Absent from an API before 2026-10-23. */
  profit?: string;
}

/** A calendar day at noon UTC, so no browser timezone can move it a day. */
const noon = (day: string) => `${day}T12:00:00Z`;

const KIND_DOT: Record<StatementRow['kind'], string> = {
  SALE: 'bg-chip-info',
  PAYMENT: 'bg-chip-success',
  BALANCE_USED: 'bg-chip-success',
  GIVEN_BACK: 'bg-chip-warning',
  RETURN: 'bg-chip-stock',
  REVERSAL: 'bg-chip-warning',
  ADJUSTMENT: 'bg-chip-primary',
};

/** Movements a statement's skeleton shows before the real ones arrive. */
const SKELETON_ROWS = 4;

const TOOL =
  'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10';

/** One moment of the story: its dot, and the line down to the one before it. */
function Moment({ dot, testId, kind, children }: { dot: string; testId: string; kind?: string; children: ReactNode }) {
  return (
    <li data-testid={testId} data-kind={kind} className="group relative ps-6 pb-4 last:pb-0">
      <span aria-hidden="true" className="absolute start-[5px] top-5 bottom-0 w-0.5 bg-border group-last:hidden" />
      <span aria-hidden="true" className={cn('absolute start-0 top-1.5 size-3 rounded-full', dot)} />
      {children}
    </li>
  );
}

/**
 * A shop's statement of account (BUSINESS_LOGIC §7b, I2 2026-10-11): pick the
 * days, read the opening balance, every sale, payment, return and reversal
 * with the balance after it, and the closing balance — which for a range
 * running to today is the balance tile above it. On screen it is a story, the
 * newest first (owner 2026-12-27); on A4, through the app's print stylesheet,
 * a table from the oldest down. Or taken out as a CSV.
 *
 * The figures are the server's. Nothing here adds them up: a running balance
 * worked out twice is two answers to one question (CLAUDE.md §11).
 */
/** A day in the address; anything that is not one is no day. */
const day = (param: string) => ({ param, toApi: (value: string) => (isDay(value) ? value : null) });

export function CustomerStatement({
  customerId,
  customerName,
  branch = null,
  branchName,
  showBranches = false,
}: {
  customerId: string;
  customerName: string;
  /**
   * One branch's statement (§7, 2026-10-25): a branch id, `none` for the
   * orders on no branch, or null for the owner's — every branch together.
   */
  branch?: string | null;
  /** What the narrowed statement is headed with on paper. */
  branchName?: string;
  /** A Branch column: the customer has branches. */
  showBranches?: boolean;
}) {
  const tb = useTranslations('branches');
  const t = useTranslations('customers.statement');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { locale, formatAmount } = useNumberFormat();
  const address = useListAddress({ filters: { from: day('from'), to: day('to') } });
  const range: DayRange = { from: address.get('from'), to: address.get('to') };

  const { data, isLoading, isFetching, isPlaceholderData, error } = useQuery<Statement>({
    queryKey: ['customer', customerId, 'statement', range, branch],
    queryFn: () =>
      api
        .get(`/customers/${customerId}/statement`, {
          params: { from: range.from || undefined, to: range.to || undefined, branch: branch || undefined },
        })
        .then((r) => r.data.data ?? r.data),
    // The rows already on screen stay, dimmed, while another range loads,
    // rather than the table collapsing to a spinner and back.
    placeholderData: keepPreviousData,
    // Current every time the page opens, as the invoice is: money taken
    // elsewhere invalidates nothing in this browser.
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const reloading = isFetching && isPlaceholderData;

  // Each date is its own isolated run: "10 أكتوبر 2026 – 11 أكتوبر 2026"
  // otherwise has its digits and month reordered across the dash.
  const isolate = (text: string) => `\u2068${text}\u2069`;
  const rangeLabel = (() => {
    const from = range.from ? isolate(formatDate(noon(range.from))) : '';
    const to = range.to ? isolate(formatDate(noon(range.to))) : '';
    if (from && to) return t('range', { from, to });
    if (from) return t('rangeFrom', { from });
    if (to) return t('rangeTo', { to });
    return t('allDates');
  })();

  const amountText = (value: string) => (locale === 'ar' ? isolate(formatAmount(value)) : formatAmount(value));
  // Shown at the end only for somebody who has, or had, money with us in these dates.
  const closingWithUs =
    data?.closingWithUs != null && (Number(data.closingWithUs) !== 0 || data.rows.some((r) => r.withUs !== undefined))
      ? data.closingWithUs
      : null;

  /** What a row is, and the rest of what is known about it, in the reader's words. */
  const words = (row: StatementRow): { title: string; details: string[] } => {
    const details: string[] = [];
    let title: string;
    if (row.kind === 'SALE') title = t('kind.SALE', { order: row.reference ?? '' });
    else if (row.kind === 'RETURN') {
      title = t('kind.RETURN', { reference: row.reference ?? '' });
      details.push(row.method === 'CASH' ? t('refundCash') : t('refundCredit'));
      // A price lowered after the sale (§4, 2026-10-22): on the order it lowered.
    } else if (row.kind === 'ADJUSTMENT') title = t('kind.ADJUSTMENT');
    // Its order is the reference; said once, below.
    else if (row.kind === 'BALANCE_USED') title = t('kind.BALANCE_USED');
    else if (row.kind === 'GIVEN_BACK') {
      // It changes nothing he owes, so the amount is in no column: it is said here.
      title = t('kind.GIVEN_BACK', { amount: amountText(row.amount) });
      if (row.method) details.push(codeLabel('paymentMethod', row.method));
    } else {
      title = [t(`kind.${row.kind}`), row.method && codeLabel('paymentMethod', row.method)].filter(Boolean).join(' · ');
      if (row.reference) details.push(row.reference);
    }
    if (row.kind !== 'SALE' && row.orders.length) details.push(t('onOrders', { orders: row.orders.join(', ') }));
    if (row.unapplied) details.push(t('unapplied', { amount: amountText(row.unapplied) }));
    if (row.withUs) details.push(t('withUs', { amount: amountText(row.withUs) }));
    if (row.note) details.push(`“${isolate(row.note)}”`);
    return { title, details };
  };
  const describe = (row: StatementRow): string => {
    const { title, details } = words(row);
    return [title, ...details].join(' · ');
  };

  const debit = (row: StatementRow) => (Number(row.effect) > 0 ? row.effect : null);
  const credit = (row: StatementRow) => (Number(row.effect) < 0 ? String(-Number(row.effect)) : null);

  const exportCsv = () => {
    if (!data) return;
    type Line = { date: string; branch: string; description: string; debit: number | null; credit: number | null; balance: number | null };
    const lines: Line[] = [
      { date: data.from ?? '', branch: '', description: t('opening'), debit: null, credit: null, balance: Number(data.openingBalance) },
      ...data.rows.map((r) => ({
        date: r.date,
        branch: (r.branches ?? []).join(', '),
        description: describe(r),
        debit: debit(r) === null ? null : Number(debit(r)),
        credit: credit(r) === null ? null : Number(credit(r)),
        balance: Number(r.balance),
      })),
      { date: data.to ?? '', branch: '', description: t('closing'), debit: Number(data.debits), credit: Number(data.credits), balance: Number(data.closingBalance) },
      ...(closingWithUs !== null
        ? [{ date: data.to ?? '', branch: '', description: `${t('closingWithUs')}: ${formatAmount(closingWithUs)}`, debit: null, credit: null, balance: null }]
        : []),
    ];
    downloadCsv(datedFilename(`${t('csv')}-${customerName}${branchName ? `-${branchName}` : ''}`), lines, [
      { header: t('date'), value: (l) => l.date },
      ...(showBranches ? [{ header: tb('column'), value: (l: Line) => l.branch }] : []),
      { header: t('description'), value: (l) => l.description },
      { header: t('debit'), value: (l) => l.debit },
      { header: t('credit'), value: (l) => l.credit },
      { header: t('balance'), value: (l) => l.balance },
    ]);
  };

  const amountCell = (value: string | null) =>
    value === null ? <span className="text-muted-foreground">—</span> : <Money value={value} currency="EGP" />;

  // Profit (owner 2026-10-23): green made, red lost. The server's figure,
  // never summed here; on screen only — a printed statement may go to the
  // shop, so paper and the CSV never carry it (GUESS).
  const profitTone = (value: string) => (Number(value) < 0 ? 'text-destructive' : Number(value) > 0 ? 'text-success' : '');
  const profitOf = (value: string, testId: string) => (
    <span data-testid={testId}>
      <Money value={value} currency="EGP" className={cn('font-semibold tabular-nums', profitTone(value))} />
    </span>
  );

  /** "Owes 9,440.00 EGP", or "We owe them …" for a customer in credit. */
  const owes = (balance: string) =>
    t.rich(Number(balance) < 0 ? 'weOweAfter' : 'owesAfter', {
      amount: () => <Money value={Math.abs(Number(balance))} currency="EGP" className="tabular-nums" />,
    });

  // The paper's table (components/ui/data-table.tsx): date, description,
  // debit, credit, balance. The amounts fit
  // "123,456.00 EGP" and never cut; the description takes what is left and,
  // on a statement that may be printed, wraps in full rather than being cut.
  // On A4 (186mm) the four fixed columns leave the description about 200px.
  const columns: Column<StatementRow>[] = [
    {
      key: 'date', header: t('date'), width: '7rem', kind: 'value', className: 'text-xs text-muted-foreground',
      cell: (row) => formatDate(noon(row.date)),
    },
    {
      // A record code stays whole and moves to the next line, unless it is
      // longer than the column (a bank reference on A4): then it breaks inside
      // rather than running over the debit beside it.
      key: 'description', header: t('description'), width: 'auto',
      className: 'break-words text-foreground [&_bdi]:inline-block [&_bdi]:max-w-full [&_bdi]:whitespace-normal [&_bdi]:[overflow-wrap:anywhere]',
      // The branch on every row (§7, 2026-10-25) sits under it: a column of its
      // own left the description one letter wide on A4.
      cell: (row) => (
        <>
          {isolateCodes(describe(row))}
          {showBranches && (
            <span data-testid="statement-paper-branch" className="block text-xs text-muted-foreground">
              {tb('column')}: {row.branches?.length ? <LatinText>{row.branches.join(', ')}</LatinText> : '—'}
            </span>
          )}
        </>
      ),
    },
    {
      key: 'debit', header: t('debit'), width: '8rem', kind: 'value', align: 'end',
      cell: (row) => amountCell(debit(row)),
    },
    {
      key: 'credit', header: t('credit'), width: '8rem', kind: 'value', align: 'end', className: 'text-foreground',
      cell: (row) => amountCell(credit(row)),
    },
    {
      key: 'balance', header: t('balance'), width: '8.5rem', kind: 'value', align: 'end', className: 'font-medium',
      cell: (row) => <Money value={row.balance} />,
    },
  ];
  const pad = cellPadding('compact');
  const money = `${pad} whitespace-nowrap text-end tabular-nums`;

  return (
    <section
      data-testid="customer-statement"
      data-print-doc
      aria-labelledby="statement-heading"
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      {/* On paper: what this is, whose, and for when. */}
      <div className="mb-4 hidden print:block">
        <p className="text-sm text-muted-foreground">{tc('brand')}</p>
        <h2 className="text-xl font-bold text-foreground">{t('heading')}</h2>
        <p className="mt-1 text-base font-semibold text-foreground">
          <LatinText>{customerName}</LatinText>
          {branchName && (
            <>
              {' · '}
              <LatinText>{branchName}</LatinText>
            </>
          )}
        </p>
        <p className="text-sm text-muted-foreground">{rangeLabel}</p>
        <p className="text-xs text-muted-foreground">{t('printedOn', { date: formatDate(new Date().toISOString()) })}</p>
      </div>

      <h2 id="statement-heading" className="sr-only print:hidden">
        {t('title')}
      </h2>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <DateRangeFilter idPrefix="statement" value={range} onChange={(days) => address.setMany({ ...days })} busy={reloading} />
        {branchName && (
          <span className="inline-flex max-w-full items-center rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
            <LatinText>{branchName}</LatinText>
          </span>
        )}
        <div className="ms-auto flex gap-2">
          <button type="button" data-testid="statement-print" onClick={() => window.print()} disabled={!data} className={TOOL}>
            <Printer className="h-4 w-4" />
            {tc('print')}
          </button>
          <button type="button" data-testid="statement-export" onClick={exportCsv} disabled={!data} className={TOOL}>
            <Download className="h-4 w-4" />
            {tc('export')}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" data-testid="statement-error" className="mb-3 text-sm text-destructive">
          {apiError(error, t('loadFailed'))}
        </p>
      )}

      {isLoading ? (
        <div className="print:hidden">
          <LoadingStatus />
          <SkeletonGroup className="space-y-5">
            <div data-testid="skeleton-total" className="rounded-lg bg-muted px-4 py-3">
              <SkeletonText className="w-32 bg-background" />
              <SkeletonText size="xs" className="w-56 max-w-full bg-background" lineClassName="mt-1" />
            </div>
            {repeat(SKELETON_ROWS, (i) => (
              <div key={i} data-testid="skeleton-row" className="ps-6">
                <div className="flex justify-between gap-3">
                  <SkeletonText className="w-40" />
                  <SkeletonText className="w-24" />
                </div>
                <div className="mt-0.5 flex justify-between gap-3">
                  <SkeletonText size="xs" className="w-20" />
                  <SkeletonText size="xs" className="w-28" />
                </div>
              </div>
            ))}
          </SkeletonGroup>
        </div>
      ) : data ? (
        <div aria-busy={reloading}>
          <div className={cn('print:hidden', reloading && 'opacity-60')} data-testid="statement-cards">
            {/* Where it ends: the balance, and what the dates came to. */}
            <div data-testid="statement-closing" className="mb-4 rounded-lg bg-muted px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <p className="text-sm font-bold text-foreground">{t('closing')}</p>
                <p
                  data-testid="statement-closing-balance"
                  className={cn(
                    'ms-auto font-display text-2xl font-extrabold whitespace-nowrap tabular-nums',
                    Number(data.closingBalance) > 0 ? 'text-info' : 'text-success',
                  )}
                >
                  <Money value={data.closingBalance} currency="EGP" currencyClassName={STAT_CURRENCY} />
                </p>
              </div>
              <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
                {[
                  { key: 'debits', label: t('debit'), value: <Money value={data.debits} currency="EGP" className="font-semibold tabular-nums" /> },
                  { key: 'credits', label: t('credit'), value: <Money value={data.credits} currency="EGP" className="font-semibold tabular-nums" /> },
                  ...(closingWithUs !== null
                    ? [
                        {
                          key: 'withUs',
                          label: t('closingWithUs'),
                          value: (
                            <span data-testid="statement-closing-with-us">
                              <Money value={closingWithUs} currency="EGP" className="font-semibold tabular-nums text-success" />
                            </span>
                          ),
                        },
                      ]
                    : []),
                  ...(data.profit !== undefined
                    ? [{ key: 'profit', label: t('profitTotal'), value: profitOf(data.profit, 'statement-closing-profit') }]
                    : []),
                ].map((f) => (
                  <div key={f.key} className="flex flex-wrap gap-x-1.5">
                    <dt className="text-muted-foreground">{f.label}</dt>
                    <dd className="text-foreground">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {data.rows.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('empty')}</p>}

            <ol>
              {/* The newest first. The order the API gave decides between two on one day. */}
              {data.rows
                .map((row, i) => {
                  const { title, details } = words(row);
                  const effect = Number(row.effect);
                  return (
                    <Moment
                      key={`${row.kind}-${row.reference}-${i}`}
                      testId="statement-row"
                      kind={row.kind}
                      dot={KIND_DOT[row.kind] ?? 'bg-muted-foreground'}
                    >
                      <div className="flex items-baseline justify-between gap-3 text-sm font-bold">
                        <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{isolateCodes(title)}</span>
                        <span
                          className={cn(
                            'shrink-0 whitespace-nowrap tabular-nums',
                            effect > 0 ? 'text-info' : effect < 0 ? 'text-success' : 'text-muted-foreground',
                          )}
                        >
                          {effect === 0 ? (
                            '—'
                          ) : (
                            <bdi dir="ltr">
                              {effect > 0 && '+'}
                              <Money value={row.effect} currency="EGP" />
                            </bdi>
                          )}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px] text-muted-foreground">
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {formatDate(noon(row.date))}
                          {showBranches && (
                            <span data-testid="statement-branch">
                              {' · '}
                              {row.branches?.length ? <LatinText>{row.branches.join(', ')}</LatinText> : tb('noBranch')}
                            </span>
                          )}
                          {details.length > 0 && <> · {isolateCodes(details.join(' · '))}</>}
                        </span>
                        <span className="ms-auto flex flex-wrap justify-end gap-x-3">
                          {row.profit != null && (
                            <span className="whitespace-nowrap">
                              {t('profit')} {profitOf(row.profit, 'statement-profit')}
                            </span>
                          )}
                          <span className="whitespace-nowrap">{owes(row.balance)}</span>
                        </span>
                      </div>
                    </Moment>
                  );
                })
                .reverse()}
              <Moment testId="statement-opening" dot="border-2 border-muted-foreground bg-card">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-bold text-foreground">{t('opening')}</span>
                  <Money value={data.openingBalance} currency="EGP" className="shrink-0 font-semibold whitespace-nowrap tabular-nums" />
                </div>
                {data.from && <p className="mt-0.5 text-[13px] text-muted-foreground">{formatDate(noon(data.from))}</p>}
              </Moment>
            </ol>
            <p className="mt-4 text-xs text-muted-foreground">{t('hint')}</p>
          </div>

          {/* On paper: one table from the oldest down, money end-aligned. */}
          <DataTable
            className="hidden print:block"
            frame="none"
            density="compact"
            autoMin="10rem"
            // On paper, A4's width rather than its screen minimum (TC-COL-05).
            tableClassName={PAPER_FIT}
            tableTestId="statement-table"
            rows={data.rows}
            rowKey={(row, i) => `${row.kind}-${row.reference}-${i}`}
            rowProps={(row) => ({ 'data-testid': 'statement-paper-row', 'data-kind': row.kind })}
            empty={<p className="py-4 text-center text-sm text-muted-foreground">{t('empty')}</p>}
            beforeRows={
              <tr className="bg-muted/50 font-medium">
                <td className={`${pad} whitespace-nowrap text-xs text-muted-foreground`}>{data.from ? formatDate(noon(data.from)) : '—'}</td>
                <td className={pad}>{t('opening')}</td>
                <td className={pad} />
                <td className={pad} />
                <td className={money}><Money value={data.openingBalance} /></td>
              </tr>
            }
            afterRows={
              <>
              <tr className="border-t-2 border-border bg-muted/40 font-bold">
                <td className={`${pad} whitespace-nowrap text-xs text-muted-foreground`}>{data.to ? formatDate(noon(data.to)) : '—'}</td>
                <td className={pad}>{t('closing')}</td>
                <td className={money}><Money value={data.debits} /></td>
                <td className={`${money} text-foreground`}><Money value={data.credits} /></td>
                <td data-testid="statement-paper-closing-balance" className={money}>
                  <Money value={data.closingBalance} />
                </td>
              </tr>
              {closingWithUs !== null && (
                // Beside the balance, never in it: it is his, not off what he owes.
                <tr data-testid="statement-paper-with-us" className="bg-muted/40 font-bold">
                  <td className={pad} />
                  <td className={pad} colSpan={3}>{t('closingWithUs')}</td>
                  <td className={money}><Money value={closingWithUs} /></td>
                </tr>
              )}
              </>
            }
            columns={columns}
          />
        </div>
      ) : null}
    </section>
  );
}
