'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { businessToday, useDateFormat } from '@/lib/dates';
import { cn } from '@/lib/utils';

/**
 * Where things stand with a friend who paid a supplier for us, as the API adds
 * it up (`common/lender-standing.ts`, BUSINESS_LOGIC §18, 2026-12-24), and the
 * pieces their card and their page both say it with.
 */

export interface CurrencyAmount {
  currency: string;
  amount: string;
}

export interface NextDue {
  dueOn: string;
  amounts: CurrencyAmount[];
}

export interface LenderStanding {
  owed: { currency: string; owed: string }[];
  /** Null when they never paid for anything. */
  repaidPercent: number | null;
  repaid: CurrencyAmount[];
  repaidEgp: string;
  /** Above zero: repaying cost more than the debt was worth when it was made. */
  exchangeDiffEgp: string;
  lastRepaidOn: string | null;
  overdueAmounts: CurrencyAmount[];
  overdueSince: string | null;
  nextDue: NextDue | null;
  owedToday: { totalEgp: string; missingRate: boolean };
}

/** Several currencies in one line: "500.00 USD + 3,500.00 AED". Never one sum. */
export function Amounts({ of }: { of: readonly CurrencyAmount[] }) {
  return of.map((a, i) => (
    <span key={a.currency}>
      {i > 0 && ' + '}
      <Money value={a.amount} currency={a.currency} />
    </span>
  ));
}

const PILL = {
  bad: 'bg-destructive/10 text-destructive',
  next: 'bg-warning/15 text-warning',
  good: 'bg-success/10 text-success',
  plain: 'bg-muted text-muted-foreground',
} as const;

export function Pill({ tone, children, testId }: { tone: keyof typeof PILL; children: ReactNode; testId?: string }) {
  return (
    <span data-testid={testId} data-tone={tone} className={cn('inline-block max-w-full rounded-full px-2 py-0.5 text-xs font-semibold', PILL[tone])}>
      {children}
    </span>
  );
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** The one thing to know about a friend: what is late, else what is next, else that it is all repaid. */
export function StandingPill({ of }: { of: LenderStanding }) {
  const t = useTranslations('lenders');
  const { formatDate } = useDateFormat();
  const today = businessToday();
  if (of.overdueSince && of.overdueAmounts.length > 0) {
    return (
      <Pill tone="bad" testId="lender-pill">
        {t.rich('overdueBy', { amount: () => <Amounts of={of.overdueAmounts} />, days: daysBetween(of.overdueSince, today) })}
      </Pill>
    );
  }
  if (of.nextDue) {
    const { dueOn, amounts } = of.nextDue;
    const amount = () => <Amounts of={amounts} />;
    return (
      <Pill tone="next" testId="lender-pill">
        {dueOn === today ? t.rich('dueToday', { amount }) : t.rich('dueOnDay', { amount, date: formatDate(dueOn) })}
      </Pill>
    );
  }
  if (of.owed.length === 0 && of.lastRepaidOn) {
    return (
      <Pill tone="good" testId="lender-pill">
        {t('repaidInFull', { date: formatDate(of.lastRepaidOn) })}
      </Pill>
    );
  }
  return null;
}

/** "about 50,860.00 EGP today", or that a currency has no rate to say it with. */
export function InPounds({ of, today }: { of: LenderStanding; today?: boolean }) {
  const t = useTranslations('lenders');
  if (of.owed.length === 0) return null;
  // Owed in pounds already: the same figure twice says nothing.
  if (of.owed.length === 1 && of.owed[0].currency === 'EGP') return null;
  if (of.owedToday.missingRate) return t('noRate');
  const amount = () => <Money value={of.owedToday.totalEgp} currency="EGP" />;
  return today ? t.rich('aboutToday', { amount }) : t.rich('about', { amount });
}

/** One of the figures along the top: what it is, how much, and a line under it. */
export function FigureCard({
  label,
  hint,
  tone = 'plain',
  testId,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  tone?: 'plain' | 'bad' | 'good' | 'quiet';
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className="min-w-0 rounded-xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div
        className={cn(
          'flex flex-wrap gap-x-4 font-display text-2xl leading-tight font-extrabold tabular-nums',
          { plain: 'text-foreground', bad: 'text-destructive', good: 'text-success', quiet: 'text-muted-foreground' }[tone],
        )}
      >
        {children}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** `FigureCard`, traced. */
export function FigureCardSkeleton({ hint }: { hint?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4">
      <SkeletonText size="xs" className="w-24" />
      <Skeleton className="h-[30px] w-36 rounded" />
      {hint && <SkeletonText size="xs" className="w-28" />}
    </div>
  );
}

export const FIGURES = 'grid grid-cols-1 gap-4 sm:grid-cols-3';
