'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Money } from '@/components/ui/money';
import { CURRENCY_PX, EM_PER_CHAR, STAT_CURRENCY } from '@/components/ui/stat-head';
import { initials } from '@/lib/initials';
import { formatAmount } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { ExitedLine, RemainderLines, type ParticipantPayout } from './payout-breakdown';

/**
 * Who gets what from one settlement: a card each, what he is paid large, and
 * the lines that make it (owner 2026-12-27, "Payout cards").
 */

export interface SettlementLine {
  id: string;
  component: string;
  amount: string | number;
  participant: {
    id: string;
    participantType: string;
    /** Paid out and taken off the cycle before it settled (§8, 2026-11-27). */
    exitedOn?: string | null;
    partner?: { id?: string; email?: string; partner?: { displayName?: string } } | null;
    investor?: { email?: string; partner?: { displayName?: string } } | null;
  };
}

export interface ParticipantRow {
  key: string;
  name: string | null;
  isInvestor: boolean;
  /** Paid out and removed before the cycle settled (§8, 2026-11-27): he is paid nothing here. */
  exited: boolean;
  capital: number;
  share: number;
  feeCharged: number;
  fee: number;
  /** A core partner's share of the running costs taken from this payout (§8), negative. */
  runningCosts: number;
  /** Profit he took before settlement, and anything owed from an earlier payout (§8, 2026-11-08), negative. */
  profitDrawn: number;
  /** Capital he took back before settlement (§8, 2026-11-08), negative. */
  capitalTakenEarly: number;
  /**
   * What his draws came to beyond this payout: owed, and taken off his next
   * payout — the payout shows 0, never below zero because of draws.
   */
  owed: number;
  payout: number;
}

// Prefer a real name over a login address, whichever role the participant
// holds; an investor may also have a partner record.
const nameOf = (l: SettlementLine) =>
  l.participant?.partner?.partner?.displayName ||
  l.participant?.investor?.partner?.displayName ||
  l.participant?.partner?.email ||
  l.participant?.investor?.email ||
  null;

/** Group the lines by participant so each person reads as one row. */
export function participantRows(lines: SettlementLine[]): ParticipantRow[] {
  const byParticipant = new Map<string, SettlementLine[]>();
  for (const l of lines) {
    const k = l.participant?.id ?? l.id;
    byParticipant.set(k, [...(byParticipant.get(k) ?? []), l]);
  }

  return [...byParticipant.entries()].map(([key, group]) => {
    const pick = (c: string) =>
      Number(group.find((l) => l.component === c)?.amount ?? 0);
    const capital = pick('CAPITAL_RETURN');
    // PROFIT_SHARE is already net of any investor fee, so the INVESTOR_FEE
    // line is shown for transparency but must not be subtracted again when
    // totalling the payout.
    const share = pick('PROFIT_SHARE');
    const feeCharged = pick('INVESTOR_FEE');
    const feeReceived = pick('INVESTOR_FEE_RECEIVED');
    // Running costs come out of a core partner's payout (§8, 2026-12-22).
    const runningCosts = pick('RUNNING_COSTS');
    // Profit taken before settlement comes off the payout (§8, 2026-11-08).
    const profitDrawn = pick('PROFIT_DRAWN');
    // Capital taken back early comes off his capital back, the split untouched.
    const capitalTakenEarly = pick('CAPITAL_TAKEN_EARLY');
    const payable =
      capital + share + feeReceived + runningCosts + profitDrawn + capitalTakenEarly;
    const owed = owedAfterPayout(payable, -(profitDrawn + capitalTakenEarly));
    return {
      key,
      name: nameOf(group[0]),
      isInvestor: group[0].participant?.participantType === 'TEMP_INVESTOR',
      exited: !!group[0].participant?.exitedOn,
      capital,
      share,
      feeCharged,
      fee: feeCharged + feeReceived,
      runningCosts,
      profitDrawn,
      capitalTakenEarly,
      owed,
      // To the piastre: -3,000.10 + 3,000.10 must read 0, not -0.00.
      payout: Math.round((payable + owed) * 100) / 100 || 0,
    };
  });
}

/**
 * What a partner still owes after a payout that came to less than he had
 * already taken — the API's `owedAfterPayout` (common/profit-draws.ts), read
 * the same way: the part of a negative payout his draws account for, never
 * more than he drew, so a loss beyond that stays what it always was. Zero when
 * the payout covers the draws. `drawn` is positive.
 */
export function owedAfterPayout(payable: number, drawn: number): number {
  if (payable >= 0 || drawn <= 0) return 0;
  return Math.min(-payable, drawn);
}

const round2 = (n: number) => Math.round(n * 100) / 100 || 0;

export interface PayoutLine {
  key: 'capital' | 'share' | 'fee' | 'feeReceived' | 'running' | 'drawn' | 'capitalEarly' | 'remainderOwed';
  amount: number;
}

/**
 * One participant's payout and the lines behind it. The breakdown's figures
 * where the settlement carries one: it knows what paying today would take for
 * running costs, and a capital share that never arrived. The settlement's own
 * lines otherwise. The lines, plus what he owes, add up to what he is paid.
 */
