'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { BUSINESS_TIMEZONE, useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { manualKindOf } from '@/lib/ledger-categories';
import { intlFor, useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog } from '@/components/ui/dialog';
import { EffectPanel } from '@/components/ui/form-parts';
import { ArrowDownRight, ArrowUpRight, ChevronDown, Edit, RotateCcw } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { entryTouches, movesNoCash, type TouchingEntry } from './entry-touches';

export interface ViewedEntry extends TouchingEntry {
  id: string;
  amount: number | string;
  currency: string;
  fxRateToEgp?: number | string | null;
  relatedId?: string | null;
  reason?: string | null;
  occurredOn?: string | null;
  originalAmount?: number | string | null;
  originalCurrency?: string | null;
  createdAt: string;
}

/**
 * One ledger entry (owner's pick 2026-12-27, "With what it changed"): the
 * amount first, then what it is beside what it touches, said only from the
 * entry's own fields (`entry-touches.ts`). The codes and ids are one tap away.
 * It draws the entry and names what may be done; the page does it.
 */
export function LedgerEntryView({
  entry: e,
  typeLabel,
  categoryLabel,
  addedBy,
  onClose,
  onEdit,
  onReverse,
}: {
  entry: ViewedEntry;
  typeLabel: string;
  categoryLabel: string;
  /** Who recorded it; null when that is not known. */
  addedBy: string | null;
  onClose: () => void;
  /** Left out when this reader, or this entry, may not. */
  onEdit?: () => void;
  onReverse?: () => void;
}) {
  const t = useTranslations('ledger');
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();

  const inflow = e.direction === 'INFLOW';
  const Arrow = inflow ? ArrowUpRight : ArrowDownRight;
  // "Money out" only where the business's money moved; otherwise which side of the books it is on.
  const direction = movesNoCash(e) ? t(inflow ? 'inflow' : 'outflow') : t(inflow ? 'moneyIn' : 'moneyOut');
  const { profit, lines } = entryTouches(e);
  const { tag, numberingSystem } = intlFor(locale);
  // `occurredOn` is a calendar day; `createdAt` an instant, on Cairo's calendar.
  const month = new Intl.DateTimeFormat(tag, {
    numberingSystem,
    timeZone: e.occurredOn ? 'UTC' : BUSINESS_TIMEZONE,
    month: 'long',
    year: 'numeric',
  }).format(new Date(e.occurredOn ?? e.createdAt));
  const partner = e.paidBy?.partner?.displayName ?? '—';
  const related = e.relatedType && e.relatedId ? codeLabel('referenceType', e.relatedType) : null;
  const runningCost = manualKindOf(e.category) === 'EXPENSE' && !e.cycle;
  const rate = e.fxRateToEgp == null ? null : Number(e.fxRateToEgp);

  const cycle = e.cycle && (
    <Link href={`/cycles/${e.cycle.id}/details`} className="font-mono text-info underline-offset-2 hover:underline">
      <bdi>{e.cycle.code}</bdi>
    </Link>
  );
  const touched: ReactNode = e.cycle
    ? t.rich(profit ? 'touch.cycleProfitLink' : 'touch.cycleLink', { cycle: () => cycle })
    : profit
      ? t('touch.netProfit', { month })
      : (related ?? t('touch.none'));

  const facts: [label: string, value: ReactNode][] = [
    [t('entryNo'), <bdi key="id" className="font-mono">{e.id}</bdi>],
    [t('addedOn'), formatDate(e.createdAt, { includeTime: true })],
    [t('type'), typeLabel],
    [t('category'), <bdi key="category">{categoryLabel}</bdi>],
    [t('cycle'), e.cycle ? <bdi key="cycle">{e.cycle.code}</bdi> : '—'],
    [t('createdBy'), addedBy ? <bdi key="by">{addedBy}</bdi> : '—'],
    [t('fxRate'), rate === null ? '—' : <bdi key="rate" dir="ltr">{formatNumber(rate, { maximumFractionDigits: 6 })}</bdi>],
    [t('relatedTo'), related ? <span key="related">{related} <bdi className="font-mono">({e.relatedId})</bdi></span> : '—'],
  ];

  const button = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border bg-card px-4 text-sm font-semibold max-sm:flex-1 sm:min-h-10';
  return (
    <Dialog
      title={<bdi>{categoryLabel}</bdi>}
      titleEnd={
        <span
          data-testid="ledger-view-direction"
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
            inflow ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive',
          )}
        >
          <Arrow className="size-3.5" />
          {direction}
        </span>
      }
      description={
        <span className="flex flex-wrap gap-x-1.5 [overflow-wrap:anywhere]">
          <span>{formatDate(e.occurredOn ?? e.createdAt)}</span>
          {addedBy && <span>· {t.rich('viewAddedBy', { name: () => <bdi>{addedBy}</bdi> })}</span>}
        </span>
      }
      onClose={onClose}
      cardProps={{ 'data-testid': 'ledger-entry-view' }}
      footer={
        (onEdit || onReverse) && (
          <div className="flex w-full justify-end gap-2">
            {onReverse && (
              <button type="button" onClick={onReverse} className={cn(button, 'border-destructive/30 text-destructive hover:bg-destructive/10')}>
                <RotateCcw className="size-4" />
                {t('reverse')}
              </button>
            )}
            {onEdit && (
              <button type="button" onClick={onEdit} className={cn(button, 'border-border text-foreground hover:bg-muted')}>
                <Edit className="size-4" />
                {t('edit')}
              </button>
            )}
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div>
          <p
            data-testid="ledger-view-amount"
            className={cn(
              'font-display text-[clamp(1.75rem,9vw,2.75rem)] leading-tight font-extrabold tabular-nums',
              inflow ? 'text-success' : 'text-destructive',
            )}
          >
            <span dir="ltr" style={{ unicodeBidi: 'isolate' }}>
              {inflow ? '+' : ''}
              <Money
                value={Number(e.amount) * (inflow ? 1 : -1)}
                currency={e.currency}
                currencyClassName="font-sans text-sm font-semibold text-muted-foreground"
              />
            </span>
          </p>
          {e.originalAmount != null && e.originalCurrency && (
            <p data-testid="ledger-view-original" className="flex flex-wrap gap-x-1.5 text-sm text-muted-foreground">
              <span>{t('originalAmount')}</span>
              <Money value={e.originalAmount} currency={e.originalCurrency} className="font-semibold text-foreground" />
              {rate !== null && (
                <span>
                  {t.rich('viewAtRate', { rate: () => <bdi dir="ltr">{formatNumber(rate, { maximumFractionDigits: 6 })}</bdi> })}
                </span>
              )}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Box label={t('viewWhatItIs')} testId="ledger-view-is" title={runningCost ? t('viewRunningCost', { type: typeLabel }) : typeLabel}>
            {e.reversalOfId && <p>{t('viewUndo')}</p>}
            {e.reason ? (
              <p dir="auto" className="whitespace-pre-line">
                {e.reason}
              </p>
            ) : (
              <p>{t('viewNoNote')}</p>
            )}
            {e.paidBy && <p>{t.rich('paidByTagRich', { partner: () => <bdi>{partner}</bdi> })}</p>}
          </Box>
          <Box label={t('viewWhatItTouches')} testId="ledger-view-touches" title={touched}>
            {lines.map((line) => (
              <p key={line} data-line={line}>
                {line === 'paidBy' ? t('paidByHint', { partner }) : t(`touch.${line}`, { month, partner })}
              </p>
            ))}
            {related && touched !== related && (
              <p>
                {t('relatedTo')}: {related}
              </p>
            )}
          </Box>
        </div>

        <Collapsible>
          <CollapsibleTrigger
            data-testid="ledger-view-details"
            className="group inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground sm:min-h-8"
          >
            {t('viewDetails')}
            <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <dl className="divide-y divide-border border-t border-border text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 py-2">
                  <dt className="shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 text-end font-medium text-foreground [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </Dialog>
  );
}

function Box({ label, title, testId, children }: { label: string; title: ReactNode; testId: string; children: ReactNode }) {
  return (
    <EffectPanel testId={testId} className="space-y-1 [overflow-wrap:anywhere]">
      <h3 className="text-[13px] font-semibold text-muted-foreground">{label}</h3>
      <p className="text-base leading-snug font-semibold text-foreground">{title}</p>
      <div className="space-y-1 text-[13px] text-muted-foreground">{children}</div>
    </EffectPanel>
  );
}
