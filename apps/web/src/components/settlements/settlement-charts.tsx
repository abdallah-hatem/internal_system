'use client';

import { useTranslations } from 'next-intl';
import { Money } from '@/components/ui/money';
import { cn } from '@/lib/utils';
import type { ParticipantRow } from './settlement-participants';

type Amount = number | string | null | undefined;
interface Figures {
  revenueEgp?: Amount;
  cogsEgp?: Amount;
  expensesEgp?: Amount;
  grossProfitEgp?: Amount;
}

function value(raw: Amount) {
  return raw == null || !Number.isFinite(Number(raw)) ? null : Number(raw);
}

// Plot on a shared signed axis so losses extend past zero and credits increase profit.
export function waterfallSteps(figures: Figures) {
  const revenue = value(figures.revenueEgp);
  const cogs = value(figures.cogsEgp);
  const expenses = value(figures.expensesEgp);
  const profit = value(figures.grossProfitEgp);
  const afterGoods = revenue == null || cogs == null ? null : revenue - cogs;
  const steps = [
    { label: 'revenue', start: 0, amount: revenue, color: 'bg-chip-success' },
    { label: 'cogs', start: revenue, amount: cogs == null ? null : -cogs, color: 'bg-chip-destructive' },
    { label: 'netCosts', start: afterGoods, amount: expenses == null ? null : -expenses, color: 'bg-chip-warning' },
    {
      label: 'profit',
      start: 0,
      amount: profit,
      color: profit != null && profit < 0 ? 'bg-chip-destructive' : 'bg-chip-info',
    },
  ] as const;
  const points = steps.flatMap(({ start, amount }) => (start == null || amount == null ? [] : [start, start + amount]));
  const low = Math.min(0, ...points);
  const span = Math.max(0, ...points) - low || 1;
  return steps.map(({ label, start, amount, color }) => ({
    label,
    color,
    amount: amount === 0 ? 0 : amount,
    zero: (-100 * low) / span,
    offset: start == null || amount == null ? 0 : (100 * (Math.min(start, start + amount) - low)) / span,
    width: start == null || amount == null ? 0 : (100 * Math.abs(amount)) / span,
  }));
}

export function SettlementWaterfall({ figures }: { figures: Figures }) {
  const t = useTranslations('settlementsPage');
  return (
    <section data-testid="settlement-waterfall" className="@container space-y-4 p-4 sm:p-5">
      <h3 className="text-sm font-bold">{t('waterfall')}</h3>
      <dl className="space-y-3">
        {waterfallSteps(figures).map((step) => (
          <div
            key={step.label}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm @lg:grid-cols-[9rem_minmax(0,1fr)_10rem]"
          >
            <dt className={step.label === 'profit' ? 'font-bold' : 'text-muted-foreground'}>{t(step.label)}</dt>
            <dd className="contents">
              <span
                aria-hidden="true"
                className="relative col-span-2 row-start-2 h-3 overflow-hidden rounded bg-muted @lg:col-span-1 @lg:col-start-2 @lg:row-start-1 @lg:h-5"
              >
                <span
                  className={cn('absolute inset-y-0 rounded', step.color)}
                  style={{ insetInlineStart: step.offset + '%', width: step.width + '%' }}
                />
                {step.zero > 0 && (
                  <span
                    className="absolute inset-y-0 w-px bg-foreground/50"
                    style={{ insetInlineStart: step.zero + '%' }}
                  />
                )}
              </span>
              <span
                className={cn(
                  'text-end font-semibold tabular-nums',
                  step.label === 'profit' && 'font-bold',
                  step.label === 'profit' && step.amount != null && step.amount < 0 && 'text-destructive',
                )}
              >
                {step.amount == null ? '—' : <Money value={step.amount} />}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const tones = ['bg-chip-primary', 'bg-chip-info', 'bg-chip-success', 'bg-chip-stock', 'bg-chip-warning'];
export function ProfitSplit({ rows }: { rows: ParticipantRow[] }) {
  const t = useTranslations('settlementsPage');
  // Investor shares already exclude the fee. Add the received fee to the partner only.
  const shares = rows.map((r) => ({
    ...r,
    share: Math.round((r.share + (r.fee - r.feeCharged)) * 100) / 100,
  }));
  if (!shares.length) return null;
  const sum = shares.reduce((acc, r) => acc + Math.abs(r.share), 0);
  // Mixed signs cannot be represented by one part-to-whole bar.
  const mixed = shares.some((r) => r.share < 0) && shares.some((r) => r.share > 0);
  return (
    <section data-testid="profit-split" className="space-y-3 border-y border-border p-4 sm:p-5">
      <h3 className="text-sm font-bold">{t('splitTitle')}</h3>
      {sum > 0 && !mixed && (
        <div aria-hidden="true" className="flex h-5 overflow-hidden rounded-md">
          {shares.map((r, i) => (
            <span
              key={r.key}
              className={cn('min-w-0 border-e border-card last:border-0', tones[i % tones.length])}
              style={{ width: (100 * Math.abs(r.share)) / sum + '%', display: r.share === 0 ? 'none' : undefined }}
            />
          ))}
        </div>
      )}
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
        {shares.map((r, i) => (
          <li key={r.key} className="flex min-w-0 flex-wrap items-center gap-2">
            <span className={cn('size-2.5 shrink-0 rounded-sm', tones[i % tones.length])} />
            <bdi className="break-all text-muted-foreground">{r.name ?? t('unknownParticipant')}</bdi>
            {r.exited && <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">{t('exitedTag')}</span>}
            <Money value={r.share} className={cn('font-semibold tabular-nums', r.share < 0 && 'text-destructive')} />
          </li>
        ))}
      </ul>
    </section>
  );
}
