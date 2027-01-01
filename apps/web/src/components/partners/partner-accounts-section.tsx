'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { useAllRecords } from '@/lib/list-all';
import { cycleChoices, useRemainderLabel, type CycleListRow } from '@/lib/cycle-options';
import { useDateFormat } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { Money } from '@/components/ui/money';
import { LatinText } from '@/components/ui/latin-text';
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronUp, Landmark, Plus, RotateCcw } from '@/components/ui/icons';
import { SkeletonGroup, SkeletonText, Skeleton, repeat } from '@/components/ui/skeleton';
import {
  RecordAdvanceDialog,
  ReverseMovementDialog,
  WithdrawDialog,
  type AccountMovement,
  type PartnerAccount,
} from './account-dialogs';

/**
 * Each core partner's running account on the Partners page (BUSINESS_LOGIC §8,
 * owner 2026-10-25): his balance — read from the server, whose one definition
 * the cycle panel and settlement read too — what made it, and his entries,
 * newest first. Record a payment, take money out, reverse an entry.
 */

/** Cycles that can still take an advance — the server's CLOSED_FOR_ACCOUNTS, mirrored for the picker only. */
export const CLOSED_FOR_ACCOUNTS = ['SETTLEMENT', 'CLOSED', 'CANCELLED'];

/** Entries a card shows before "All N entries". */
const FIRST_ENTRIES = 5;

export function usePartnerAccounts() {
  const canRead = useCan('partnerAccount.read');
  const query = useQuery<PartnerAccount[]>({
    queryKey: ['partner-accounts'],
    queryFn: () => api.get('/partner-accounts').then((r) => r.data.data ?? r.data),
    enabled: canRead,
  });
  return { ...query, data: canRead ? query.data : undefined, canRead };
}

