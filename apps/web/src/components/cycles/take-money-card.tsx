'use client';

import { useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useAuth } from '@/lib/auth-context';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '@/lib/labels';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/toast';
import { Money } from '@/components/ui/money';
import { MoneyInput } from '@/components/ui/money-input';
import { DatePicker } from '@/components/ui/date-picker';
import { Select } from '@/components/ui/select';
import { Dialog, DialogAlert } from '@/components/ui/dialog';
import { FieldLabel, FormActions } from '@/components/ui/fields';
import { ValidatedForm } from '@/components/ui/validated-form';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_CURRENCY, StatHead, StatHeadSkeleton, statFrame } from '@/components/ui/stat-head';
import { AlertTriangle, HandCoins, LogOut, Plus, TrendingUp, Undo2, Wallet } from '@/components/ui/icons';

/**
 * "Take money from this cycle" / «سحب أموال من هذه الدورة» (BUSINESS_LOGIC §8,
 * owner 2026-11-10) — the one card that replaced "Profit taken" and "Capital
 * back early". The rules and the records stay two: profit taken is anyone's
 * share of the profit customers have paid for — an investor's net of his fee
 * (owner 2026-11-16); capital taken back is anyone's part of the goods' cost
 * they have paid for. One take uses profit
 * first, then capital (the order a GUESS, api `common/take-money.ts`), and the
 * server records both parts in one transaction (`POST /cycles/:id/take`).
 *
 * Every figure — each room, the lock — is the server's (`GET /cycles/:id/take`).
 * The dialog's split and limit are only to say so sooner; the server decides.
 */

export interface TakeProfitRoom {
  sharePct: string | null;
  /** His part of the profit collected: an investor's net of his fee, a partner's with his part of the fees. */
  shareOfCollectedEgp: string;
  /** The investor's fee off his part (zero for a partner). */
  investorFeeEgp?: string;
  /** A partner's part of the investors' fees (zero for an investor). */
  feeReceivedEgp?: string;
  takenEgp: string;
  owedEgp: string;
  /** A core partner's waiting share of costs with no cycle: his next payout takes it, so it is kept back here (§8, 2026-12-22). */
  runningCostsEgp?: string;
  availableEgp: string;
}

export interface TakeCapitalRoom {
  contributionEgp: string;
  recoveredEgp: string;
  takenEgp: string;
  availableEgp: string;
}

export interface TakePerson {
  userId: string;
  /** His participant row: the exit endpoint's id. */
  participantId?: string;
  /** Paid out and taken off the cycle, his figures frozen (§8, 2026-11-27); null while on it. */
  exit?: TakeExit | null;
  name: string;
  participantType: string;
  /** Null only for someone outside the profit split; an investor has one since 2026-11-16. */
  profit: TakeProfitRoom | null;
  capital: TakeCapitalRoom;
  /** Profit and capital he may take now, together. */
  availableEgp: string;
}

/** An investor paid out and removed (§8, owner 2026-11-27), as the server froze it. */
export interface TakeExit {
  exitedOn: string;
  capitalEgp: string;
  profitEgp: string;
  feeEgp: string;
  sharePct: string;
  paidEgp: string;
}

export type TakenKind = 'PROFIT' | 'CAPITAL';

export interface Taken {
  id: string;
  kind: TakenKind;
  userId: string;
  name: string;
  amountEgp: string;
  takenOn: string;
  note: string | null;
  createdAt: string;
  reversedAt: string | null;
  reversalReason: string | null;
  /** Taken off a paid settlement: only reversing that settlement undoes it. */
  settled: boolean;
  /** Paid out at an investor's exit: final, never undone on its own. */
  exit?: boolean;
}

export interface TakeMoneyView {
  cycleId: string;
  cycleCode: string;
  /** Why nothing can be taken or undone now (a settlement's state or the cycle's status), or null. */
  locked: string | null;
  /** No split to take profit by: CYCLE_NOT_FUNDED, PARTIAL_CUSTOM_SPLIT, SPLIT_NOT_100. */
  problem: string | null;
  profitEgp: string | null;
  sharePaidPct: string;
  collectedProfitEgp: string;
  toFundEgp: string;
  recoveredEgp: string;
  recoveredPct: string;
  /** After exits took their capital: the share of the remaining participants' capital still covered. */
  remainingRecoveredPct?: string;
  people: TakePerson[];
  taken: Taken[];
}

