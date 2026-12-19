'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Money } from '@/components/ui/money';
import { useDateFormat } from '@/lib/dates';
import { SkeletonText, repeat } from '@/components/ui/skeleton';
import { ExchangeAccountLine } from '@/components/lenders/exchange-result';
import { useCostLineLabel, type CostLineLike } from './cost-label';

/**
 * A payout explains itself (BUSINESS_LOGIC §8, owner 2026-10-11; built L7).
 *
 * The settlement card used to show one "Expenses" figure. This lays the same
 * money out line by line — the cycle's revenue, the cost of the goods, each
 * cost by kind (running costs shared to the cycle among them), its profit;
 * then for each participant his share, the investor's fee, capital back, his
 * share of the running costs on a payout that took them before 2026-11-08,
 * and what he is paid. Every figure comes from the API (`breakdown` on a settlement, read from
 * the settlement's own projection); nothing is worked out here, so it cannot
 * disagree with what was paid.
 *
 * Each money line carries `data-amount` (signed, as it moves the total) and the
 * total `data-total`, so a test can check the lines add up to what they sit
 * over — which is the promise the screen makes.
 */

export interface CycleCostLine extends CostLineLike {
  /**
   * `shared`: the cycle's part of the running costs recorded with no cycle
   * while it was selling (§8, 2026-11-08), by ledger category — a cost like
   * `charge`. `carriedOut` / `carriedIn`: part of a line that leftovers took
   * with them to another cycle, or brought from one (§8, 2026-12-01).
   */
  amountEgp: string;
}

export interface ParticipantPayout {
  participantId: string;
  type: string;
  sharePct: string | null;
  profitShareEgp: string;
  investorFeeEgp: string;
  feeReceivedEgp: string;
  capitalBackEgp: string;
  runningCostsEgp: string;
  runningCostsFrom: string | null;
  runningCostsTo: string | null;
  /**
   * Running costs left partners' payouts until 2026-11-08 (§8): `charged` and
   * `released` are those old payouts' stored lines. `projected` is no longer
   * sent — they are now a cost inside the cycle — and is not shown.
   */
  runningCostsStatus: 'charged' | 'projected' | 'released' | 'none';
  /**
   * Profit he took before settlement, and anything he still owed from an
   * earlier payout (§8, 2026-11-08), taken off this payout (negative).
   * Absent on a breakdown read before draws existed.
   */
  profitDrawnEgp?: string;
  /** Capital he took back before settlement (§8, 2026-11-08), negative. */
  capitalTakenEarlyEgp?: string;
  /** What his draws came to beyond this payout: owed, taken off his next payout (positive). */
  owedEgp?: string;
  /** What he is paid: the lines above plus what is owed — never below zero because of draws. */
  paidEgp: string;
  /** Paid out and taken off the cycle before it settled (§8, 2026-11-27): the day and what he was handed. */
  exitedOn?: string | null;
  exitPaidEgp?: string | null;
  /**
   * On a remainder's own settlement (§8, 2026-12-01): his capital share that
   * never arrived, taken off this payout (negative). Absent before remainders.
   */
  remainderOwedEgp?: string;
  /**
   * On the parent of a remainder: his capital share of it left in out of this
   * payout (negative) — `left` once paid, `projected` ("if paid today") before,
   * `none` when he has no share there.
   */
  leftInRemainderEgp?: string;
  leftInRemainderStatus?: 'left' | 'projected' | 'none';
  /** Of his share, what this payout cannot cover: still owed into the remainder. */
  stillOwedIntoRemainderEgp?: string;
  /** What he is handed: paid less what stays in the remainder. */
  handedEgp?: string;
}

export interface PayoutBreakdown {
  revenueEgp: string;
  cogsEgp: string;
  costs: CycleCostLine[] | null;
  expensesEgp: string;
  cycleProfitEgp: string;
  leftoversMovedEgp: string;
  /** The remainder these payouts fund (§8, 2026-12-01), or null. */
  remainderCode?: string | null;
  participants: ParticipantPayout[];
}

