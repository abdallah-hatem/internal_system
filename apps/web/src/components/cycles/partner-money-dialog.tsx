'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { Dialog, DialogCancel } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { EffectPanel, EffectRow, QtyList } from '@/components/ui/form-parts';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { AlertTriangle, Wallet } from '@/components/ui/icons';
import { ShareBar } from './share-bar';
import type { AccountMovement } from '@/components/partners/account-dialogs';

/**
 * One partner's money in one cycle — the Funding card's Details (owner
 * 2026-11-14, from an approved mockup; BUSINESS_LOGIC §8). Every figure is
 * the server's (`GET /cycles/:id/partner-money/:partnerUserId`, read from the
 * pots in `common/partner-account.ts`); this only lays them out:
 *
 * 1. what they paid for this cycle — reversed rows struck through, not counted;
 * 2. the money tied to no cycle this cycle drew, or can still draw;
 * 3. total available, into the cycle's capital, left in their account — and,
 *    when part of their contribution was entered by hand, that part and the
 *    row's "Put in", so the totals explain the figure the link sat beside.
 *
 * What went into the cycle leads, large, against their equal share when the
 * split gives everyone one ("Figures on top", owner 2026-12-27).
 */
export interface PartnerMoney {
  cycleId: string;
  cycleCode: string;
  partnerUserId: string;
  name: string;
  onCycle: boolean;
  forCycle: { movements: AccountMovement[]; totalEgp: string };
  untied: {
    shown: boolean;
    movements: AccountMovement[];
    netEgp: string;
    drawnHereEgp: string;
    otherCyclesEgp: string;
    stillUntiedEgp: string;
    totalEgp: string;
  };
  totals: {
    availableEgp: string;
    intoCapitalEgp: string;
    leftEgp: string;
    leftForCycleEgp: string;
    leftUntiedEgp: string;
    enteredEgp: string;
    putInEgp: string;
  };
}

const num = (v: unknown) => Number(v ?? 0);

export function partnerMoneyKey(cycleId: string, partnerUserId: string) {
  return ['partner-money', cycleId, partnerUserId] as const;
}

export function PartnerMoneyDialog({
  cycleId,
  cycleCode,
  partnerUserId,
  name,
  shareEgp,
  onClose,
}: {
  cycleId: string;
  cycleCode: string;
  partnerUserId: string;
  name: string;
  /** Their equal share of the cycle, when the split gives everyone the same. */
  shareEgp?: string;
  onClose: () => void;
}) {
  const t = useTranslations('fundingCard.details');
  const tc = useTranslations('common');
  const money = useQuery<PartnerMoney>({
    queryKey: partnerMoneyKey(cycleId, partnerUserId),
    queryFn: () => api.get(`/cycles/${cycleId}/partner-money/${partnerUserId}`).then((r) => r.data.data ?? r.data),
  });
  const d = money.data;

  return (
    <Dialog
      size="md"
      data-testid="partner-money-dialog"
      title={t.rich('title', { name: () => <bdi>{name}</bdi> })}
      // A code never breaks at its hyphens: "CYC-2026-" over "0002" at 390.
      description={t.rich('subtitle', { cycle: () => <bdi dir="ltr" className="whitespace-nowrap">{cycleCode}</bdi> })}
      onClose={onClose}
      footer={<DialogCancel onClick={onClose} label={tc('close')} />}
    >
      {money.isLoading ? (
        <MoneySkeleton />
      ) : money.isError || !d ? (
        <EmptyState
          size="compact"
          icon={AlertTriangle}
          title={t('loadFailed')}
          action={{ label: t('retry'), onClick: () => void money.refetch() }}
          className="text-destructive"
        />
      ) : (
        <Body d={d} shareEgp={num(shareEgp)} />
      )}
    </Dialog>
  );
}