export function PartnerAccountsSection({ partnerId }: { partnerId?: string }) {
  const t = useTranslations('accounts');
  const canAdvance = useCan('partnerAccount.advance');
  const { data, isLoading, canRead, isError, refetch } = usePartnerAccounts();
  const { items: cycles } = useAllRecords(['cycles'], '/cycles', undefined, { enabled: canAdvance });
  // A cycle's open remainder takes a partner's still-owed capital share from
  // his account (§8, 2026-12-01): its own option, "<code> · Remainder".
  const remainderLabel = useRemainderLabel();
  const openCycles = cycleChoices(cycles as CycleListRow[], remainderLabel)
    .filter((c) => !CLOSED_FOR_ACCOUNTS.includes(c.status))
    .map((c) => ({ id: c.id, code: c.label, currency: c.currency ?? 'EGP', status: c.status }));
  const [advanceFor, setAdvanceFor] = useState<string | null>(null);
  const [withdrawFrom, setWithdrawFrom] = useState<PartnerAccount | null>(null);
  const [reversing, setReversing] = useState<{ account: PartnerAccount; movement: AccountMovement } | null>(null);

  if (!canRead) return null;
  const accounts = data ?? [];
  const visible = partnerId ? accounts.filter((a) => a.partnerUserId === partnerId) : accounts;
  if (isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('loadFailed')}{' '}
        <button type="button" onClick={() => void refetch()} className="underline">
          {t('reloadAccount')}
        </button>
      </p>
    );

  return (
    <section data-testid="partner-accounts" className="space-y-4">
      {!partnerId && (
        <div>
          <h2 className="text-lg font-semibold text-foreground">{t('title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('hint')}</p>
        </div>
      )}
      {isLoading ? (
        <SkeletonGroup className={partnerId ? 'grid' : 'grid grid-cols-1 lg:grid-cols-2 gap-4'}>
          {repeat(partnerId ? 1 : 3, (i) => (
            <div key={i} data-testid="skeleton-row" className={accountFrame}>
              <div className="space-y-4 p-4 sm:p-5">
                <div className="flex items-center gap-3">
                  <Skeleton className="size-9 rounded-lg" />
                  <SkeletonText size="base" className="w-28" />
                </div>
                <div className="rounded-xl border border-border bg-background/60 p-4">
                  <SkeletonText size="xs" className="w-24" />
                  <SkeletonText size="3xl" className="w-36" lineClassName="mt-1" />
                </div>
                <div className="flex gap-2"><Skeleton className="h-10 flex-1" /><Skeleton className="h-10 flex-1" /></div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-4 @2xl:grid-cols-4">
                  {repeat(4, (j) => (
                    <div key={j}><SkeletonText size="xs" className="w-16" /><SkeletonText className="w-20" /></div>
                  ))}
                </div>
              </div>
              <div className="border-t border-border bg-muted/40 px-4 py-3 sm:px-5"><SkeletonText className="w-32" /></div>
            </div>
          ))}
        </SkeletonGroup>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noAccounts')}</p>
      ) : (
        <div className={partnerId ? undefined : 'grid grid-cols-1 lg:grid-cols-2 gap-4'}>
          {visible.map((a) => (
            <AccountCard
              key={a.partnerUserId}
              account={a}
              profile={!!partnerId}
              onAdvance={() => setAdvanceFor(a.partnerUserId)}
              onWithdraw={() => setWithdrawFrom(a)}
              onReverse={(movement) => setReversing({ account: a, movement })}
            />
          ))}
        </div>
      )}

      {advanceFor && (
        <RecordAdvanceDialog
          partners={accounts.filter((a) => a.active).map((a) => ({ partnerUserId: a.partnerUserId, name: a.name, balanceEgp: a.balanceEgp }))}
          partnerUserId={advanceFor}
          cycles={openCycles}
          onClose={() => setAdvanceFor(null)}
        />
      )}
      {withdrawFrom && <WithdrawDialog account={withdrawFrom} onClose={() => setWithdrawFrom(null)} />}
      {reversing && (
        <ReverseMovementDialog
          account={reversing.account}
          movement={reversing.movement}
          onClose={() => setReversing(null)}
        />
      )}
    </section>
  );
}

const accountFrame = '@container min-w-0 overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-info bg-card';

function AccountCard({
  account: a,
  profile,
  onAdvance,
  onWithdraw,
  onReverse,
}: {
  account: PartnerAccount;
  profile: boolean;
  onAdvance: () => void;
  onWithdraw: () => void;
  onReverse: (movement: AccountMovement) => void;
}) {
  const t = useTranslations('accounts');
  const locale = useLocale();
  const { formatDate } = useDateFormat();
  const canAdvance = useCan('partnerAccount.advance');
  const canWithdraw = useCan('partnerAccount.withdraw');
  const canReverse = useCan('partnerAccount.reverse');
  const [all, setAll] = useState(false);
  const shown = all ? a.movements : a.movements.slice(0, FIRST_ENTRIES);
  const balance = Number(a.balanceEgp);

  const pots = a.byCycle ?? [];
  const metrics = [
    [t('advanced'), a.advancedEgp],
    [t('leftIn'), a.leftInEgp],
    [t('contributedTotal'), a.contributedEgp],
    [t('withdrawn'), a.withdrawnEgp],
  ];
  if (Number(a.expensesPaidEgp) > 0) metrics.push([t('expensesPaid'), a.expensesPaidEgp!]);

  return (
    <section
      data-testid="partner-account"
      data-email={a.email}
      className={accountFrame}
    >
      <div className="space-y-4 p-4 sm:p-5">
        <header className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-info/10 text-info">
            <Landmark className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-bold">{profile ? t('singleTitle') : a.name}</h2>
            {!profile && (
              <LatinText truncate dir="ltr" className="text-xs text-muted-foreground">
                {a.email}
              </LatinText>
            )}
          </div>
        </header>
        <div className="rounded-xl border border-border bg-background/60 p-4">
          <p className="text-xs font-semibold text-muted-foreground">{t('currentBalance')}</p>
          <p
            data-testid="account-balance"
            className="mt-1 font-display text-3xl font-extrabold leading-tight tabular-nums"
          >
            <Money value={a.balanceEgp} currencyClassName={STAT_CURRENCY} />
          </p>
          {pots.length > 0 && (
            <div data-testid="account-pots" className="mt-3 space-y-2 border-t border-border pt-3 text-xs">
              <div className="flex flex-wrap justify-between gap-1">
                <span className="text-muted-foreground">{t('untiedPot')}: </span>
                <Money className="font-semibold tabular-nums" value={a.untiedEgp} />
              </div>
              {pots.map((c) => (
                <div key={c.cycleId} data-testid="account-pot" className="flex flex-wrap justify-between gap-1">
                  <Link
                    className="font-semibold text-info hover:underline"
                    href={`/${locale}/cycles/${c.cycleId}/details`}
                  >
                    {t('cyclePot', { cycle: c.cycleCode })}:{' '}
                  </Link>
                  <Money className="font-semibold tabular-nums" value={c.amountEgp} />
                </div>
              ))}
            </div>
          )}
        </div>
        {((canAdvance && a.active) || canWithdraw) && (
          <div className="flex flex-wrap gap-2">
            {canAdvance && a.active && (
              <button
                type="button"
                data-testid="record-advance"
                onClick={onAdvance}
                className="inline-flex min-h-10 flex-auto cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="size-4" />
                {t('recordPayment')}
              </button>
            )}
            {canWithdraw && (
              <button
                type="button"
                data-testid="withdraw"
                onClick={onWithdraw}
                disabled={balance <= 0}
                className="inline-flex min-h-10 flex-auto cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowUpRight className="size-4 rtl:-scale-x-100" />
                {t('takeOut')}
              </button>
            )}
          </div>
        )}
        <dl aria-label={t('accountTotals')} className="grid grid-cols-2 gap-x-3 gap-y-4 @2xl:grid-cols-4">
          {metrics.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd
                className={cn(
                  'mt-1 break-words text-sm font-semibold tabular-nums',
                  !Number(value) && 'text-muted-foreground',
                )}
              >
                <Money value={value} />
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="border-t border-border">
        <h3 className="flex items-center gap-2 bg-muted/40 px-4 py-3 text-sm font-bold sm:px-5">
          {all || a.movements.length <= FIRST_ENTRIES ? t('accountActivity') : t('recentActivity')}
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
            {a.movements.length}
          </span>
        </h3>
        {!shown.length && <p className="p-5 text-sm text-muted-foreground">{t('noMovements')}</p>}
        <ul className="divide-y divide-border px-4 sm:px-5">
          {shown.map((m) => {
            const reversed = !!m.reversedAt;
            const incoming = Number(m.signedEgp) > 0;
            const Icon = reversed ? RotateCcw : incoming ? ArrowDownRight : ArrowUpRight;
            return (
              <li key={m.id} data-testid="account-movement" data-kind={m.kind} className="flex items-start gap-3 py-3">
                <span
                  className={cn(
                    'mt-0.5 hidden size-8 shrink-0 place-items-center rounded-full @xs:grid',
                    reversed
                      ? 'bg-muted text-muted-foreground'
                      : incoming
                        ? 'bg-success/10 text-success'
                        : 'bg-info/10 text-info',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm font-semibold">
                    <span>{m.freightPaymentId ? t('paidShipping') : t(`kind.${m.kind}`)}</span>
                    <span
                      dir="ltr"
                      className={cn(
                        'tabular-nums',
                        reversed ? 'text-muted-foreground line-through' : incoming ? 'text-success' : 'text-foreground',
                      )}
                    >
                      {incoming && !reversed && '+'}
                      <Money value={m.signedEgp} />
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span>{formatDate(m.occurredOn)}</span>
                    {m.cycleId && m.cycleCode && (
                      <Link
                        className="font-mono font-medium text-info hover:underline"
                        href={`/${locale}/cycles/${m.cycleId}/details`}
                      >
                        <bdi dir="ltr">{m.cycleCode}</bdi>
                      </Link>
                    )}
                    {m.currency !== 'EGP' && (
                      <bdi dir="ltr">
                        <Money value={m.amount} currency={m.currency} /> @ {Number(m.fxRateToEgp)}
                      </bdi>
                    )}
                    {reversed && (
                      <span
                        title={m.reversalReason ?? undefined}
                        className="rounded-full bg-muted px-2 py-0.5 font-medium"
                      >
                        {t('reversedTag')}
                      </span>
                    )}
                    {canReverse && !reversed && m.kind !== 'PAYOUT_LEFT_IN' && m.kind !== 'EXPENSE_PAID' && !m.freightPaymentId && (
                      <button
                        type="button"
                        data-testid="reverse-movement"
                        title={t('reverse')}
                        aria-label={t('reverse')}
                        onClick={() => onReverse(m)}
                        className="ms-auto inline-grid size-7 cursor-pointer place-items-center rounded-md hover:bg-muted hover:text-foreground"
                      >
                        <RotateCcw className="size-3.5" />
                      </button>
                    )}
                  </div>
                  {m.note && <bdi className="mt-1 block break-words text-xs text-muted-foreground">{m.note}</bdi>}
                </div>
              </li>
            );
          })}
        </ul>
        {a.movements.length > FIRST_ENTRIES && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 border-t border-border bg-card text-sm font-semibold text-primary hover:bg-muted"
          >
            {all ? t('showFewer') : t('showAll', { count: a.movements.length })}
            {all ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
        )}
      </div>
    </section>
  );
}
