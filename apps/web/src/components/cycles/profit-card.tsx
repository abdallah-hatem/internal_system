'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Clock, Info, TrendingUp } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { cn } from '@/lib/utils';
import { CarriedCostsNote } from './carried-costs-note';

/**
 * One cycle's line from the analytics profitability figure — the same one the
 * cycle list and the Analytics page read, so profit is defined once (rule 11).
 * A cycle with nothing received yet has no line. A remainder (§8, 2026-12-01)
 * has a line of its own, naming its parent.
 */
export interface CycleProfit {
  cycleId?: string;
  cycleCode: string;
  kind?: 'MAIN' | 'REMAINDER';
  parent?: { id: string; code: string } | null;
  profit: number;
  totalRevenue: number;
  totalCost: number;
  lossesEgp?: number;
  supplierRefundsEgp?: number;
  /** Expenses charged to the cycle, already off profit (L6). */
  expensesEgp?: number;
  /** Other income credited to the cycle, already in profit (L6). */
  otherIncomeEgp?: number;
  /** Of the expenses, costs carried in with leftovers, and carried out (§8, 2026-12-01). */
  carriedInEgp?: number;
  carriedOutEgp?: number;
  roiPct: number | null;
  /** What roiPct is over: the cost of goods sold, or a remainder's capital (§8, 2026-12-01). */
  roiBasis?: 'cogs' | 'capital';
  /** A leg in handovers whose freight is not final yet: the profit is an estimate (§2, 2026-11-20). */
  freightEstimate?: boolean;
}

