'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { Money } from '@/components/ui/money';
import { Dialog, DialogCancel } from '@/components/ui/dialog';
import { EXCHANGE_TONE, ExchangeAmount, exchangeResult } from '@/components/lenders/exchange-result';
import { QtyList } from '@/components/ui/form-parts';
import { cn } from '@/lib/utils';

/**
 * Why the Funding card's exchange difference is what it is (owner
 * 2026-11-14: the line "must explain WHY"). The server's breakdown
 * (`common/lender-debt.ts` `exchangeBreakdown`) — the same standing
 * repayments the card's figure sums, so the rows add up to it exactly; this
 * only lays them out: per friend's payment, one sentence of how it works,
 * then each repayment with its rate against his.
 *
 * The net leads, large, then the rate borrowed at beside the rate repaid at
 * ("Figures on top", owner 2026-12-27).
 */
export interface ExchangeBreakdown {
  financingId: string;
  lender: string;
  currency: string;
  amount: string;
  fxRateToEgp: string;
  amountEgp: string;
  paidOn: string;
  repaidEgp: string;
  exchangeDifferenceEgp: string;
  repayments: {
    id: string;
    paidOn: string;
    amountEgp: string;
    rateToEgp: string;
    cleared: string;
    exchangeDifferenceEgp: string;
  }[];
}

const num = (v: unknown) => Number(v ?? 0);

export function ExchangeBreakdownDialog({
  friends,
  totalEgp,
  breakdown,
  onClose,
}: {
  /** The friends' names, as the card's line says them. */
  friends: string;
  /** The card's figure: + a cost, − a gain. */
  totalEgp: string;
  breakdown: ExchangeBreakdown[];
  onClose: () => void;
}) {
  const t = useTranslations('fundingCard.exchangeDetails');
  const tc = useTranslations('common');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  // A rate as entered, at least two places: 15.2 reads 15.20, 15.0443 stays.
  const rate = (v: string | number) => <bdi dir="ltr">{formatNumber(num(v), { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</bdi>;

  const net = exchangeResult(totalEgp);

  return (
    <Dialog
      data-testid="exchange-breakdown"
      title={t('title')}
      subtitle={t('subtitle', { friends })}
      onClose={onClose}
      footer={<DialogCancel onClick={onClose} label={tc('close')} />}
    >
      <div className="space-y-5 py-1">
        <div data-testid="exchange-total">
          <p className="text-sm font-semibold text-muted-foreground">{t(net === 'loss' ? 'lost' : net === 'gain' ? 'gained' : 'noDifference')}</p>
          <p className="font-display text-4xl leading-tight font-extrabold sm:text-[2.75rem]">
            <ExchangeAmount diffEgp={totalEgp} />
          </p>
        </div>
        {breakdown.map((f) => {
          const rates = f.repayments.map((r) => num(r.rateToEgp));
          const low = Math.min(...rates);
          const high = Math.max(...rates);
          return (
            <section key={f.financingId} data-testid="exchange-financing" className="space-y-3">
              {/* One friend is named in the title; with more, each says whose loan it is. */}
              {breakdown.length > 1 && (
                <h3 className="text-sm font-bold text-foreground [overflow-wrap:anywhere]">
                  <bdi>{f.lender}</bdi>
                </h3>
              )}
              <div className="grid grid-cols-2 gap-3">
                <RateBox testId="exchange-borrowed" label={t('borrowedAt')}>
                  {rate(f.fxRateToEgp)}
                </RateBox>
                {rates.length > 0 && (
                  <RateBox testId="exchange-repaid" label={t('repaidAt')}>
                    {/* Repaid on several days: from the lowest rate to the highest. */}
                    <bdi dir="ltr">
                      {rate(low)}
                      {high > low && <> – {rate(high)}</>}
                    </bdi>
                  </RateBox>
                )}
              </div>
              <p data-testid="exchange-explain" className="text-xs text-muted-foreground">
                {t.rich('explain', {
                  lender: () => <bdi className="font-medium text-foreground">{f.lender}</bdi>,
                  foreign: () => <Money value={f.amount} currency={f.currency} className="text-foreground" />,
                  rate: () => rate(f.fxRateToEgp),
                  cost: () => <Money value={f.amountEgp} className="text-foreground" />,
                  pounds: () => <Money value={f.repaidEgp} className="text-foreground" />,
                  currency: f.currency,
                })}
              </p>
              <QtyList>
                {f.repayments.map((r) => {
                  const diff = num(r.exchangeDifferenceEgp);
                  const result = exchangeResult(diff);
                  return (
                    <li
                      key={r.id}
                      data-testid="exchange-row"
                      data-result={result}
                      className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3.5 py-3 text-sm"
                    >
                      <div className="min-w-0 flex-1 basis-44">
                        <p className="font-semibold text-foreground">
                          {t.rich('clearedAmount', { amount: () => <Money value={r.cleared} currency={f.currency} /> })}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {t.rich('paidOn', { day: formatDate(r.paidOn), amount: () => <Money value={r.amountEgp} /> })}
                        </p>
                        <p data-testid="exchange-row-diff" className="text-xs text-muted-foreground tabular-nums">
                          {t.rich(result, {
                            // Unsigned: the words say gained or lost; the colour is the card's.
                            amount: () => <Money value={Math.abs(diff)} className={cn('font-medium', EXCHANGE_TONE[result])} />,
                            rate: () => rate(r.rateToEgp),
                            his: () => rate(f.fxRateToEgp),
                          })}
                        </p>
                      </div>
                      <ExchangeAmount diffEgp={diff} className="ms-auto font-semibold" />
                    </li>
                  );
                })}
              </QtyList>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}

function RateBox({ label, testId, children }: { label: ReactNode; testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="min-w-0 rounded-xl bg-muted p-3.5">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="font-display text-[1.75rem] leading-tight font-extrabold tabular-nums text-foreground">{children}</p>
    </div>
  );
}
