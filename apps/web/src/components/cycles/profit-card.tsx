'use client';

import { useTranslations } from 'next-intl';
import { TrendingUp } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { SkeletonText, repeat } from '@/components/ui/skeleton';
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

/** The card below while its figure loads: the heading and six figures. */
export function ProfitCardSkeleton() {
  const t = useTranslations('cycles');
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
        <TrendingUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {t('profit')}
      </h2>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {repeat(6, (i) => (
          <div key={i}>
            <SkeletonText size="xs" className="w-16" />
            <SkeletonText size={i < 2 ? 'lg' : 'sm'} className="w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Profit as the analytics figure states it — revenue less cost of goods sold, plus refunds, less losses, less expenses charged to the cycle, plus its other income. */
export function ProfitCard({ figure, testId = 'cycle-profit-card' }: { figure?: CycleProfit; testId?: string }) {
  const t = useTranslations('cycles');
  const th = useTranslations('handovers');
  return (
    <div data-testid={testId} className="rounded-xl border border-border bg-card p-5">
      <h2 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
        <TrendingUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {t('profit')}
        {figure?.freightEstimate && (
          <span
            data-testid="cycle-profit-estimate"
            title={th('profitEstimateHint')}
            className="rounded-full bg-accent-50 px-2.5 py-0.5 text-xs font-medium text-accent-800"
          >
            {th('profitEstimate')}
          </span>
        )}
      </h2>
      {figure?.freightEstimate && (
        <p data-testid="cycle-profit-estimate-hint" className="-mt-1 mb-3 text-xs text-muted-foreground">
          {th('profitEstimateHint')}
        </p>
      )}
      {!figure ? (
        <p className="text-sm text-muted-foreground">{t('profitNotYet')}</p>
      ) : (
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <dt className="text-xs text-muted-foreground">{t('profit')}</dt>
            <dd data-testid="cycle-profit-value" className={`text-lg font-bold ${figure.profit > 0 ? 'text-success' : figure.profit < 0 ? 'text-destructive' : 'text-foreground'}`}>
              <Money value={figure.profit} />
            </dd>
          </div>
          <div>
            <dt data-testid="cycle-roi-label" className="text-xs text-muted-foreground">{figure.roiBasis === 'capital' ? t('roiOnCapital') : t('roi')}</dt>
            <dd className="text-lg font-bold text-foreground">
              {figure.roiPct === null ? '—' : <span dir="ltr">{figure.roiPct}%</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('profitRevenue')}</dt>
            <dd className="text-sm text-foreground"><Money value={figure.totalRevenue} /></dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('profitCost')}</dt>
            <dd className="text-sm text-foreground"><Money value={figure.totalCost} /></dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('profitLosses')}</dt>
            <dd data-testid="cycle-profit-losses" className="text-sm text-foreground"><Money value={figure.lossesEgp ?? 0} /></dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('profitExpenses')}</dt>
            <dd data-testid="cycle-profit-expenses" className="text-sm text-foreground"><Money value={figure.expensesEgp ?? 0} /></dd>
            <CarriedCostsNote inEgp={figure.carriedInEgp} outEgp={figure.carriedOutEgp} />
          </div>
          {!!figure.otherIncomeEgp && (
            <div>
              <dt className="text-xs text-muted-foreground">{t('profitOtherIncome')}</dt>
              <dd data-testid="cycle-profit-other-income" className="text-sm text-foreground"><Money value={figure.otherIncomeEgp} /></dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}