const num = (v: unknown) => Number(v ?? 0);
/** To the piastre, so 0.1 + 0.2 never reads as more than 0.3. */
const piastres = (v: unknown) => Math.round(num(v) * 100);

/**
 * The server's cut (api `splitTake`), in piastres: his profit room first, the
 * rest from capital; null when the two together are less than the amount.
 * A unit test pins it to the server's on the same cases.
 */
export function splitTake(amount: number, profitRoom: number, capitalRoom: number) {
  const p = Math.max(profitRoom, 0);
  const c = Math.max(capitalRoom, 0);
  if (!(amount > 0) || amount > p + c) return null;
  const profit = Math.min(amount, p);
  return { profit, capital: amount - profit };
}

const inputClass =
  'w-full rounded-lg border border-border bg-card px-3 py-2 text-start text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-primary-500';
const primaryButton =
  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0';
const linkButton =
  'inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-medium text-primary-600 hover:text-primary-700 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0';

/** Everything a take or an undo moves: this card, the cycle's money, cash, the ledger, a settlement being worked out. */
export function useRefreshTaken(cycleId: string) {
  const qc = useQueryClient();
  return () => {
    for (const queryKey of [
      ['take-money', cycleId],
      ['cycle', cycleId],
      ['cycles'],
      ['landedCost', cycleId],
      ['analytics'],
      ['ledger'],
      ['settlements'],
      ['partner-accounts'],
    ]) {
      void qc.invalidateQueries({ queryKey });
    }
  };
}

