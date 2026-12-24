'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Wallet } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { cn } from '@/lib/utils';

export function FundingTitle() {
  const ta = useTranslations('accounts');
  return (
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="inline-flex size-8 items-center justify-center rounded-lg bg-info/12 text-info"
      >
        <Wallet className="size-4" />
      </span>
      <h2 className="text-sm font-bold text-foreground">{ta('fundingTitle')}</h2>
    </div>
  );
}

export function SectionHeading({ children, first }: { children: ReactNode; first?: boolean }) {
  return (
    <h3 className={cn('mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground', !first && 'mt-4')}>
      {children}
    </h3>
  );
}

/** How much of a funding target is in, in whole percent: never past 100, and 100 only once it all is. */
export const fundingPct = (paid: number, target: number) =>
  target > 0 ? Math.min(100, Math.max(0, Math.floor((paid / target) * 100))) : 0;

export function FundingProgress({
  paid,
  target,
  currency = 'EGP',
}: {
  paid: number;
  target: number;
  currency?: string;
}) {
  const t = useTranslations('fundingCard');
  const accounts = useTranslations('accounts');
  const pct = fundingPct(paid, target);
  const amount = () => <Money value={paid} currency={currency} />;
  return (
    <div className="space-y-2">
      <p data-testid="paid-of-target" className="text-lg font-bold tabular-nums text-foreground">
        {pct >= 100
          ? t.rich('putInReached', { paid: amount })
          : t.rich('putInToGo', {
              paid: amount,
              left: () => <Money value={Math.max(target - paid, 0)} currency={currency} />,
            })}
      </p>
      <div
        data-testid="funding-progress"
        className="h-2.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={accounts('fundingTitle')}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn('h-full rounded-full transition-all', pct >= 100 ? 'bg-success' : 'bg-primary')}
          style={{ width: pct + '%' }}
        />
      </div>
    </div>
  );
}