const num = (v: string | number) => Number(v);
/**
 * A date inside a translated sentence, kept whole (UI audit M7, 2026-11-06).
 * Isolated (FSI..PDI), so the bidi algorithm cannot split it against the
 * Arabic around it: it takes its own direction, "Oct 12, 2026" left to right,
 * the Arabic date right to left. Its spaces are made non-breaking, so a
 * narrow line wraps before or after it, never inside it ("2026-08- / 24)").
 */
const wholeDate = (text: string) => `\u2068${text.replace(/\s/g, '\u00a0')}\u2069`;

function Line({
  label,
  amount,
  note,
}: {
  label: string;
  amount: number;
  note?: string;
}) {
  return (
    <div data-line data-amount={amount} className="flex items-baseline justify-between gap-3 py-1">
      <dt className="min-w-0 text-muted-foreground">
        <span data-label>{label}</span>
        {note && <span className="ms-2 text-[11px] text-muted-foreground">{note}</span>}
      </dt>
      <dd className="shrink-0 whitespace-nowrap tabular-nums text-foreground">
        <Money value={amount} />
      </dd>
    </div>
  );
}

function Total({ label, amount, tone }: { label: string; amount: number; tone?: 'profit' }) {
  const color =
    tone === 'profit' ? (amount >= 0 ? 'text-success' : 'text-destructive') : 'text-foreground';
  return (
    <div
      data-total
      data-amount={amount}
      className="mt-1 flex items-baseline justify-between gap-3 border-t border-border pt-2 font-semibold"
    >
      <dt className="min-w-0 text-foreground">
        <span data-label>{label}</span>
      </dt>
      <dd className={`shrink-0 whitespace-nowrap tabular-nums ${color}`}>
        <Money value={amount} />
      </dd>
    </div>
  );
}

/**
 * Under a payout on the parent of a remainder (§8, 2026-12-01): his capital
 * share left in the remainder out of it — "if paid today" until it is paid —
 * and what he is handed; and, when the payout could not cover the share, what
 * he still owes into it. Below the payout's own total, which they start from:
 * paid − left in = handed over.
 */
function RemainderLines({ p, code }: { p: ParticipantPayout; code: string | null }) {
  const t = useTranslations('settlementsPage');
  const leftIn = num(p.leftInRemainderEgp ?? 0);
  const stillOwed = num(p.stillOwedIntoRemainderEgp ?? 0);
  if (!p.leftInRemainderStatus || p.leftInRemainderStatus === 'none' || (leftIn === 0 && stillOwed <= 0)) return null;
  const projected = p.leftInRemainderStatus === 'projected';
  return (
    <dl data-testid={`breakdown-remainder-${p.participantId}`} data-status={p.leftInRemainderStatus} className="mt-2 border-t border-dashed border-border pt-1">
      {leftIn !== 0 && (
        <>
          <div data-remainder-line="left-in" data-amount={leftIn} className="flex items-baseline justify-between gap-3 py-1">
            <dt className="min-w-0 text-muted-foreground">
              <span data-label>{code ? t('leftInRemainder', { code }) : t('leftInRemainderNoCode')}</span>
              {projected && <span className="ms-2 text-[11px] text-muted-foreground">{t('ifPaidToday')}</span>}
            </dt>
            <dd className="shrink-0 whitespace-nowrap tabular-nums text-foreground">
              <Money value={leftIn} />
            </dd>
          </div>
          <div data-remainder-line="handed" data-amount={num(p.handedEgp ?? 0)} className="flex items-baseline justify-between gap-3 py-1 font-semibold">
            <dt className="min-w-0 text-foreground">
              <span data-label>{t('handedOver')}</span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap tabular-nums text-foreground">
              <Money value={num(p.handedEgp ?? 0)} />
            </dd>
          </div>
        </>
      )}
      {stillOwed > 0 && (
        <div data-remainder-line="still-owed" data-amount={stillOwed} className="flex items-baseline justify-between gap-3 py-1">
          <dt className="min-w-0 text-muted-foreground">
            <span data-label>{t('stillOwedIntoRemainder')}</span>
          </dt>
          <dd className="shrink-0 whitespace-nowrap tabular-nums text-destructive">
            <Money value={stillOwed} />
          </dd>
        </div>
      )}
    </dl>
  );
}

