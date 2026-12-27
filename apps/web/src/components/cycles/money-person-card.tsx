'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useDateFormat } from '@/lib/dates';
import { initials } from '@/lib/initials';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { EffectRow } from '@/components/ui/form-parts';
import { HandCoins, History, LogOut } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import type { MoneyPerson } from './money-people';
import { ShareBar, type ShareState } from './share-bar';
import type { TakePerson } from './take-money-card';

const num = (v: unknown) => Number(v ?? 0);

export const QUIET_BUTTON =
  'main-button inline-flex cursor-pointer items-center justify-center gap-1.5 border border-border bg-card text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
export const MAIN_BUTTON =
  'main-button inline-flex cursor-pointer items-center justify-center gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50';

/** As many cards to a row as leave each one readable; four go two by two. */
export const peopleGrid = (count: number) =>
  cn('grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2', count !== 2 && count !== 4 && 'xl:grid-cols-3');

/**
 * One person's money in the cycle, on one card (owner 2026-12-27, from a
 * mockup): what they put in against their share, and what they can take now.
 * It replaced three lists of the same people. Every figure is the server's;
 * the bar only scales them.
 */
export function MoneyPersonCard({
  person,
  scale,
  shareless,
  friends,
  takeLoading,
  locked,
  canTake,
  onDetails,
  onTake,
  onExit,
}: {
  person: MoneyPerson;
  /** The largest share or contribution on the cycle: every card's bar is drawn to it. */
  scale: number;
  /** There is nothing to share between the partners yet: no short, no covered. */
  shareless: boolean;
  /** The friends who paid the supplier, by name; empty when none did. */
  friends: string;
  takeLoading: boolean;
  /** Nothing can be taken from the cycle now: it is settled. */
  locked: boolean;
  /** This reader may take, and the cycle is open to it. */
  canTake: boolean;
  onDetails: () => void;
  onTake: (person: TakePerson) => void;
  onExit: (person: TakePerson) => void;
}) {
  const t = useTranslations('fundingCard');
  const tt = useTranslations('takeMoney');
  const tcy = useTranslations('cycles');
  const { formatNumber } = useNumberFormat();
  const { formatDate } = useDateFormat();
  const { putIn, participant, equal, take } = person;
  const investor = person.participantType === 'TEMP_INVESTOR';
  const exited = !!(take?.exit ?? participant?.exit);
  const pct = take?.profit?.sharePct ?? participant?.profitPct ?? null;
  const fee = participant?.investorFeePct;
  const plain = (v: string) => formatNumber(num(v), { maximumFractionDigits: 2 });
  // Only someone with an account has Details: an investor has none (owner 2026-11-14).
  const details = !investor && !!putIn;
  const takes = !exited && canTake && !!take;

  return (
    <li
      data-testid="paid-row"
      data-person={person.userId ?? undefined}
      className={cn('flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5', exited && 'opacity-75')}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex size-[42px] shrink-0 items-center justify-center rounded-lg bg-primary/12 font-display text-lg font-extrabold text-primary"
        >
          {initials(person.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="leading-snug font-bold text-foreground [overflow-wrap:anywhere]">
            <bdi data-testid="money-person-name">{person.name}</bdi>
          </p>
          <p className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground tabular-nums">
            {investor && !equal && <span data-testid="money-investor">{tt('investor')}</span>}
            {pct !== null && <span data-testid="money-pct">{tt('sharePct', { pct: plain(pct) })}</span>}
            {fee && (
              <span data-testid="money-fee">
                {tcy('fee')} {plain(fee)}%
              </span>
            )}
            {equal?.participantType === 'TEMP_INVESTOR' && <span data-testid="equal-investor">{t('equal.investor')}</span>}
          </p>
        </div>
      </div>

      {(putIn || participant) && (
        <PutIn person={person} investor={investor} scale={scale} shareless={shareless} friends={friends} />
      )}

      {take?.exit ? (
        <div data-testid="take-person-exited" data-person={take.userId} className="rounded-xl bg-muted p-3.5 text-sm">
          <p className="text-xs font-semibold text-muted-foreground">{tt('exit.exitedBadge')}</p>
          <p data-testid="take-exited-line" className="mt-1 text-foreground">
            {tt.rich('exit.exitedLine', {
              day: formatDate(take.exit.exitedOn),
              paid: () => <Money value={take.exit!.paidEgp} className="font-semibold" />,
            })}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {tt.rich('exit.exitedParts', {
              capital: () => <Money value={take.exit!.capitalEgp} />,
              profit: () => <Money value={take.exit!.profitEgp} />,
            })}
          </p>
        </div>
      ) : participant?.exit ? (
        <p data-testid="investor-exited" className="rounded-xl bg-muted p-3.5 text-sm text-foreground">
          {t.rich('investorExited', {
            day: formatDate(participant.exit.exitedOn),
            paid: () => <Money value={participant.exit!.paidEgp} className="font-semibold" />,
          })}
        </p>
      ) : take ? (
        <CanTake take={take} locked={locked} />
      ) : (
        takeLoading &&
        participant && (
          <div data-testid="take-person-loading" aria-hidden="true" className="space-y-2 rounded-xl bg-muted p-3.5">
            <SkeletonText size="xs" className="w-20" />
            <Skeleton className="h-7 w-32" />
          </div>
        )
      )}

      {(details || takes) && (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
          {details && (
            <button
              type="button"
              onClick={onDetails}
              data-testid="paid-details"
              aria-label={t('details.linkLabel', { name: person.name })}
              className={QUIET_BUTTON}
            >
              <History aria-hidden="true" className="size-4" /> {t('details.link')}
            </button>
          )}
          {takes && investor && take.participantId && (
            <button type="button" data-testid="exit-investor" onClick={() => onExit(take)} className={QUIET_BUTTON}>
              <LogOut aria-hidden="true" className="size-4" /> {tt('exit.button')}
            </button>
          )}
          {takes && (
            <button
              type="button"
              data-testid="take-money"
              aria-label={tt('takeMoneyFor', { name: person.name })}
              onClick={() => onTake(take)}
              // Nothing to take now: still opens, and says so, but does not ask to be pressed.
              className={cn('ms-auto', num(take.availableEgp) > 0 ? MAIN_BUTTON : QUIET_BUTTON)}
            >
              <HandCoins aria-hidden="true" className="size-4" /> {tt('takeMoney')}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** What they put in, how it came in, and how that stands against their share. */
function PutIn({
  person,
  investor,
  scale,
  shareless,
  friends,
}: {
  person: MoneyPerson;
  investor: boolean;
  scale: number;
  shareless: boolean;
  friends: string;
}) {
  const t = useTranslations('fundingCard');
  const ta = useTranslations('accounts');
  const { putIn, partner, participant, equal } = person;
  const contribution = num(equal?.contributedEgp ?? putIn?.contributionEgp ?? participant?.contributionEgp);
  const tied = num(putIn?.undrawnAdvancesEgp);
  const untied = num(partner?.untiedEgp);
  const share = num(equal?.shareEgp ?? partner?.shareEgp);
  const state: ShareState = equal ? equal.state : contribution < share ? 'SHORT' : contribution > share ? 'OVER' : 'EVEN';
  const cover = num(partner?.coverEgp);

  /** How it came in, each part with its amount when there is more than one. */
  const how: { key: string; label: ReactNode; amount: string }[] = [];
  if (putIn && num(putIn.enteredEgp) > 0) {
    how.push({
      key: 'entered',
      label: investor ? t('howInvested') : friends ? t('howRepaid', { friends }) : t('howContributed'),
      amount: putIn.enteredEgp,
    });
  }
  if (putIn && num(putIn.fromAccountEgp) > 0) how.push({ key: 'account', label: t('howFromAccount'), amount: putIn.fromAccountEgp });

  return (
    <div
      data-testid={equal ? 'equal-row' : partner ? 'share-row' : investor ? 'investor-row' : undefined}
      data-state={equal?.state}
      className="space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <span data-testid={equal ? 'equal-put-in' : 'share-put-in'} className="text-foreground tabular-nums">
          {contribution > 0
            ? t.rich('card.putIn', { amount: () => <span data-testid="paid-amount" className="font-semibold"><Money value={contribution} /></span> })
            : t('card.nothingIn')}
        </span>
        {equal ? (
          <Pill testId="equal-pill" tone={equal.state === 'SHORT' ? 'short' : equal.state === 'OVER' ? 'over' : 'good'}>
            {equal.state === 'SHORT'
              ? t.rich('short', { amount: () => <Money value={Math.abs(num(equal.differenceEgp))} /> })
              : equal.state === 'OVER'
                ? t.rich('equal.over', { amount: () => <Money value={Math.abs(num(equal.differenceEgp))} /> })
                : t('equal.even')}
          </Pill>
        ) : (
          partner &&
          !shareless && (
            <Pill testId="share-status" tone={cover < 0 ? 'short' : 'good'}>
              {cover < 0
                ? t.rich('short', { amount: () => <Money value={-cover} /> })
                : cover > 0
                  ? t.rich('coveredLeft', { amount: () => <Money value={cover} /> })
                  : t('covered')}
            </Pill>
          )
        )}
      </div>
      {(equal || (partner && share > 0)) && (
        <ShareBar testId={equal ? 'equal-bar' : 'share-bar'} share={share} put={contribution} scale={scale} state={state} />
      )}
      <div className="space-y-1 text-xs text-muted-foreground tabular-nums">
        {how.length > 0 && (
          <p data-testid="paid-how">
            {how.map((part, i) => (
              <span key={part.key}>
                {i > 0 && ' · '}
                {part.label}
                {how.length > 1 && (
                  <>
                    {' '}
                    <Money value={part.amount} className="text-foreground" />
                  </>
                )}
              </span>
            ))}
          </p>
        )}
        {investor && !equal && <p>{t('investorOwnMoney')}</p>}
        {!equal && partner && (
          <>
            <EffectRow label={t('colShare')} value={<span data-testid="share-amount"><Money value={partner.shareEgp} /></span>} />
            <EffectRow label={t('colFromAdvances')} value={<span data-testid="share-available"><Money value={partner.availableEgp} /></span>} />
            {num(partner.elsewhereEgp) > 0 && (
              <p data-testid="held-elsewhere">
                {ta.rich('heldElsewhere', { amount: () => <Money value={partner.elsewhereEgp} /> })}
              </p>
            )}
          </>
        )}
        {(tied > 0 || untied > 0) && (
          <div data-testid="paid-leftover">
            {tied > 0 && (
              <p data-testid="paid-leftover-tied">
                {t.rich('leftForCycle', { amount: () => <Money value={tied} className="text-foreground" /> })}
              </p>
            )}
            {untied > 0 && (
              <p data-testid="paid-leftover-free" title={t('untiedTitle')}>
                {t.rich('leftFree', { amount: () => <Money value={untied} className="text-foreground" /> })}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Pill({ testId, tone, children }: { testId: string; tone: 'short' | 'over' | 'good'; children: ReactNode }) {
  return (
    <span
      data-testid={testId}
      data-short={tone === 'short' ? 'true' : 'false'}
      className={cn(
        'rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
        { short: 'bg-short-soft text-short', over: 'bg-over-soft text-over', good: 'bg-success/10 text-success' }[tone],
      )}
    >
      {children}
    </span>
  );
}

/** What they can take now, the profit and capital in it, what they took, and what was kept back. */
function CanTake({ take, locked }: { take: TakePerson; locked: boolean }) {
  const t = useTranslations('takeMoney');
  const { profit, capital } = take;
  // Once the cycle is locked (settled, paid out) nobody can take what is reckoned here.
  const some = !locked && num(take.availableEgp) > 0;
  return (
    <div data-testid="take-person" data-person={take.userId} className="rounded-xl bg-muted p-3.5">
      <p className="text-xs font-semibold text-muted-foreground">{t('colTotal')}</p>
      <p
        data-testid="take-total"
        className={cn('mt-0.5 font-display text-[1.75rem] leading-tight font-extrabold tabular-nums', some ? 'text-success' : 'text-foreground')}
      >
        {locked ? t('nothingNow') : <Money value={take.availableEgp} currencyClassName={STAT_CURRENCY} />}
      </p>
      <div className="mt-2 space-y-1 text-xs">
        {!locked && (
          <>
            <EffectRow
              label={t('kindPROFIT')}
              value={
                <span data-testid="take-profit-room">
                  {profit ? <Money value={profit.availableEgp} /> : <span className="font-normal text-muted-foreground">{t('noProfitShare')}</span>}
                </span>
              }
            />
            <EffectRow label={t('kindCAPITAL')} value={<span data-testid="take-capital-room"><Money value={capital.availableEgp} /></span>} />
          </>
        )}
        <EffectRow
          rule={!locked}
          label={t('colTaken')}
          value={
            <span data-testid="take-taken" className="font-normal text-muted-foreground">
              {profit && <span className="block">{t.rich('takenProfit', { amount: () => <Money value={profit.takenEgp} /> })}</span>}
              <span className="block">{t.rich('takenCapital', { amount: () => <Money value={capital.takenEgp} /> })}</span>
            </span>
          }
        />
        {profit && num(profit.investorFeeEgp) > 0 && (
          <p data-testid="take-fee" className="text-muted-foreground">
            {t.rich('afterFee', { amount: () => <Money value={profit.investorFeeEgp!} /> })}
          </p>
        )}
        {profit && num(profit.feeReceivedEgp) > 0 && (
          <p data-testid="take-fee-received" className="text-muted-foreground">
            {t.rich('withFeeReceived', { amount: () => <Money value={profit.feeReceivedEgp!} /> })}
          </p>
        )}
        {profit && num(profit.owedEgp) > 0 && (
          <p data-testid="take-owes" className="text-destructive">
            {t.rich('owes', { amount: () => <Money value={profit.owedEgp} /> })}
          </p>
        )}
        {profit && num(profit.runningCostsEgp) > 0 && (
          <p data-testid="take-running-costs" className="text-muted-foreground">
            {t.rich('runningCostsKept', { amount: () => <Money value={profit.runningCostsEgp!} /> })}
          </p>
        )}
      </div>
    </div>
  );
}

/** A person's card before anything has arrived. */
export function MoneyPersonSkeleton() {
  return (
    <div data-testid="skeleton-row" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <Skeleton className="size-[42px] rounded-lg" />
        <div className="space-y-1.5">
          <SkeletonText className="w-24" />
          <SkeletonText size="xs" className="w-20" />
        </div>
      </div>
      <div className="space-y-2">
        <div className="flex justify-between gap-3">
          <SkeletonText className="w-28" />
          <SkeletonText className="w-20" />
        </div>
        <Skeleton className="h-3 w-full rounded-md" />
      </div>
      <Skeleton className="h-32 w-full rounded-xl" />
      <div className="flex justify-between gap-2">
        <Skeleton className="h-10 w-24 rounded-lg" />
        <Skeleton className="h-10 w-28 rounded-lg" />
      </div>
    </div>
  );
}
