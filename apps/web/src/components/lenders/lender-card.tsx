'use client';

import { useTranslations } from 'next-intl';
import type { FinancingView } from '@/components/lenders/lender-dialogs';
import { InPounds, StandingPill, type LenderStanding } from '@/components/lenders/lender-standing';
import { LenderLink } from '@/components/ui/entity-link';
import { EffectBar } from '@/components/ui/form-parts';
import { Banknote } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import { initials } from '@/lib/initials';

export interface LenderRow extends LenderStanding {
  id: string;
  name: string;
  phone: string | null;
  financingCount: number;
  /** What a repayment can be recorded on, as their own page lists it. */
  open: FinancingView[];
}

const SHELL = 'flex flex-col overflow-hidden rounded-xl border border-border bg-card';
const ACTION =
  'inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted sm:min-h-9';

/** A friend who paid a supplier for us (owner 2026-12-24, design A): what is left, how far it is repaid, what is next. */
export function LenderCard({ lender, onRepay }: { lender: LenderRow; /** Left out for a reader who may not. */ onRepay?: () => void }) {
  const t = useTranslations('lenders');
  const percent = lender.repaidPercent;
  return (
    <article data-testid="lender-card" className={SHELL}>
      <div className="flex-1 space-y-3 p-4">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-[42px] shrink-0 items-center justify-center rounded-lg bg-primary/12 font-display text-lg font-extrabold text-primary"
          >
            {initials(lender.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-snug font-bold text-foreground [overflow-wrap:anywhere]">
              <LenderLink id={lender.id} name={lender.name} />
            </p>
            <StandingPill of={lender} />
          </div>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('owed')}</p>
          <div data-testid="lender-card-owed" className="flex flex-wrap gap-x-4 font-display text-2xl leading-tight font-extrabold tabular-nums text-foreground">
            {lender.owed.length === 0
              ? t('nothingOwed')
              : lender.owed.map((o) => <Money key={o.currency} value={o.owed} currency={o.currency} />)}
          </div>
          <p className="text-xs text-muted-foreground">
            <InPounds of={lender} today />
          </p>
        </div>
        {percent !== null && (
          <div className="space-y-2">
            <EffectBar parts={[{ value: percent, tone: 'good' }]} total={100} />
            <p className="text-xs text-muted-foreground">{t('percentRepaid', { percent })}</p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {t('paidForCount', { count: lender.financingCount })}
          {lender.phone && (
            <>
              {' · '}
              <span dir="ltr">{lender.phone}</span>
            </>
          )}
        </p>
      </div>
      <div className="border-t border-border px-4 py-3">
        {onRepay && lender.open.length > 0 ? (
          <button type="button" data-testid="card-record-repayment" onClick={onRepay} className={ACTION} aria-label={`${t('recordRepayment')}: ${lender.name}`}>
            <Banknote aria-hidden="true" className="size-4.5" />
            {t('recordRepayment')}
          </button>
        ) : (
          <Link href={`/lenders/${lender.id}`} className={ACTION} aria-label={`${t('openLender')}: ${lender.name}`}>
            {t('openLender')}
          </Link>
        )}
      </div>
    </article>
  );
}

/** Traced from the card above, for the usual friend: one currency owed, part repaid. Change one, change the other. */
export function LenderCardSkeleton() {
  return (
    <div data-testid="skeleton-row" className={SHELL}>
      <div className="flex-1 space-y-3 p-4">
        <div className="flex items-start gap-3">
          <Skeleton className="size-[42px] shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <SkeletonText className="w-2/5" />
            <Skeleton className="h-5 w-32 rounded-full" />
          </div>
        </div>
        <div>
          <SkeletonText size="xs" className="w-16" />
          <Skeleton className="h-[30px] w-36 rounded" />
          <SkeletonText size="xs" className="w-36" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-1.5 w-full rounded-full" />
          <SkeletonText size="xs" className="w-20" />
        </div>
        <SkeletonText size="xs" className="w-40" />
      </div>
      <div className="border-t border-border px-4 py-3">
        <Skeleton className="h-11 w-full rounded-lg sm:h-9" />
      </div>
    </div>
  );
}