/** `Line` and `Total` before their figures arrive: the same paddings, a text-sm line each. */
function LineSkeleton({ total = false, wrapsOnPhone = false }: { total?: boolean; wrapsOnPhone?: boolean }) {
  return (
    <div className={total ? 'mt-1 flex justify-between gap-3 border-t border-border pt-2' : 'flex justify-between gap-3 py-1'}>
      <div>
        <SkeletonText className="w-32" />
        {/* "Share of the cycle profit (33.33%)" takes two lines beside its figure on a phone. */}
        {wrapsOnPhone && <SkeletonText className="w-16" lineClassName="sm:hidden" />}
      </div>
      <SkeletonText className="w-20" />
    </div>
  );
}

/**
 * The breakdown below, traced, for a settlement card's skeleton: the heading,
 * the cycle's box (revenue, cost of goods, the no-other-costs note, profit) and
 * one box per participant (share, capital back, to be paid) — three, as a cycle
 * of the three partners has.
 */
export function PayoutBreakdownSkeleton({ participants = 3 }: { participants?: number }) {
  // Arabic labels are shorter: the share line does not wrap on a phone.
  const english = useLocale() !== 'ar';
  return (
    <div className="space-y-4 px-4 py-4 sm:px-5">
      <SkeletonText size="xs" className="w-40" />
      <div className="rounded-lg border border-border p-3">
        <SkeletonText size="xs" className="w-20" lineClassName="mb-1" />
        <LineSkeleton />
        <LineSkeleton />
        <div className="py-1">
          <SkeletonText size="xs" className="w-40" />
        </div>
        <LineSkeleton total />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {repeat(participants, (i) => (
          <div key={i} className="rounded-lg border border-border p-3">
            <SkeletonText className="w-24" lineClassName="mb-1" />
            <LineSkeleton wrapsOnPhone={english} />
            <LineSkeleton />
            <LineSkeleton total />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PayoutBreakdownView({
  breakdown: b,
  status,
  names,
  showCycle = true,
}: {
  breakdown: PayoutBreakdown;
  status: string;
  /** participantId → the name to head his lines with. */
  names: Record<string, string>;
  showCycle?: boolean;
}) {
  const t = useTranslations('settlementsPage');
  const { formatDate } = useDateFormat();
  const day = (iso: string) => wholeDate(formatDate(iso));
  const open = status === 'DRAFT' || status === 'APPROVED';

  const costLabel = useCostLineLabel();

  return (
    <section data-testid="payout-breakdown" className="space-y-4 px-4 py-4 text-sm sm:px-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {t('howWorkedOut')}
      </h3>

      {showCycle && (
        <div className="rounded-lg border border-border p-3">
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">{t('cycleLines')}</h4>
          <dl data-testid="breakdown-cycle">
            <Line label={t('revenue')} amount={num(b.revenueEgp)} />
            <Line label={t('cogsLine')} amount={-num(b.cogsEgp)} />
            {b.costs === null ? (
              <Line label={t('costsNotItemised')} amount={-num(b.expensesEgp)} />
            ) : b.costs.length === 0 ? (
              <p className="py-1 text-xs text-muted-foreground">{t('noCycleCosts')}</p>
            ) : (
              b.costs.map((c, i) =>
                c.kind === 'exchange' ? (
                  // A loss or a gain on repaying friends, in red or green with
                  // its sign, and why (owner 2026-11-06).
                  <ExchangeAccountLine
                    key={`${c.kind}-${i}`}
                    diffEgp={num(c.amountEgp)}
                    operatorColumn={false}
                    labelClassName="text-muted-foreground"
                    amountForTotal={-num(c.amountEgp)}
                  />
                ) : (
                  <Line
                    key={`${c.kind}-${c.cycle?.id ?? ''}-${c.of ?? ''}-${c.category ?? i}`}
                    label={costLabel(c)}
                    amount={-num(c.amountEgp)}
                  />
                ),
              )
            )}
            <Total label={t('cycleProfit')} amount={num(b.cycleProfitEgp)} tone="profit" />
          </dl>
          {num(b.leftoversMovedEgp) !== 0 && (
            <p data-testid="breakdown-leftovers" className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
              <span>{b.remainderCode ? t('leftoversKeptOpen', { code: b.remainderCode }) : t('leftoversMoved')}</span>
              <span className="whitespace-nowrap tabular-nums">
                <Money value={b.leftoversMovedEgp} />
              </span>
            </p>
          )}
        </div>
      )}

      <div className={b.participants.length > 1 ? 'grid gap-3 md:grid-cols-2' : 'grid gap-3'}>
        {b.participants.map((p) => {
          const pct = p.sharePct;
          const running = num(p.runningCostsEgp);
          return (
            <div key={p.participantId} className="rounded-lg border border-border p-3">
              <h4 className="mb-1 font-medium text-foreground">
                <bdi>{names[p.participantId] ?? t('unknownParticipant')}</bdi>
              </h4>
              {p.exitedOn && (
                <p data-testid={`breakdown-exited-${p.participantId}`} className="mb-1 text-xs text-muted-foreground">
                  {t.rich('exitedLine', {
                    day: day(p.exitedOn),
                    capital: () => <Money value={p.capitalBackEgp} />,
                    profit: () => <Money value={p.profitShareEgp} />,
                    paid: () => <Money value={p.exitPaidEgp ?? '0'} />,
                  })}
                </p>
              )}
              <dl data-testid={`breakdown-${p.participantId}`}>
                <Line
                  label={pct === null ? t('shareOfProfit') : t('shareOfProfitPct', { pct })}
                  amount={num(p.profitShareEgp)}
                />
                {num(p.investorFeeEgp) !== 0 && (
                  <Line label={t('investorFeeTaken')} amount={num(p.investorFeeEgp)} />
                )}
                {num(p.feeReceivedEgp) !== 0 && (
                  <Line label={t('investorFeeReceived')} amount={num(p.feeReceivedEgp)} />
                )}
                <Line label={t('capitalBack')} amount={num(p.capitalBackEgp)} />
                {/* Only a payout that took them (before 2026-11-08) has this line;
                    an open settlement no longer promises a deduction (§8). */}
                {(p.runningCostsStatus === 'charged' || p.runningCostsStatus === 'released') && (
                  <Line
                    label={
                      p.runningCostsFrom && p.runningCostsTo
                        ? p.runningCostsFrom === p.runningCostsTo
                          ? t('runningCostsDay', { day: day(p.runningCostsFrom) })
                          : t('runningCostsPeriod', { from: day(p.runningCostsFrom), to: day(p.runningCostsTo) })
                        : t('runningCostsLine')
                    }
                    amount={running}
                    note={p.runningCostsStatus === 'released' ? t('runningCostsReleased') : undefined}
                  />
                )}
                {num(p.profitDrawnEgp ?? 0) !== 0 && (
                  <Line label={t('profitTakenLine')} amount={num(p.profitDrawnEgp ?? 0)} />
                )}
                {num(p.capitalTakenEarlyEgp ?? 0) !== 0 && (
                  <Line label={t('capitalTakenBackLine')} amount={num(p.capitalTakenEarlyEgp ?? 0)} />
                )}
                {/* Beyond his payout: he owes it, and it comes off his next one —
                    so this payout is 0, not below it (owner 2026-11-08). */}
                {num(p.owedEgp ?? 0) > 0 && <Line label={t('owedLine')} amount={num(p.owedEgp ?? 0)} />}
                {/* On a remainder's settlement: his capital share that never arrived (§8, 2026-12-01). */}
                {num(p.remainderOwedEgp ?? 0) !== 0 && (
                  <Line label={t('remainderOwedLine')} amount={num(p.remainderOwedEgp ?? 0)} />
                )}
                <Total label={open ? t('wouldBePaid') : t('paidToHim')} amount={num(p.paidEgp)} />
              </dl>
              <RemainderLines p={p} code={b.remainderCode ?? null} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
