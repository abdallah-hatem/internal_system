'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { cn } from '@/lib/utils';
import { Banknote, ChevronDown, Receipt } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { useDateFormat } from '@/lib/dates';
import { PayoutBreakdownView, type PayoutBreakdown } from '@/components/settlements/payout-breakdown';

/**
 * One person's payouts, each able to explain itself (§8 "a payout explains
 * itself", L7). The breakdown is the settlement's own — the API sends the very
 * lines the settlement screen shows, limited to this person's.
 */

export interface PartnerPayout {
  settlementId: string;
  cycleId: string;
  cycleCode: string;
  paidAt: string | null;
  breakdown: PayoutBreakdown;
}

export function payoutAmount(payout: PartnerPayout) {
  return payout.breakdown.participants.reduce((sum, line) => sum + Number(line.paidEgp), 0);
}

export function PayoutHistory({
  payouts,
  name,
  runningCosts = 0,
}: {
  payouts: PartnerPayout[];
  name: string;
  runningCosts?: number;
}) {
  const t = useTranslations('partners');
  const { formatDate } = useDateFormat();
  const [open, setOpen] = useState<string | null>(null);
  const total = payouts.reduce((sum, payout) => sum + Math.round(payoutAmount(payout) * 100), 0) / 100;
  const hasRemainder = payouts.some((p) =>
    p.breakdown.participants.some((line) => Number(line.leftInRemainderEgp) < 0),
  );

  return (
    <section
      data-testid="payout-card"
      className="min-w-0 overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-success bg-card"
    >
      <div className="space-y-4 p-4 sm:p-5">
        <h2 className="flex items-center gap-3 font-bold">
          <span className="grid size-9 place-items-center rounded-lg bg-success/10 text-success">
            <Banknote aria-hidden="true" className="size-5" />
          </span>
          {t('payoutHistory')}
        </h2>
        {payouts.length ? (
          <div className="rounded-xl border border-border bg-background/60 p-4">
            <p className="text-xs font-semibold text-muted-foreground">{t('totalPayouts')}</p>
            <p
              data-testid="payout-total"
              className="mt-1 font-display text-3xl font-extrabold leading-tight tabular-nums"
            >
              <Money value={total} currencyClassName={STAT_CURRENCY} />
            </p>
            {hasRemainder && <p className="mt-1 text-xs text-muted-foreground">{t('beforeRemainders')}</p>}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border p-5 text-center">
            <p className="text-sm font-semibold">{t('noPayouts')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t('payoutEmptyHint')}</p>
          </div>
        )}
      </div>
      {payouts.length > 0 && (
        <>
          <h3 className="flex items-center gap-2 border-t border-border bg-muted/40 px-4 py-3 text-sm font-bold sm:px-5">
            {t('payoutEntries')}
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
              {payouts.length}
            </span>
          </h3>
          <ul data-testid="payout-history" className="divide-y divide-border">
            {payouts.map((p) => {
              const expanded = open === p.settlementId;
              const panelId = 'payout-' + p.settlementId;
              return (
                <li key={p.settlementId} data-settlement={p.settlementId}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    onClick={() => setOpen(expanded ? null : p.settlementId)}
                    className="flex w-full cursor-pointer items-center gap-3 px-4 py-4 text-start transition-colors hover:bg-muted/50 focus-visible:outline-offset-[-3px] sm:px-5"
                  >
                    <span className="hidden size-8 shrink-0 place-items-center rounded-full bg-success/10 text-success sm:grid">
                      <Receipt aria-hidden="true" className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
                      <span className="flex flex-col gap-1">
                        <bdi dir="ltr" className="font-mono text-sm font-semibold">
                          {p.cycleCode}
                        </bdi>
                        <span className="text-xs text-muted-foreground">
                          {p.paidAt ? t('paidOn', { date: formatDate(p.paidAt) }) : t('payoutPaid')}
                        </span>
                      </span>
                      <span className="flex flex-col gap-1 sm:items-end">
                        <Money value={payoutAmount(p)} className="text-sm font-bold tabular-nums text-success" />
                        <span className="text-xs font-medium text-muted-foreground">{t('showBreakdown')}</span>
                      </span>
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        'size-4 shrink-0 text-muted-foreground transition-transform',
                        expanded && 'rotate-180',
                      )}
                    />
                  </button>
                  <div
                    hidden={!expanded}
                    id={panelId}
                    className="border-t border-border bg-muted/25"
                  >
                    {expanded && (
                      <PayoutBreakdownView
                        breakdown={p.breakdown}
                        status="PAID"
                        names={Object.fromEntries(p.breakdown.participants.map((line) => [line.participantId, name]))}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {runningCosts !== 0 && (
        <p className="border-t border-border p-4 text-xs text-muted-foreground sm:px-5">
          {t('runningCosts')} <Money value={runningCosts} /> · {t('runningCostsHint')}
        </p>
      )}
    </section>
  );
}