export function payoutOf(r: ParticipantRow, p?: ParticipantPayout): { paid: number; owed: number; lines: PayoutLine[] } {
  const all: PayoutLine[] = p
    ? [
        { key: 'capital', amount: Number(p.capitalBackEgp) },
        { key: 'share', amount: Number(p.profitShareEgp) },
        { key: 'fee', amount: Number(p.investorFeeEgp) },
        { key: 'feeReceived', amount: Number(p.feeReceivedEgp) },
        { key: 'running', amount: Number(p.runningCostsEgp) },
        { key: 'drawn', amount: Number(p.profitDrawnEgp ?? 0) },
        { key: 'capitalEarly', amount: Number(p.capitalTakenEarlyEgp ?? 0) },
        { key: 'remainderOwed', amount: Number(p.remainderOwedEgp ?? 0) },
      ]
    : [
        { key: 'capital', amount: r.capital },
        // The share stored is after the fee; shown before it, with the fee under it.
        { key: 'share', amount: round2(r.share - r.feeCharged) },
        { key: 'fee', amount: r.feeCharged },
        { key: 'feeReceived', amount: round2(r.fee - r.feeCharged) },
        { key: 'running', amount: r.runningCosts },
        { key: 'drawn', amount: r.profitDrawn },
        { key: 'capitalEarly', amount: r.capitalTakenEarly },
      ];
  return {
    paid: p ? Number(p.paidEgp) : r.payout,
    owed: p ? Number(p.owedEgp ?? 0) : r.owed,
    // Capital and profit always; the rest only when there is some.
    lines: all.filter((l) => l.key === 'capital' || l.key === 'share' || l.amount !== 0),
  };
}

const lineTone = ({ key, amount }: PayoutLine) =>
  key === 'capital' || amount === 0 ? 'text-foreground' : amount < 0 ? 'text-destructive' : 'text-success';

export function SettlementParticipants({
  lines,
  status,
  breakdown = [],
  remainderCode = null,
}: {
  lines: SettlementLine[];
  status: string;
  /** Each participant's payout as the API worked it out; absent on an older settlement. */
  breakdown?: ParticipantPayout[];
  remainderCode?: string | null;
}) {
  const t = useTranslations('settlementsPage');
  const open = status === 'DRAFT' || status === 'APPROVED';
  const headline = open ? t('wouldBePaid') : status === 'PAID' ? t('paidOut') : t('payout');

  const label = (l: PayoutLine, p?: ParticipantPayout): string => {
    switch (l.key) {
      case 'capital':
        return t('capitalBack');
      case 'share':
        return p?.sharePct == null ? t('profit') : t('profitPct', { pct: p.sharePct });
      case 'fee':
        return t('fee');
      case 'feeReceived':
        return t('investorFeeReceived');
      case 'running':
        return t('runningCosts');
      case 'drawn':
        return t('profitTaken');
      case 'capitalEarly':
        return t('capitalTakenBack');
      case 'remainderOwed':
        return t('remainderOwedLine');
    }
  };
  const note = (l: PayoutLine, r: ParticipantRow, p?: ParticipantPayout): ReactNode => {
    if (l.key === 'fee') return t.rich('afterFee', { amount: () => <Money value={r.share} /> });
    if (l.key !== 'running') return null;
    if (p?.runningCostsStatus === 'projected') return t('runningCostsProjected');
    if (p?.runningCostsStatus === 'released') return t('runningCostsReleased');
    return null;
  };

  return (
    <ul
      data-testid="settlement-participants-cards"
      className="grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-3.5"
    >
      {participantRows(lines).map((r) => {
        const p = breakdown.find((b) => b.participantId === r.key);
        const { paid, owed, lines: made } = payoutOf(r, p);
        const name = r.name ?? t('unknownParticipant');
        return (
          <li
            key={r.key}
            data-testid="payout-card"
            data-participant={r.key}
            className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4"
          >
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 font-display text-lg font-extrabold text-primary"
              >
                {initials(r.name ?? '')}
              </span>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="min-w-0 text-sm font-bold text-foreground [overflow-wrap:anywhere]">
                  <bdi>{name}</bdi>
                </h3>
                {r.isInvestor && (
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">{t('investor')}</span>
                )}
                {r.exited && (
                  <span data-testid="settlement-exited" className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                    {t('exitedTag')}
                  </span>
                )}
              </div>
            </div>
            <div className="@container">
              <p className="text-[13px] font-semibold text-muted-foreground">{headline}</p>
              <p
                data-testid="payout-amount"
                className={cn(
                  'flex h-9 items-center font-display font-extrabold whitespace-nowrap tabular-nums',
                  paid < 0 ? 'text-destructive' : status === 'REVERSED' ? 'text-muted-foreground' : 'text-foreground',
                )}
                style={{
                  fontSize: `min(1.875rem, calc((100cqi - ${CURRENCY_PX}px) / ${(formatAmount(paid, 'en').length * EM_PER_CHAR).toFixed(2)}))`,
                }}
              >
                <Money value={paid} currencyClassName={STAT_CURRENCY} />
              </p>
              {owed > 0 && (
                <p data-testid="payout-owed" className="text-xs text-destructive">
                  {t.rich('owesNote', { amount: () => <Money value={owed} /> })}
                </p>
              )}
              {p?.exitedOn && <ExitedLine p={p} className="mt-1" />}
            </div>
            <div className="rounded-lg bg-muted px-3.5 py-1 text-[13px]">
              <dl className="divide-y divide-border">
                {made.map((l) => {
                  const said = note(l, r, p);
                  return (
                    <div key={l.key} data-payout-line={l.key} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2.5">
                      <dt className="min-w-0 text-muted-foreground">
                        {label(l, p)}
                        {said && <span className="block text-xs">{said}</span>}
                      </dt>
                      <dd className={cn('ms-auto font-semibold whitespace-nowrap tabular-nums', lineTone(l))}>
                        <bdi dir="ltr">
                          {l.key !== 'capital' && l.amount > 0 && '+'}
                          {/* The figure above says the currency; here only a screen reader hears it. */}
                          <Money value={l.amount} currencyClassName="sr-only" />
                        </bdi>
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {p && <RemainderLines p={p} code={remainderCode} testId={`payout-remainder-${r.key}`} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