function Body({ d, shareEgp }: { d: PartnerMoney; shareEgp: number }) {
  const t = useTranslations('fundingCard.details');
  const { formatNumber } = useNumberFormat();
  const nothing =
    d.forCycle.movements.length === 0 &&
    !d.untied.shown &&
    num(d.totals.intoCapitalEgp) === 0 &&
    num(d.totals.enteredEgp) === 0;
  if (nothing) {
    return <EmptyState size="compact" icon={Wallet} title={t('empty')} className="text-muted-foreground" />;
  }
  const entered = num(d.totals.enteredEgp) > 0;
  const bothLeft = num(d.totals.leftForCycleEgp) > 0 && num(d.totals.leftUntiedEgp) > 0;
  const putIn = num(d.totals.putInEgp);
  // Rounded down: never 100% with a piastre missing. Past the share it says how far past.
  const pct = shareEgp > 0 ? Math.max(0, Math.floor((putIn / shareEgp) * 1000) / 10) : null;

  return (
    <div className="space-y-5 py-1">
      <div className="space-y-3">
        <div>
          <p className="text-sm font-semibold text-muted-foreground">{t('putIn')}</p>
          <p data-testid="money-put-in" className="font-display text-4xl leading-tight font-extrabold tabular-nums text-foreground sm:text-[2.75rem]">
            <Money value={putIn} currencyClassName={STAT_CURRENCY} />
          </p>
        </div>
        {pct !== null && (
          <div data-testid="money-of-share" className="space-y-1.5">
            <ShareBar
              share={shareEgp}
              put={putIn}
              scale={Math.max(shareEgp, putIn)}
              state={putIn < shareEgp ? 'SHORT' : putIn > shareEgp ? 'OVER' : 'EVEN'}
            />
            <p className="text-xs text-muted-foreground">
              {t.rich('ofShare', {
                pct: () => <bdi dir="ltr">{formatNumber(pct, { maximumFractionDigits: 1 })}%</bdi>,
                share: () => <Money value={shareEgp} />,
              })}
            </p>
          </div>
        )}
        <EffectPanel testId="money-totals" className="sm:min-h-0">
          {entered && (
            <EffectRow
              testId="money-entered"
              label={
                <>
                  {t('entered')}
                  <span className="block text-xs">{t('enteredHint')}</span>
                </>
              }
              value={<Money value={d.totals.enteredEgp} />}
            />
          )}
          <EffectRow testId="money-available" label={t('total')} value={<Money value={d.totals.availableEgp} />} />
          <EffectRow testId="money-into-capital" label={t('intoCapital')} value={<Money value={d.totals.intoCapitalEgp} />} />
          <EffectRow
            rule
            testId="money-left"
            label={<span className="font-semibold text-foreground">{t('left')}</span>}
            value={<Money value={d.totals.leftEgp} />}
          />
          {bothLeft && (
            <p data-testid="money-left-split" className="text-xs text-muted-foreground">
              {t.rich('leftSplit', {
                own: () => <Money value={d.totals.leftForCycleEgp} />,
                untied: () => <Money value={d.totals.leftUntiedEgp} />,
              })}
            </p>
          )}
        </EffectPanel>
      </div>

      <section data-testid="money-for-cycle">
        <Heading total={d.forCycle.totalEgp}>{t('forCycle')}</Heading>
        {d.forCycle.movements.length === 0 ? (
          <p className="rounded-xl border border-border px-3.5 py-3 text-sm text-muted-foreground">{t('noneForCycle')}</p>
        ) : (
          <QtyList>
            {d.forCycle.movements.map((m) => (
              <MovementRow key={m.id} m={m} value={m.amountEgp} />
            ))}
          </QtyList>
        )}
      </section>

      {d.untied.shown && (
        <section data-testid="money-untied">
          <Heading total={d.untied.totalEgp}>{t('untied')}</Heading>
          <QtyList>
            {d.untied.movements.map((m) => (
              <MovementRow key={m.id} m={m} value={m.signedEgp} />
            ))}
            {(num(d.untied.otherCyclesEgp) !== 0 || num(d.untied.drawnHereEgp) > 0 || num(d.untied.stillUntiedEgp) > 0) && (
              <li className="space-y-1.5 px-3.5 py-3 text-xs">
                {num(d.untied.otherCyclesEgp) !== 0 && (
                  <EffectRow testId="untied-other" label={t('untiedOther')} value={<Money value={-num(d.untied.otherCyclesEgp)} />} />
                )}
                {num(d.untied.drawnHereEgp) > 0 && (
                  <EffectRow
                    testId="untied-drawn"
                    label={t.rich('untiedDrawn', { cycle: () => <bdi dir="ltr">{d.cycleCode}</bdi> })}
                    value={<Money value={d.untied.drawnHereEgp} />}
                  />
                )}
                {num(d.untied.stillUntiedEgp) > 0 && (
                  <EffectRow testId="untied-still" label={t('untiedStill')} value={<Money value={d.untied.stillUntiedEgp} />} />
                )}
              </li>
            )}
          </QtyList>
        </section>
      )}
    </div>
  );
}