export function TakeMoneyCard({ cycleId }: { cycleId: string }) {
  const t = useTranslations('takeMoney');
  const ar = useLocale() === 'ar';
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const { user } = useAuth();
  const canRead = useCan('takeMoney.read');
  const canTake = useCan('takeMoney.take');
  const canReverse = useCan('profitDraw.reverse');
  const [taking, setTaking] = useState(false);
  const [undoing, setUndoing] = useState<Taken | null>(null);
  const [exiting, setExiting] = useState<TakePerson | null>(null);

  const query = useQuery<TakeMoneyView>({
    queryKey: ['take-money', cycleId],
    queryFn: () => api.get(`/cycles/${cycleId}/take`).then((r) => r.data.data ?? r.data),
    enabled: canRead,
  });

  if (!canRead) return null;
  if (query.isLoading) return <TakeMoneyCardSkeleton />;
  const data = query.data;
  if (query.isError || !data || !Array.isArray(data.people) || !Array.isArray(data.taken)) {
    return (
      <section data-testid="take-money-error" className="rounded-xl border border-border bg-card p-5">
        <CardTitle />
        <EmptyState
          size="compact"
          icon={AlertTriangle}
          title={t('loadFailed')}
          action={{ label: t('retry'), onClick: () => void query.refetch() }}
          className="text-destructive"
        />
      </section>
    );
  }

  const locked = data.locked;
  // Someone paid out and removed takes nothing more (§8, 2026-11-27).
  const takers = data.people.filter((p) => !p.exit);
  const mayTake = canTake && !locked && takers.length > 0;
  // He takes for himself by default, when he is on this cycle.
  const me = takers.some((p) => p.userId === user?.id) ? user?.id : undefined;
  const anyExited = data.people.some((p) => p.exit);
  const pct = (v: string) => <bdi dir="ltr">{formatNumber(num(v), { maximumFractionDigits: 2 })}</bdi>;

  return (
    <section data-testid="take-money-card" className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-success bg-card">
      <div className="px-5 pb-5 pt-5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <CardTitle />
          {mayTake && (
            <button type="button" data-testid="take-money" onClick={() => setTaking(true)} className={primaryButton}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('take')}
            </button>
          )}
        </div>
        <p className="mb-4 text-xs text-muted-foreground">{t('intro')}</p>

        {locked && (
          <p data-testid="take-money-locked" className="mb-3 rounded-lg border border-border/80 bg-muted px-3 py-2 text-sm text-muted-foreground">
            {t('locked', { reason: codeLabel('profitDrawLock', locked) })}
          </p>
        )}
        {data.problem && (
          <p data-testid="take-money-problem" className="mb-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-foreground">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            {t('problem')}
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className={cn(statFrame('profit'), 'min-w-0')}>
            <div className="px-4 pb-3.5 pt-4">
              <StatHead icon={TrendingUp} tone="profit" label={t('collected')} iconTestId="take-stat-icon" />
              <p data-testid="take-money-collected" className="font-display text-[1.75rem] font-extrabold leading-none tabular-nums text-success">
                <Money value={data.collectedProfitEgp} currencyClassName={STAT_CURRENCY} />
              </p>
              <div className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                <p>{t('collectedHint')}</p>
                {data.profitEgp !== null && (
                  <p>
                    {t.rich('profitSoFar', { amount: () => <Money value={data.profitEgp} />, pct: () => pct(data.sharePaidPct) })}
                  </p>
                )}
              </div>
            </div>
          </div>
          <div className={cn(statFrame('owed'), 'min-w-0')}>
            <div className="px-4 pb-3.5 pt-4">
              <StatHead icon={Wallet} tone="owed" label={t('recovered')} iconTestId="take-stat-icon" />
              <p data-testid="take-money-recovered" className="font-display text-[1.75rem] font-extrabold leading-none tabular-nums text-card-foreground">
                <bdi dir="ltr">{formatNumber(num(data.recoveredPct), { maximumFractionDigits: 2 })}%</bdi>
              </p>
              <div className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                <p>
                  {t.rich('recoveredHint', {
                    amount: () => <Money value={data.recoveredEgp} />,
                    total: () => <Money value={data.toFundEgp} />,
                  })}
                </p>
                {anyExited && data.remainingRecoveredPct != null && (
                  <p data-testid="take-money-remaining-recovered">
                    {t.rich('remainingRecovered', { pct: () => pct(data.remainingRecoveredPct!) })}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-border bg-background/50 px-5 py-4">
        {data.people.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noPeople')}</p>
        ) : (
          <ul className="space-y-2.5">
            {data.people.map((p) =>
              p.exit ? (
                <ExitedRow key={p.userId} person={p} exit={p.exit} />
              ) : (
              <li key={p.userId} data-testid="take-person" data-person={p.userId} className="rounded-lg border border-border/80 bg-card p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 break-words font-semibold text-foreground [overflow-wrap:anywhere]">
                    <bdi>{p.name}</bdi>
                    {p.participantType === 'TEMP_INVESTOR' && (
                      <span className="ms-2 inline-block whitespace-nowrap rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{t('investor')}</span>
                    )}
                    {p.profit?.sharePct != null && (
                      <span className="ms-2 text-xs font-normal text-muted-foreground">
                        {t('sharePct', { pct: formatNumber(num(p.profit.sharePct), { maximumFractionDigits: 2 }) })}
                      </span>
                    )}
                  </p>
                  {p.participantType === 'TEMP_INVESTOR' && p.participantId && canTake && !locked && (
                    <button type="button" data-testid="exit-investor" onClick={() => setExiting(p)} className={linkButton}>
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      {t('exit.button')}
                    </button>
                  )}
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-2.5 text-sm sm:grid-cols-4">
                  <div className="min-w-0 rounded-md bg-background/60 px-2.5 py-2">
                    <dt className="text-xs text-muted-foreground">{t('colProfit')}</dt>
                    <dd data-testid="take-profit-room" className="mt-0.5 whitespace-nowrap font-medium tabular-nums text-foreground">
                      {p.profit ? <Money value={p.profit.availableEgp} /> : <span className="text-xs text-muted-foreground">{t('noProfitShare')}</span>}
                    </dd>
                  </div>
                  <div className="min-w-0 rounded-md bg-background/60 px-2.5 py-2">
                    <dt className="text-xs text-muted-foreground">{t('colCapital')}</dt>
                    <dd data-testid="take-capital-room" className="mt-0.5 whitespace-nowrap font-medium tabular-nums text-foreground">
                      <Money value={p.capital.availableEgp} />
                    </dd>
                  </div>
                  <div className="min-w-0 rounded-md bg-background/60 px-2.5 py-2">
                    <dt className="text-xs text-muted-foreground">{t('colTaken')}</dt>
                    <dd data-testid="take-taken" className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                      {p.profit && (
                        <span className="block whitespace-nowrap">{t.rich('takenProfit', { amount: () => <Money value={p.profit!.takenEgp} /> })}</span>
                      )}
                      <span className="block whitespace-nowrap">{t.rich('takenCapital', { amount: () => <Money value={p.capital.takenEgp} /> })}</span>
                    </dd>
                  </div>
                  <div className={cn('min-w-0 rounded-md px-2.5 py-2', num(p.availableEgp) > 0 ? 'bg-success/8' : 'bg-background/60')}>
                    <dt className="text-xs text-muted-foreground">{t('colTotal')}</dt>
                    <dd data-testid="take-total" className={cn('mt-0.5 whitespace-nowrap font-bold tabular-nums', num(p.availableEgp) > 0 ? 'text-success' : 'text-foreground')}>
                      <Money value={p.availableEgp} />
                    </dd>
                  </div>
                </dl>
                {p.profit && num(p.profit.investorFeeEgp) > 0 && (
                  <p data-testid="take-fee" className="mt-2 text-xs text-muted-foreground">
                    {t.rich('afterFee', { amount: () => <Money value={p.profit!.investorFeeEgp!} /> })}
                  </p>
                )}
                {p.profit && num(p.profit.feeReceivedEgp) > 0 && (
                  <p data-testid="take-fee-received" className="mt-1.5 text-xs text-muted-foreground">
                    {t.rich('withFeeReceived', { amount: () => <Money value={p.profit!.feeReceivedEgp!} /> })}
                  </p>
                )}
                {p.profit && num(p.profit.owedEgp) > 0 && (
                  <p data-testid="take-owes" className="mt-1.5 text-xs text-destructive">
                    {t.rich('owes', { amount: () => <Money value={p.profit!.owedEgp} /> })}
                  </p>
                )}
                {p.profit && num(p.profit.runningCostsEgp) > 0 && (
                  <p data-testid="take-running-costs" className="mt-1.5 text-xs text-muted-foreground">
                    {t.rich('runningCostsKept', { amount: () => <Money value={p.profit!.runningCostsEgp!} /> })}
                  </p>
                )}
              </li>
              ),
            )}
          </ul>
        )}
      </div>

      <div className="border-t border-border px-5 py-4">
        <h3 className={cn('mb-2.5 text-xs font-bold text-muted-foreground', !ar && 'uppercase tracking-wider')}>
          {t('historyHeading')}
        </h3>
        {data.taken.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noneYet')}</p>
        ) : (
          <ul className="space-y-2">
            {data.taken.map((d) => {
              const standing = !d.reversedAt && !d.settled && !d.exit;
              return (
                <li
                  key={d.id}
                  data-testid="taken-row"
                  data-taken={d.id}
                  data-kind={d.kind}
                  className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 rounded-lg border border-border/80 bg-background/50 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-foreground [overflow-wrap:anywhere]">
                      <bdi>{d.name}</bdi>
                      <span
                        data-testid="taken-kind"
                        className={cn(
                          'ms-2 inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium [overflow-wrap:normal]',
                          d.kind === 'PROFIT' ? 'bg-success/10 text-success' : 'bg-primary/10 text-primary',
                        )}
                      >
                        {t(`kind${d.kind}`)}
                      </span>
                      <span className="ms-2 whitespace-nowrap text-xs text-muted-foreground">{formatDate(d.takenOn)}</span>
                    </p>
                    {d.note && <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]"><bdi>{d.note}</bdi></p>}
                    {d.reversedAt && (
                      <p data-testid="taken-reversed" className="text-xs text-muted-foreground">
                        {d.reversalReason ? t('reversedReason', { reason: d.reversalReason }) : t('reversed')}
                      </p>
                    )}
                    {d.settled && !d.reversedAt && (
                      <p data-testid="taken-settled" className="text-xs text-muted-foreground">{t(`settled${d.kind}`)}</p>
                    )}
                    {d.exit && (
                      <p data-testid="taken-exit" className="text-xs text-muted-foreground">{t('exit.paidAtExit')}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={cn('whitespace-nowrap font-medium tabular-nums', d.reversedAt ? 'text-muted-foreground line-through' : 'text-foreground')}>
                      <Money value={d.amountEgp} />
                    </span>
                    {standing && canReverse && !locked && (
                      <button type="button" data-testid="undo-taken" onClick={() => setUndoing(d)} className={linkButton}>
                        <Undo2 className="h-4 w-4" aria-hidden="true" />
                        {t('undo')}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {taking && <TakeMoneyDialog cycleId={cycleId} people={takers} defaultPerson={me} onClose={() => setTaking(false)} />}
      {exiting?.participantId && (
        <ExitInvestorDialog cycleId={cycleId} participantId={exiting.participantId} name={exiting.name} onClose={() => setExiting(null)} />
      )}
      {undoing && <UndoTakenDialog cycleId={cycleId} taken={undoing} onClose={() => setUndoing(null)} />}
    </section>
  );
}

function CardTitle() {
  const t = useTranslations('takeMoney');
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden="true" className="inline-flex size-8 items-center justify-center rounded-lg bg-success/12 text-success">
        <HandCoins className="size-4" />
      </span>
      <h2 className="text-sm font-bold text-foreground">{t('title')}</h2>
    </div>
  );
}

/** One take: pick who, an amount up to his total; the split is shown before Take is pressed. */
export function TakeMoneyDialog({
  cycleId,
  people,
  defaultPerson,
  onClose,
}: {
  cycleId: string;
  people: TakePerson[];
  /** The signed-in partner, when he is on this cycle. */
  defaultPerson?: string;
  onClose: () => void;
}) {
  const t = useTranslations('takeMoney');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const apiError = useApiError();
  const { formatMoney } = useNumberFormat();
  const { addToast } = useToast();
  const refresh = useRefreshTaken(cycleId);
  const [who, setWho] = useState(defaultPerson ?? '');
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = people.find((p) => p.userId === who);
  // A second press before the first re-renders the button disabled must not send twice.
  const sending = useRef(false);
  const profitRoom = piastres(chosen?.profit?.availableEgp);
  const capitalRoom = piastres(chosen?.capital.availableEgp);
  const total = piastres(chosen?.availableEgp);
  const asked = piastres(amount);
  const split = chosen ? splitTake(asked, profitRoom, capitalRoom) : null;

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/cycles/${cycleId}/take`, body),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: () => {
      refresh();
      addToast(t('saved', { name: chosen?.name ?? '' }), 'success');
      onClose();
    },
    onError: (e) => {
      // The server's figures may have moved since the card was read.
      refresh();
      setProblem(apiError(e, t('failed')));
    },
  });

  const profitPart = (v: number) => <Money value={v / 100} />;

  return (
    <Dialog
      title={t('takeTitle')}
      description={t('takeHint')}
      onClose={onClose}
      busy={save.isPending}
      cardProps={{ 'data-testid': 'take-money-dialog' }}
      footer={<FormActions form="take-money-form" onCancel={onClose} cancelLabel={tc('cancel')} submitLabel={t('take')} busy={save.isPending} />}
    >
      <ValidatedForm
        id="take-money-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!chosen || sending.current) return;
          if (!(asked > 0)) return setProblem(t('notPositive'));
          if (asked > total) {
            return setProblem(
              total <= 0
                ? t('nothingAvailable', { name: chosen.name })
                : t('overAvailable', { name: chosen.name, max: formatMoney(total / 100) }),
            );
          }
          setProblem(null);
          sending.current = true;
          const fd = new FormData(e.currentTarget);
          save.mutate({
            userId: chosen.userId,
            amountEgp: asked / 100,
            takenOn: (fd.get('takenOn') as string) || undefined,
            note: ((fd.get('note') as string) || '').trim() || undefined,
          });
        }}
      >
        <DialogAlert message={problem} testId="take-money-problem" />
        <FieldLabel label={t('person')} required>
          <Select
            name="person"
            required
            value={who}
            onChange={(v) => {
              setWho(v);
              setProblem(null);
            }}
            placeholder={tph('choosePerson')}
            options={people.map((p) => ({ value: p.userId, label: p.name }))}
          />
        </FieldLabel>
        {chosen && (
          <p data-testid="take-rooms" className="-mt-2 text-xs text-muted-foreground">
            {t.rich('rooms', { profit: () => profitPart(profitRoom), capital: () => profitPart(capitalRoom) })}
          </p>
        )}
        <div>
          <label htmlFor="take-money-amount" className="mb-1 block text-sm font-medium text-foreground">
            {t('amount')}
            <span aria-hidden="true" className="ms-1 text-destructive">*</span>
          </label>
          <MoneyInput
            id="take-money-amount"
            name="amountEgp"
            required
            value={amount}
            onChange={(v) => {
              setAmount(v);
              setProblem(null);
            }}
            placeholder={tph('money')}
            className={inputClass}
          />
          {chosen && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground">
              <span data-testid="take-money-max">{t.rich('max', { amount: () => <Money value={chosen.availableEgp} /> })}</span>
              {total > 0 && (
                <button
                  type="button"
                  data-testid="take-all"
                  onClick={() => {
                    setAmount(String(total / 100));
                    setProblem(null);
                  }}
                  className="min-h-11 cursor-pointer font-medium text-primary-600 hover:text-primary-700 sm:min-h-0"
                >
                  {t('takeAll')}
                </button>
              )}
            </div>
          )}
        </div>
        {split && (
          <div data-testid="take-split" className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm">
            <span className="text-xs text-muted-foreground">{t('splitLabel')}</span>
            <p className="font-medium tabular-nums text-foreground">
              {split.profit > 0 && split.capital > 0
                ? t.rich('splitBoth', { profit: () => profitPart(split.profit), capital: () => profitPart(split.capital) })
                : split.profit > 0
                  ? t.rich('splitProfit', { profit: () => profitPart(split.profit) })
                  : t.rich('splitCapital', { capital: () => profitPart(split.capital) })}
            </p>
          </div>
        )}
        <FieldLabel label={t('date')} required>
          <DatePicker name="takenOn" required disableFuture defaultValue={businessToday()} />
        </FieldLabel>
        <FieldLabel label={t('note')}>
          <textarea name="note" rows={3} maxLength={500} placeholder={tph('profitDrawNote')} className={inputClass} />
        </FieldLabel>
      </ValidatedForm>
    </Dialog>
  );
}

/**
 * An investor paid out and removed (§8, owner 2026-11-27): shown, greyed, with
 * what he was handed — no rooms, no buttons. His figures are frozen.
 */
export function ExitedRow({ person, exit }: { person: TakePerson; exit: TakeExit }) {
  const t = useTranslations('takeMoney');
  const { formatDate } = useDateFormat();
  return (
    <li data-testid="take-person-exited" data-person={person.userId} className="rounded-lg border border-border/80 bg-card/70 p-3.5 opacity-75">
      <p className="min-w-0 break-words font-medium text-muted-foreground [overflow-wrap:anywhere]">
        <bdi>{person.name}</bdi>
        <span className="ms-2 inline-block whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">
          {t('exit.exitedBadge')}
        </span>
      </p>
      <p data-testid="take-exited-line" className="mt-1 text-sm text-muted-foreground">
        {t.rich('exit.exitedLine', {
          day: formatDate(exit.exitedOn),
          paid: () => <Money value={exit.paidEgp} className="font-medium text-foreground" />,
        })}
      </p>
      <p className="text-xs text-muted-foreground">
        {t.rich('exit.exitedParts', {
          capital: () => <Money value={exit.capitalEgp} />,
          profit: () => <Money value={exit.profitEgp} />,
        })}
      </p>
    </li>
  );
}

/** The server's reckoning of an exit (`GET /cycles/:id/participants/:pid/exit`). */
export interface ExitPreview {
  participantId: string;
  name: string;
  cycleProfitEgp: string;
  sharePct: string;
  capitalEgp: string;
  grossProfitEgp: string;
  investorFeeEgp: string;
  profitEgp: string;
  takenProfitEgp: string;
  takenCapitalEgp: string;
  payProfitEgp: string;
  payCapitalEgp: string;
  payoutEgp: string;
}

/**
 * "Pay out and remove" (§8, owner 2026-11-27): every figure is the server's,
 * worked out from the settlement's own projection as of now; only the day and
 * a note are asked. Paid from the business's cash (GUESS, docs/business/08).
 */
export function ExitInvestorDialog({
  cycleId,
  participantId,
  name,
  onClose,
}: {
  cycleId: string;
  participantId: string;
  name: string;
  onClose: () => void;
}) {
  const t = useTranslations('takeMoney');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const apiError = useApiError();
  const { formatNumber } = useNumberFormat();
  const { addToast } = useToast();
  const refresh = useRefreshTaken(cycleId);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);

  const preview = useQuery<ExitPreview>({
    queryKey: ['take-money', cycleId, 'exit', participantId],
    queryFn: () => api.get(`/cycles/${cycleId}/participants/${participantId}/exit`).then((r) => r.data.data ?? r.data),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/cycles/${cycleId}/participants/${participantId}/exit`, body),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: () => {
      refresh();
      void preview.refetch();
      addToast(t('exit.saved', { name }), 'success');
      onClose();
    },
    onError: (e) => {
      refresh();
      setProblem(apiError(e, t('exit.failed')));
    },
  });

  const f = preview.data;
  const loadProblem = preview.isError ? apiError(preview.error, t('exit.failed')) : null;
  const row = (label: ReactNode, value: string, testId: string, strong = false) => (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd data-testid={testId} className={cn('whitespace-nowrap tabular-nums', strong ? 'font-semibold text-foreground' : 'text-foreground')}>
        <Money value={value} />
      </dd>
    </div>
  );

  return (
    <Dialog
      title={t('exit.title', { name })}
      description={t('exit.hint')}
      onClose={onClose}
      busy={save.isPending}
      cardProps={{ 'data-testid': 'exit-investor-dialog' }}
      footer={
        <FormActions
          form="exit-investor-form"
          onCancel={onClose}
          cancelLabel={tc('cancel')}
          submitLabel={t('exit.submit')}
          busy={save.isPending}
          disabled={!f}
        />
      }
    >
      <ValidatedForm
        id="exit-investor-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!f || sending.current) return;
          setProblem(null);
          sending.current = true;
          const fd = new FormData(e.currentTarget);
          save.mutate({
            exitedOn: (fd.get('exitedOn') as string) || undefined,
            note: ((fd.get('note') as string) || '').trim() || undefined,
          });
        }}
      >
        <DialogAlert message={problem ?? loadProblem} testId="exit-investor-problem" />
        {preview.isLoading && (
          <SkeletonRegion testId="exit-investor-loading">
            {repeat(5, (i) => (
              <SkeletonText key={i} className="w-full" />
            ))}
          </SkeletonRegion>
        )}
        {f && (
          <dl data-testid="exit-figures" className="divide-y divide-border rounded-lg border border-border px-3 text-sm">
            {row(t('exit.capital'), f.capitalEgp, 'exit-capital')}
            {row(
              t.rich('exit.profitShare', {
                pct: () => <bdi dir="ltr">{formatNumber(num(f.sharePct), { maximumFractionDigits: 2 })}%</bdi>,
                profit: () => <Money value={f.cycleProfitEgp} />,
              }),
              f.profitEgp,
              'exit-profit',
            )}
            {num(f.investorFeeEgp) > 0 && (
              <p data-testid="exit-fee" className="py-1 text-xs text-muted-foreground">
                {t.rich('exit.afterFee', { fee: () => <Money value={f.investorFeeEgp} />, gross: () => <Money value={f.grossProfitEgp} /> })}
              </p>
            )}
            {num(f.takenProfitEgp) > 0 && row(t('exit.takenProfit'), String(-num(f.takenProfitEgp)), 'exit-taken-profit')}
            {num(f.takenCapitalEgp) > 0 && row(t('exit.takenCapital'), String(-num(f.takenCapitalEgp)), 'exit-taken-capital')}
            {row(t('exit.payout'), f.payoutEgp, 'exit-payout', true)}
          </dl>
        )}
        {f && (
          <p data-testid="exit-split" className="-mt-2 text-xs text-muted-foreground">
            {t.rich('exit.split', { profit: () => <Money value={f.payProfitEgp} />, capital: () => <Money value={f.payCapitalEgp} /> })}
          </p>
        )}
        <p data-testid="exit-from" className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
          {t('exit.from')}
        </p>
        <FieldLabel label={t('exit.date')} required>
          <DatePicker name="exitedOn" required disableFuture defaultValue={businessToday()} />
        </FieldLabel>
        <FieldLabel label={t('note')}>
          <textarea name="note" rows={2} maxLength={500} placeholder={tph('profitDrawNote')} className={inputClass} />
        </FieldLabel>
      </ValidatedForm>
    </Dialog>
  );
}

/** Undo one part taken — profit or capital — once, with a reason. Both go through the same endpoint. */
export function UndoTakenDialog({ cycleId, taken, onClose }: { cycleId: string; taken: Taken; onClose: () => void }) {
  const t = useTranslations('takeMoney');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const { addToast } = useToast();
  const refresh = useRefreshTaken(cycleId);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);

  const run = useMutation({
    mutationFn: () => api.post(`/profit-draws/${taken.id}/reverse`, { reason: reason.trim() }),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: () => {
      refresh();
      addToast(t('undoSaved'), 'success');
      onClose();
    },
    onError: (e) => {
      refresh();
      setProblem(apiError(e, tc('operationFailed')));
    },
  });

  return (
    <Dialog
      size="sm"
      title={t(`undoTitle${taken.kind}`)}
      description={t.rich('undoHint', {
        amount: () => <Money value={taken.amountEgp} />,
        name: taken.name,
        day: formatDate(taken.takenOn),
      })}
      onClose={onClose}
      busy={run.isPending}
      cardProps={{ 'data-testid': 'undo-taken-dialog' }}
      footer={
        <FormActions
          form="undo-taken-form"
          onCancel={onClose}
          cancelLabel={tc('cancel')}
          submitLabel={t('undo')}
          busy={run.isPending}
          disabled={!reason.trim()}
        />
      }
    >
      <ValidatedForm
        id="undo-taken-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!reason.trim() || sending.current) return;
          sending.current = true;
          run.mutate();
        }}
      >
        <DialogAlert message={problem} testId="undo-taken-problem" />
        <FieldLabel label={t('reason')} required>
          <input
            name="reason"
            required
            maxLength={500}
            placeholder={tph('reverseReason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={inputClass}
          />
        </FieldLabel>
      </ValidatedForm>
    </Dialog>
  );
}

/** The card above while it loads: the title, the two figures and three people's rows. */
export function TakeMoneyCardSkeleton() {
  return (
    <section data-testid="take-money-loading" className="overflow-hidden rounded-xl border border-t-[3px] border-border border-t-chip-success bg-card">
      <SkeletonRegion testId="take-money-skeleton">
        <div className="px-5 pb-5 pt-5">
          <div className="mb-3">
            <CardTitle />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {repeat(2, (i) => (
              <div key={i} className={statFrame()}>
                <div className="px-4 pb-3.5 pt-4">
                  <StatHeadSkeleton label="w-28" />
                  <Skeleton className="h-7 w-28" />
                  <SkeletonText size="xs" className="mt-1.5 w-48 max-w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="border-t border-border bg-background/50 px-5 py-4">
          <div className="space-y-2.5">
            {repeat(3, (i) => (
              <div key={i} data-testid="skeleton-row" className="rounded-lg border border-border/80 bg-card p-3.5">
                <SkeletonText className="w-32" />
                <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {repeat(4, (j) => (
                    <div key={j} className="rounded-md bg-background/60 px-2.5 py-2">
                      <SkeletonText size="xs" className="w-16" />
                      <SkeletonText className="mt-1 w-20" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </SkeletonRegion>
    </section>
  );
}
