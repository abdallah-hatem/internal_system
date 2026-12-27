'use client';

import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, BadgePercent, Banknote, Eye, ShoppingBag, Users, type IconComponent } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_CURRENCY, StatHead, StatHeadSkeleton, statFrame, type StatTone } from '@/components/ui/stat-head';
import { useDateFormat } from '@/lib/dates';
import { cn } from '@/lib/utils';
import type { ShopStats } from '@/shared-contract/shop-stats';
import { isolate, type StatWords } from './words';

// A row to swipe on a phone, as the dashboard's: the path to an order is on the first screen under it.
const GRID = 'phone-swipe grid grid-cols-2 gap-3 lg:grid-cols-5';
// Two to a row on a tablet: the money takes a row of its own, so none is left alone.
const LAST = 'max-lg:col-span-2';
const BODY = 'flex flex-col gap-1 px-4 pb-3.5 pt-4';
const FIGURE = 'h-8 truncate font-display text-[2rem] font-extrabold leading-none tabular-nums text-card-foreground';
const SUB = 'text-xs font-medium leading-4 text-muted-foreground';

/** The five headline figures, each against the same length of time before. */
export function Figures({ stats, words }: { stats: ShopStats; words: StatWords }) {
  const { t, count } = words;
  const { formatDate } = useDateFormat();
  const { now, before, beforeCounted, countingSince } = stats;
  // The visits of days nobody counted say nothing. Orders and sales were kept all along.
  const uncounted = countingSince && !beforeCounted ? t('notCountedBefore', { day: isolate(formatDate(countingSince)) }) : null;
  const cards: { key: string; label: string; icon: IconComponent; tone: StatTone; figure: ReactNode; was: ReactNode; change: number; note?: string | null; sub?: string }[] = [
    { key: 'visitors', label: t('visitors'), icon: Users, tone: 'owed', figure: count(now.visitors), was: count(before.visitors), change: now.visitors - before.visitors, note: uncounted },
    { key: 'visits', label: t('visits'), icon: Eye, tone: 'owed', figure: count(now.visits), was: count(before.visits), change: now.visits - before.visits, note: uncounted },
    { key: 'orders', label: t('orders'), icon: ShoppingBag, tone: 'cycle', figure: count(now.orders), was: count(before.orders), change: now.orders - before.orders },
    {
      key: 'rate',
      label: t('rate'),
      icon: BadgePercent,
      tone: 'warning',
      figure: now.ordersPer100Visits === null ? '—' : words.decimal(now.ordersPer100Visits),
      // With no visit before there was no rate to compare with, not a rate of nothing.
      was: before.ordersPer100Visits === null ? null : words.decimal(before.ordersPer100Visits),
      change: before.ordersPer100Visits === null ? 0 : (now.ordersPer100Visits ?? 0) - before.ordersPer100Visits,
      note: uncounted,
      sub: now.visits > 0 ? t('rateOf', { ordered: count(now.visitsOrdered), visits: count(now.visits) }) : undefined,
    },
    {
      key: 'sales',
      label: t('sales'),
      icon: Banknote,
      tone: 'money',
      figure: <Money value={now.salesEgp} currencyClassName={STAT_CURRENCY} />,
      was: <Money value={before.salesEgp} />,
      change: Number(now.salesEgp) - Number(before.salesEgp),
    },
  ];
  return (
    <section aria-label={t('figures')} data-testid="store-stats-figures" className={GRID}>
      {cards.map((c) => (
        <div key={c.key} data-testid={`figure-${c.key}`} className={cn(statFrame(c.tone), 'min-w-0', c.key === 'sales' && LAST)}>
          <div className={BODY}>
            <StatHead icon={c.icon} tone={c.tone} label={c.label} />
            <div className={FIGURE}>{c.figure}</div>
            {c.sub && <p className={SUB}>{c.sub}</p>}
            <p className={cn(SUB, 'flex items-start gap-1')}>
              {c.note ?? (c.was !== null && (
                <>
                  {c.change > 0 && <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-success rtl:-scale-x-100" />}
                  {c.change < 0 && <ArrowDownRight aria-hidden="true" className="size-4 shrink-0 text-destructive rtl:-scale-x-100" />}
                  <span>{t.rich('before', { value: () => c.was })}</span>
                </>
              ))}
            </p>
          </div>
        </div>
      ))}
    </section>
  );
}

export function FiguresSkeleton() {
  return (
    <SkeletonGroup testId="store-stats-figures-skeleton" className={GRID}>
      {repeat(5, (i) => (
        <div key={i} className={cn(statFrame(), 'min-w-0', i === 4 && LAST)}>
          <div className={BODY}>
            <StatHeadSkeleton />
            <SkeletonText size="lg" lineClassName="h-8" className="h-6 w-20" />
            <SkeletonText size="xs" className="w-24" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}