function Heading({ children, total }: { children: ReactNode; total: string }) {
  return (
    <h3 className="mb-2 flex items-baseline justify-between gap-3 text-sm font-semibold text-foreground">
      <span>{children}</span>
      <Money value={total} className="shrink-0 tabular-nums" />
    </h3>
  );
}

function MovementRow({ m, value }: { m: AccountMovement; value: string }) {
  const ta = useTranslations('accounts');
  const { formatDate } = useDateFormat();
  const reversed = !!m.reversedAt;
  return (
    <li data-testid="money-movement" data-reversed={reversed || undefined} className="flex items-start gap-3 px-3.5 py-3 text-sm">
      {/* A column of its own from sm; on a phone a line above the label, so a note has the row's width. */}
      <span className="hidden w-[5.5rem] shrink-0 whitespace-nowrap text-xs leading-5 text-muted-foreground tabular-nums sm:block">
        {formatDate(m.occurredOn)}
      </span>
      <span className="min-w-0 flex-1">
        <span data-testid="money-movement-day" className="block text-xs text-muted-foreground tabular-nums sm:hidden">
          {formatDate(m.occurredOn)}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cn('font-semibold text-foreground', reversed && 'text-muted-foreground line-through')}>
            {ta(`kind.${m.kind}`)}
          </span>
          {m.currency !== 'EGP' && (
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              <Money value={m.amount} currency={m.currency} /> <bdi dir="ltr">@ {Number(m.fxRateToEgp)}</bdi>
            </span>
          )}
          {reversed && (
            <span
              data-testid="money-reversed-tag"
              className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
              title={m.reversalReason ?? undefined}
            >
              {ta('reversedTag')}
            </span>
          )}
        </span>
        {m.note && <bdi className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{m.note}</bdi>}
      </span>
      <Money
        value={value}
        className={cn('shrink-0 text-sm font-semibold tabular-nums', reversed ? 'text-muted-foreground line-through' : 'text-foreground')}
      />
    </li>
  );
}

function MoneySkeleton() {
  return (
    <SkeletonRegion className="space-y-5 py-1">
      <div className="space-y-3">
        <SkeletonText className="w-24" />
        <Skeleton className="h-10 w-52" />
        <Skeleton className="h-28 w-full rounded-xl" />
      </div>
      {repeat(2, (s) => (
        <div key={s}>
          <SkeletonText className="mb-2 w-40" />
          <div className="divide-y divide-border rounded-xl border border-border">
            {repeat(2, (i) => (
              <div key={i} className="flex items-center gap-3 px-3.5 py-3">
                <SkeletonText size="xs" className="hidden w-20 sm:block" />
                <SkeletonText className="w-28" />
                <SkeletonText className="ms-auto w-24" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}