/** The card below while its figure loads: header, net profit + ROI headline, and 2×2 P&L tiles. */
export function ProfitCardSkeleton() {
  const t = useTranslations('cycles');
  return (
    <section className="overflow-hidden rounded-xl border border-t-[3px] border-border bg-card">
      <div className="px-5 pb-4 pt-5">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <TrendingUp className="size-4" aria-hidden="true" />
          </span>
          <h2 className="text-sm font-bold text-foreground">{t('profit')}</h2>
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <SkeletonText size="xs" className="w-14" />
            <Skeleton className="h-8 w-36" />
          </div>
          <div className="space-y-1.5">
            <SkeletonText size="xs" className="w-12" />
            <Skeleton className="h-6 w-16" />
          </div>
        </div>
      </div>
      <div className="border-t border-border bg-background/50 p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {repeat(4, (i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-2.5"
            >
              <SkeletonText size="xs" className="w-24" />
              <SkeletonText size="sm" className="w-20" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Profit as the analytics figure states it — revenue less cost of goods sold, plus refunds, less losses, less expenses charged to the cycle, plus its other income. */
export function ProfitCard({
  figure,
  missingRiskEgp = 0,
  testId = 'cycle-profit-card',
}: {
  figure?: CycleProfit;
  /** What the profit falls by if the pieces marked missing are lost (§1, 2026-12-30). */
  missingRiskEgp?: number;
  testId?: string;
}) {
  const tm = useTranslations('missing');
  const t = useTranslations('cycles');
  const th = useTranslations('handovers');
  const ar = useLocale() === 'ar';

  const topRule = figure
    ? figure.profit < 0
      ? 'border-t-chip-destructive'
      : 'border-t-chip-success'
    : 'border-t-border';
  const iconTone = figure
    ? figure.profit < 0
      ? 'bg-destructive/12 text-destructive'
      : 'bg-success/12 text-success'
    : 'bg-muted text-muted-foreground';

  return (
    <section data-testid={testId} className={cn('overflow-hidden rounded-xl border border-t-[3px] border-border bg-card', topRule)}>
      <div className="px-5 pb-4 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className={cn('inline-flex size-8 items-center justify-center rounded-lg', iconTone)}>
              <TrendingUp className="size-4" />
            </span>
            <h2 className="text-sm font-bold text-foreground">{t('profit')}</h2>
          </div>
          {figure?.freightEstimate && (
            <span
              data-testid="cycle-profit-estimate"
              title={th('profitEstimateHint')}
              className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-xs font-semibold text-warning"
            >
              <Clock className="size-3.5" aria-hidden="true" />
              {th('profitEstimate')}
            </span>
          )}
        </div>

        {!figure ? (
          <p className="mt-3 text-sm text-muted-foreground">{t('profitNotYet')}</p>
        ) : (
          <>
            <dl className="mt-4 flex flex-wrap items-end justify-between gap-4">
              <div>
                <dt className="text-xs font-medium text-muted-foreground">{t('profit')}</dt>
                <dd
                  data-testid="cycle-profit-value"
                  className={cn(
                    'mt-1 font-display text-[2rem] font-extrabold leading-none tabular-nums sm:text-[2.25rem]',
                    figure.profit > 0 ? 'text-success' : figure.profit < 0 ? 'text-destructive' : 'text-foreground',
                  )}
                >
                  <Money value={figure.profit} currencyClassName={STAT_CURRENCY} />
                </dd>
              </div>
              <div className="text-start sm:text-end">
                <dt
                  data-testid="cycle-roi-label"
                  className={cn('text-xs font-medium text-muted-foreground', !ar && 'uppercase tracking-wider')}
                >
                  {figure.roiBasis === 'capital' ? t('roiOnCapital') : t('roi')}
                </dt>
                <dd className="mt-1 font-display text-2xl font-extrabold leading-none tabular-nums text-foreground">
                  {figure.roiPct === null ? '—' : <bdi dir="ltr">{figure.roiPct}%</bdi>}
                </dd>
              </div>
            </dl>

            {figure.freightEstimate && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                <p data-testid="cycle-profit-estimate-hint">{th('profitEstimateHint')}</p>
              </div>
            )}
            {missingRiskEgp > 0 && (
              <p data-testid="cycle-profit-missing" className="mt-3 text-sm text-muted-foreground">
                {tm.rich('profitRisk', { amount: () => <b className="font-semibold text-foreground"><Money value={missingRiskEgp} /></b> })}
              </p>
            )}
          </>
        )}
      </div>

      {figure && (
        <div className="border-t border-border bg-background/50 p-4 sm:p-5">
          <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="flex items-start justify-between gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-2.5">
              <dt className="text-xs font-medium text-muted-foreground">{t('profitRevenue')}</dt>
              <dd className={cn('text-sm font-bold tabular-nums', figure.totalRevenue > 0 ? 'text-success' : 'text-foreground')}>
                <Money value={figure.totalRevenue} />
              </dd>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-2.5">
              <dt className="text-xs font-medium text-muted-foreground">{t('profitCost')}</dt>
              <dd className="text-sm font-semibold tabular-nums text-foreground">
                <Money value={figure.totalCost} />
              </dd>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-2.5">
              <dt className="text-xs font-medium text-muted-foreground">{t('profitLosses')}</dt>
              <dd
                data-testid="cycle-profit-losses"
                className={cn(
                  'text-sm font-semibold tabular-nums',
                  (figure.lossesEgp ?? 0) > 0 ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                <Money value={figure.lossesEgp ?? 0} />
              </dd>
            </div>

            <div className="flex items-start justify-between gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-2.5">
              <div className="min-w-0 space-y-0.5">
                <dt className="text-xs font-medium text-muted-foreground">{t('profitExpenses')}</dt>
                <CarriedCostsNote inEgp={figure.carriedInEgp} outEgp={figure.carriedOutEgp} />
              </div>
              <dd
                data-testid="cycle-profit-expenses"
                className={cn(
                  'shrink-0 text-sm font-semibold tabular-nums',
                  (figure.expensesEgp ?? 0) > 0 ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                <Money value={figure.expensesEgp ?? 0} />
              </dd>
            </div>

            {!!figure.otherIncomeEgp && (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-2.5 sm:col-span-2">
                <dt className="text-xs font-medium text-muted-foreground">{t('profitOtherIncome')}</dt>
                <dd data-testid="cycle-profit-other-income" className="text-sm font-bold tabular-nums text-success">
                  <Money value={figure.otherIncomeEgp} />
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </section>
  );
}
