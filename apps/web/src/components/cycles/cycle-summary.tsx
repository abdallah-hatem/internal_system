'use client';

import { useCallback, useState, type KeyboardEvent } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Banknote, TrendingUp, type IconComponent } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import {
  CURRENCY_PX,
  EM_PER_CHAR,
  STAT_BADGE,
  STAT_CURRENCY,
  StatHead,
  statFrame,
  signTone,
  type StatTone,
} from '@/components/ui/stat-head';
import type { CycleProfit } from './profit-card';

export type CycleDetailTab = 'overview' | 'shipment' | 'money' | 'stock' | 'timeline';
const QUERY_TABS = new Set<CycleDetailTab>(['shipment', 'money', 'stock', 'timeline']);

export function useCycleDetailTab(remainder = false): [CycleDetailTab, (next: CycleDetailTab) => void] {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const urlKey = searchParams?.get('tab') ?? '';
  const urlTab =
    remainder && !urlKey && searchParams?.has('page')
      ? 'money'
      : QUERY_TABS.has(urlKey as CycleDetailTab)
        ? (urlKey as CycleDetailTab)
        : 'overview';

  // URL-keyed optimistic tab override so tab clicks respond cleanly even in tests with mocked router.push,
  // while Back/Forward or URL changes automatically snap back to urlTab.
  const [override, setOverride] = useState<{ forUrl: string; tab: CycleDetailTab } | null>(null);
  // Discard the pending selection once navigation commits, including on browser Back.
  if (override && override.forUrl !== urlTab) setOverride(null);
  const tab = override?.forUrl === urlTab ? override.tab : urlTab;

  const setTab = useCallback(
    (next: CycleDetailTab) => {
      setOverride({ forUrl: urlTab, tab: next });
      const q = new URLSearchParams(searchParams?.toString() ?? '');
      q.delete('page');
      q.delete('part');
      if (next === 'overview') q.delete('tab');
      else q.set('tab', next);
      const qs = q.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [urlTab, searchParams, pathname, router],
  );

  return [tab, setTab];
}

export function CycleTabs({
  visibleTabs,
  tab,
  setTab,
}: {
  visibleTabs: { key: CycleDetailTab; label: string; count?: number }[];
  tab: CycleDetailTab;
  setTab: (next: CycleDetailTab) => void;
}) {
  const t = useTranslations('cycles');
  const { formatNumber } = useNumberFormat();
  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    let next = index + step;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = visibleTabs.length - 1;
    else if (!step) return;
    e.preventDefault();
    next = (next + visibleTabs.length) % visibleTabs.length;
    e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
    setTab(visibleTabs[next].key);
  };

  return (
    <div
      role="tablist"
      aria-label={t('detailTabsLabel')}
      data-testid="cycle-detail-tabs"
      className="scrollbar-clean flex gap-1 overflow-x-auto border-b border-border"
    >
      {visibleTabs.map((item, i) => {
        const active = tab === item.key;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`cycle-tab-${item.key}`}
            data-testid={`tab-${item.key}`}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => setTab(item.key)}
            onKeyDown={(e) => onTabKeyDown(e, i)}
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors',
              active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            <span>{item.label}</span>
            {item.count != null && (
              <span
                data-testid="tab-shipment-waiting"
                className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums text-muted-foreground"
              >
                {formatNumber(item.count)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function CycleResults({ profitFigure, participants }: { profitFigure?: CycleProfit; participants: number }) {
  const t = useTranslations('cycles');
  const { formatNumber } = useNumberFormat();
  const fmtMoneyText = (v: number) => formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <>
      <KpiCard
        tone="money"
        icon={Banknote}
        label={t('profitRevenue')}
        fitText={profitFigure ? fmtMoneyText(profitFigure.totalRevenue) : undefined}
        fitCurrency={!!profitFigure}
        value={
          profitFigure ? (
            <Money
              value={profitFigure.totalRevenue}
              currencyClassName={STAT_CURRENCY}
              className={profitFigure.totalRevenue > 0 ? 'text-success' : undefined}
            />
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        }
        sub={
          profitFigure ? (
            <>
              {t('profitCost')} <Money value={profitFigure.totalCost} />
            </>
          ) : (
            <>
              {t('participants')}: <bdi dir="ltr">{formatNumber(participants)}</bdi>
            </>
          )
        }
      />

      <KpiCard
        tone={signTone(profitFigure?.profit ?? 0)}
        icon={TrendingUp}
        label={t('profit')}
        badge={
          profitFigure?.roiPct != null ? (
            <span className={STAT_BADGE} dir="ltr">
              {profitFigure.roiPct}%
            </span>
          ) : undefined
        }
        fitText={profitFigure ? fmtMoneyText(profitFigure.profit) : undefined}
        fitCurrency={!!profitFigure}
        value={
          profitFigure ? (
            <Money
              value={profitFigure.profit}
              currencyClassName={STAT_CURRENCY}
              className={
                profitFigure.profit > 0 ? 'text-success' : profitFigure.profit < 0 ? 'text-destructive' : undefined
              }
            />
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        }
        sub={
          profitFigure
            ? t.rich('kpiAfterExpenses', { amount: () => <Money value={profitFigure.expensesEgp ?? 0} /> })
            : t('profitNotYet')
        }
      />
    </>
  );
}

export function KpiCard({
  tone,
  icon,
  label,
  badge,
  value,
  sub,
  fitText,
  fitCurrency = false,
}: {
  tone: StatTone;
  icon: IconComponent;
  label: string;
  badge?: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  fitText?: string;
  fitCurrency?: boolean;
}) {
  const fitted = fitText
    ? {
        fontSize: `min(2rem, calc((100cqi - ${fitCurrency ? CURRENCY_PX : 0}px) / ${(Math.max(fitText.length, 1) * EM_PER_CHAR).toFixed(2)}))`,
      }
    : undefined;
  return (
    <div data-testid="cycle-kpi-card" data-tone={tone} className={cn(statFrame(tone), 'flex min-w-0 flex-col')}>
      <div className="@container flex flex-col gap-1 px-4 pb-3.5 pt-4">
        <StatHead icon={icon} tone={tone} label={label} iconTestId="kpi-card-icon">
          {badge}
        </StatHead>
        <div
          className="h-8 truncate font-display text-[2rem] font-extrabold leading-none tabular-nums text-card-foreground"
          style={fitted}
          data-fit-chars={fitText?.length}
        >
          {value}
        </div>
        {/* On a phone the line wraps or not with the figure and the width: always two lines there, so the page
            below lands where its skeleton stood. */}
        {sub && <div className="mt-1 line-clamp-2 max-sm:min-h-8 text-xs font-medium text-muted-foreground">{sub}</div>}
      </div>
    </div>
  );
}

function stageStepIndex(originType: string, status: string): { index: number; allDone: boolean; cancelled: boolean } {
  if (status === 'CANCELLED') return { index: -1, allDone: false, cancelled: true };
  if (status === 'CLOSED') return { index: -1, allDone: true, cancelled: false };
  if (originType === 'REMAINDER') return { index: status === 'SETTLEMENT' ? 1 : 0, allDone: false, cancelled: false };
  const direct = originType === 'UAE_DIRECT';
  if (['PLANNING', 'FUNDING', 'PURCHASING', 'PREPARING'].includes(status)) {
    return { index: 0, allDone: false, cancelled: false };
  }
  if (status === 'IN_TRANSIT') return { index: 1, allDone: false, cancelled: false };
  if (status === 'ARRIVED_UAE') return { index: direct ? 0 : 2, allDone: false, cancelled: false };
  if (status === 'IN_TRANSIT_TO_EGYPT') return { index: direct ? 1 : 3, allDone: false, cancelled: false };
  if (status === 'ARRIVED_EGYPT' || status === 'VERIFICATION') {
    return { index: direct ? 2 : 4, allDone: false, cancelled: false };
  }
  if (status === 'SELLING') return { index: direct ? 3 : 5, allDone: false, cancelled: false };
  if (status === 'SETTLEMENT') return { index: direct ? 4 : 6, allDone: false, cancelled: false };
  return { index: 0, allDone: false, cancelled: false };
}

export function CycleStageTrack({
  originType,
  status,
  cancelledLabel,
}: {
  originType: string;
  status: string;
  cancelledLabel: string;
}) {
  const t = useTranslations('cycles');
  const direct = originType === 'UAE_DIRECT';
  const steps =
    originType === 'REMAINDER'
      ? [t('stepSelling'), t('stepSettlement'), t('stepClosed')]
      : direct
        ? [t('stepUae'), t('stepToEgypt'), t('stepEgypt'), t('stepSelling'), t('stepSettlement'), t('stepClosed')]
        : [
            t('stepChina'),
            t('stepToUae'),
            t('stepUae'),
            t('stepToEgypt'),
            t('stepEgypt'),
            t('stepSelling'),
            t('stepSettlement'),
            t('stepClosed'),
          ];
  const { index, allDone, cancelled } = stageStepIndex(originType, status);

  return (
    <div data-testid="cycle-stage-track" className="rounded-[10px] border border-border bg-card px-4 py-3.5">
      <div className="scrollbar-clean flex items-start gap-1.5 overflow-x-auto pb-0.5">
        {steps.map((label, i) => {
          const state = cancelled ? 'upcoming' : allDone || i < index ? 'done' : i === index ? 'now' : 'upcoming';
          return (
            <div
              key={label}
              data-testid="cycle-stage-step"
              data-state={state}
              className="flex min-w-[54px] flex-1 flex-col gap-1.5"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'h-1.5 w-full rounded-[3px]',
                  state === 'done' ? 'bg-success' : state === 'now' ? 'bg-primary' : 'border border-border bg-muted',
                )}
              />
              <span
                className={cn(
                  'truncate text-[11px] leading-tight',
                  state === 'now' ? 'font-bold text-foreground' : 'text-muted-foreground',
                )}
                title={label}
              >
                {label}
              </span>
            </div>
          );
        })}
        {cancelled && (
          <span
            data-testid="cycle-stage-cancelled"
            className="ms-1 shrink-0 rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-semibold text-destructive"
          >
            {cancelledLabel}
          </span>
        )}
      </div>
    </div>
  );
}
