'use client';

import type { ReactNode } from 'react';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { CURRENCY_PX, EM_PER_CHAR, STAT_CURRENCY } from '@/components/ui/stat-head';
import { formatAmount } from '@/lib/numbers';
import { cn } from '@/lib/utils';

const TONES = {
  plain: 'text-foreground',
  good: 'text-success',
  bad: 'text-destructive',
  info: 'text-info',
  /** Needs a look; its box is tinted too. */
  warn: 'text-warning',
} as const;

/** Room kept beside a count for its unit. */
const UNIT_PX = 52;

export interface StripFigure {
  key: string;
  label: string;
  /** An amount, or a count when `count` is set. Null or undefined reads "—". */
  value: number | string | null | undefined;
  count?: boolean;
  /** What a count is of, small beside it: "pieces". */
  unit?: string;
  currency?: string;
  tone?: keyof typeof TONES;
  /** A small line under the figure. */
  sub?: ReactNode;
  loading?: boolean;
  testId?: string;
}

/**
 * Three figures in one frame, a hairline between them (a customer's page and a
 * settlement, owner 2026-12-27). Where three do not fit across, the first has
 * the first line to itself. A long amount steps its type down to stay whole on
 * one line, as a stat card's does.
 */
export function FigureStrip({ figures, testId }: { figures: readonly [StripFigure, StripFigure, StripFigure]; testId?: string }) {
  return (
    <div className="@container">
      <dl
        data-testid={testId}
        className="grid grid-cols-2 overflow-hidden rounded-xl border border-border @lg:grid-cols-3"
      >
        {figures.map((f, i) => {
          const known = f.value != null && Number.isFinite(Number(f.value));
          const chars = !known ? 1 : f.count ? String(f.value).length : formatAmount(Number(f.value), 'en').length;
          return (
            <div
              key={f.key}
              data-testid={f.testId}
              className={cn(
                'min-w-0 border-border px-3.5 py-3 [--figure:1.75rem] @lg:px-4',
                i === 0 && 'col-span-2 border-b [--figure:2rem] @lg:col-span-1 @lg:border-b-0 @lg:[--figure:1.75rem]',
                i === 1 && '@lg:border-s',
                i === 2 && 'border-s',
                f.tone === 'warn' && 'bg-warning/10',
              )}
            >
              <dt className="truncate text-[13px] leading-5 font-semibold text-muted-foreground">{f.label}</dt>
              <dd className="@container">
                {f.loading ? (
                  <Skeleton className="my-1 h-7 w-28 max-w-full rounded" />
                ) : (
                  <span
                    className={cn(
                      'flex h-9 items-center font-display font-extrabold whitespace-nowrap tabular-nums',
                      TONES[f.tone ?? 'plain'],
                    )}
                    style={{
                      fontSize: `min(var(--figure), calc((100cqi - ${f.count ? (f.unit ? UNIT_PX : 0) : CURRENCY_PX}px) / ${(chars * EM_PER_CHAR).toFixed(2)}))`,
                    }}
                  >
                    {!known ? (
                      '—'
                    ) : f.count ? (
                      <>
                        <bdi dir="ltr">{f.value}</bdi>
                        {f.unit && (
                          <>
                            {' '}
                            <span className={cn(STAT_CURRENCY, 'ms-1.5')}>{f.unit}</span>
                          </>
                        )}
                      </>
                    ) : (
                      <Money value={f.value} currency={f.currency} currencyClassName={STAT_CURRENCY} />
                    )}
                  </span>
                )}
                {f.sub && (
                  // A warning is read in full; any other small line keeps to one line.
                  <span className={cn('block text-xs text-muted-foreground', f.tone !== 'warn' && 'truncate')}>{f.sub}</span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
