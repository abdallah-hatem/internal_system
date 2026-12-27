'use client';

import { useTranslations } from 'next-intl';
import { FigureStrip } from '@/components/ui/figure-strip';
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
const round2 = (n: number) => Math.round(n * 100) / 100 || 0;

export interface BarPart {
  key: 'goods' | 'netCosts' | 'profit' | 'covered' | 'loss';
  amount: number;
  /** Of the whole bar, 0 to 100. */
  share: number;
}

/**
 * Where the cycle's money went, as parts of one bar that always fills.
 *
 * With a profit the whole is what came in: goods, net expenses, profit. At a
 * loss the costs are more than came in, so the whole is the costs: what the
 * money that came in covered, and the loss it did not. Net expenses below zero
 * (refunds beat costs) are money in, not a part. Null when a figure is
 * missing, when nothing moved, or when the figures do not add up to the
 * profit: no bar rather than one that lies.
 */
export function settlementBar(figures: Figures): BarPart[] | null {
  const revenue = value(figures.revenueEgp);
  const goods = value(figures.cogsEgp);
  const expenses = value(figures.expensesEgp);
  const profit = value(figures.grossProfitEgp);
  if (revenue == null || goods == null || expenses == null || profit == null) return null;
  if (revenue < 0 || goods < 0 || Math.abs(revenue - goods - expenses - profit) > 1) return null;
  const costs = goods + Math.max(0, expenses);
  const parts: Omit<BarPart, 'share'>[] =
    profit < 0
      ? [
          { key: 'covered', amount: round2(costs + profit) },
          { key: 'loss', amount: -profit },
        ]
      : [
          { key: 'goods', amount: goods },
          { key: 'netCosts', amount: expenses },
          { key: 'profit', amount: profit },
        ];
  const shown = parts.filter((p) => p.amount > 0);
  const whole = shown.reduce((sum, p) => sum + p.amount, 0);
  return whole > 0 ? shown.map((p) => ({ ...p, share: (100 * p.amount) / whole })) : null;
}

/** A whole percent that never says 0 or 100 while another part exists. */
export const wholePercent = (share: number) => (share >= 100 ? 100 : Math.min(99, Math.max(1, Math.round(share))));

const PART: Record<BarPart['key'], string> = {
  goods: 'bg-muted-foreground text-card',
  netCosts: 'bg-chip-warning text-card',
  profit: 'bg-success text-card',
  covered: 'bg-muted-foreground text-card',
  loss: 'bg-destructive text-destructive-foreground',
};

/** Revenue, costs and profit, and the bar they make. */
export function SettlementFigures({ figures }: { figures: Figures }) {
  const t = useTranslations('settlementsPage');
  const goods = value(figures.cogsEgp);
  const expenses = value(figures.expensesEgp);
  const profit = value(figures.grossProfitEgp);
  const bar = settlementBar(figures);
  const part = (key: BarPart['key']) => bar?.find((p) => p.key === key);
  const rows: { key: BarPart['key']; amount: number | null }[] = [
    { key: 'goods', amount: goods },
    { key: 'netCosts', amount: expenses },
    ...(bar ?? []).filter((p) => p.key !== 'goods' && p.key !== 'netCosts').map(({ key, amount }) => ({ key, amount })),
  ];
  return (
    <section data-testid="settlement-waterfall" className="space-y-3.5">
      <FigureStrip
        figures={[
          { key: 'revenue', label: t('revenue'), value: figures.revenueEgp },
          {
            key: 'costs',
            label: t('costs'),
            value: goods == null || expenses == null ? null : round2(goods + expenses),
            tone: goods != null && expenses != null && goods + expenses > 0 ? 'bad' : 'plain',
          },
          {
            key: 'profit',
            label: profit != null && profit < 0 ? t('loss') : t('profit'),
            value: profit,
            tone: profit == null || profit === 0 ? 'plain' : profit < 0 ? 'bad' : 'good',
          },
        ]}
      />
      {bar && (
        <div aria-hidden="true" data-testid="settlement-bar" className="flex h-11 gap-0.5 overflow-hidden rounded-lg">
          {bar.map((p) => (
            <span
              key={p.key}
              data-part={p.key}
              style={{ width: `${p.share}%` }}
              className={cn('@container flex min-w-1 items-center overflow-hidden text-[13px] font-bold whitespace-nowrap', PART[p.key])}
            >
              {/* Named inside only where the words fit; the list under the bar names every part. */}
              <span className="hidden truncate px-2.5 @[6rem]:block">
                {t(p.key)} <bdi dir="ltr">{wholePercent(p.share)}%</bdi>
              </span>
            </span>
          ))}
        </div>
      )}
      <dl className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {rows.map(({ key, amount }) => (
          <div key={key} data-cost={key} className="flex min-w-0 flex-wrap items-center gap-x-2">
            <dt className="flex items-center gap-2 text-muted-foreground">
              {part(key) && <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-sm', PART[key])} />}
              {t(key)}
            </dt>
            <dd className={cn('font-semibold tabular-nums', key === 'loss' ? 'text-destructive' : key === 'profit' ? 'text-success' : 'text-foreground')}>
              {amount == null ? '—' : <Money value={amount} />}
              {part(key) && (
                <span className="ms-1.5 font-normal text-muted-foreground">
                  <bdi dir="ltr">{wholePercent(part(key)!.share)}%</bdi>
                </span>
              )}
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
    <section data-testid="profit-split" className="space-y-3">
      <h4 className="text-sm font-bold">{t('splitTitle')}</h4>
      {sum > 0 && !mixed && (
        <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-md">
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
