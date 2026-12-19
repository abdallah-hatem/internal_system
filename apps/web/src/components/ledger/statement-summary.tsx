'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { useDateFormat } from '@/lib/dates';
import { Money } from '@/components/ui/money';
import { ArrowDownRight, ArrowUpRight } from '@/components/ui/icons';
import { LoadingStatus, Skeleton, SkeletonText } from '@/components/ui/skeleton';
import styles from './statement.module.css';

export interface Statement {
  cashIn: string;
  cashOut: string;
  net: string;
  inCount: number;
  outCount: number;
  points: { date: string; value: string }[];
}

function CashTrend({ points }: Pick<Statement, 'points'>) {
  const id = useId();
  const t = useTranslations('ledger');
  const { formatDate } = useDateFormat();
  if (!points.length) return <p className="flex min-h-[5.25rem] items-center text-sm opacity-80">{t('noCash')}</p>;
  const start = Date.parse(points[0].date);
  const end = Date.parse(points[points.length - 1].date);
  const values = points.map((p) => Number(p.value));
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const y = (n: number) => 64 - (58 * (n - low)) / (high - low || 1);
  const plot = points.map((p, i) => ({
    x: end === start ? 150 : (300 * (Date.parse(p.date) - start)) / (end - start),
    y: y(values[i]),
  }));
  const path = plot.map((p) => p.x + ',' + p.y).join(' ');
  return (
    <div dir="ltr" className="min-w-0">
      <svg
        role="img"
        aria-label={t('cumulative')}
        viewBox="-4 0 308 72"
        preserveAspectRatio="none"
        className="h-16 w-full"
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".35" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={'M0 ' + y(0) + 'H300'} stroke="currentColor" strokeDasharray="4 5" opacity=".4" />
        {plot.length > 1 && (
          <>
            <polygon fill={'url(#' + id + ')'} points={'0,72 ' + path + ' 300,72'} />
            <polyline points={path} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
          </>
        )}
        {plot.map((p, i) => (
          <circle
            key={points[i].date}
            cx={p.x}
            cy={p.y}
            r={i === plot.length - 1 ? 3.5 : plot.length > 60 ? 1 : 2.5}
            fill="currentColor"
          >
            <title>
              {formatDate(points[i].date)} · {points[i].value} EGP
            </title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex justify-between text-xs">
        <span>{formatDate(points[0].date)}</span>
        {end !== start && <span>{formatDate(points[points.length - 1].date)}</span>}
      </div>
    </div>
  );
}

export function StatementSummary({ data, failed, busy }: { data?: Statement; failed: boolean; busy: boolean }) {
  const t = useTranslations('ledger');
  if (failed)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('summaryUnavailable')}
      </p>
    );
  const amountPlaceholder = <SkeletonText className="w-24 bg-current/20" lineClassName="skeleton-appear" />;
  return (
    <section
      aria-busy={!data || busy}
      data-testid={data ? 'ledger-summary' : 'ledger-summary-skeleton'}
      className={styles.summary}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">{t('netMovement')}</h2>
          {busy && (
            <>
              <LoadingStatus />
              <span aria-hidden="true" className="skeleton-appear h-1 w-8 rounded-full bg-current" />
            </>
          )}
        </div>
        {data ? (
          <Money
            value={data.net}
            className="font-display text-3xl font-extrabold tabular-nums xl:text-4xl"
            currencyClassName="text-sm opacity-75"
          />
        ) : (
          <SkeletonText size="3xl" lineClassName="skeleton-appear xl:h-10" className="w-40 bg-current/20" />
        )}
      </div>
      <div className={styles.trend}>
        {data ? (
          <CashTrend points={data.points} />
        ) : (
          <div className="skeleton-appear" aria-hidden="true">
            <Skeleton className="h-16 w-full bg-current/15" />
            <div className="mt-1 flex justify-between">
              <SkeletonText size="xs" className="w-20 bg-current/20" />
              <SkeletonText size="xs" className="w-20 bg-current/20" />
            </div>
          </div>
        )}
      </div>
      <dl className="space-y-3 text-sm font-semibold">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <dt className={styles.incoming}>
            <ArrowUpRight className="size-4" />
            {t('moneyIn')}
          </dt>
          <dd>{data ? <Money value={data.cashIn} /> : amountPlaceholder}</dd>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <dt className={styles.outgoing}>
            <ArrowDownRight className="size-4" />
            {t('moneyOut')}
          </dt>
          <dd>{data ? <Money value={data.cashOut} /> : amountPlaceholder}</dd>
        </div>
      </dl>
      <p className="col-span-full border-t border-current/15 pt-3 text-xs opacity-80">{t('cashHint')}</p>
    </section>
  );
}
