'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCodeLabel } from '@/lib/labels';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useDialogSend } from '@/lib/use-dialog-send';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/toast';
import { Money } from '@/components/ui/money';
import { DatePicker } from '@/components/ui/date-picker';
import { Select } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldLabel } from '@/components/ui/fields';
import { BigAmountField, EffectPanel, EffectRow, FormWithEffect, QtyList } from '@/components/ui/form-parts';
import { FillButton, popupInputClass } from '@/components/ui/popup-fields';
import { TakingRows } from '@/components/partners/account-dialogs';
import { ValidatedForm } from '@/components/ui/validated-form';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { AlertTriangle, Undo2 } from '@/components/ui/icons';

/**
 * "Take money from this cycle" / «سحب أموال من هذه الدورة» (BUSINESS_LOGIC §8,
 * owner 2026-11-10) — it replaced "Profit taken" and "Capital
 * back early". What each one can take is on their own card (`MoneyPersonCard`,
 * owner 2026-12-27); what the takes come out of, and each one so far, is
 * `TakenCard`. The rules and the records stay two: profit taken is anyone's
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

const linkButton =
  'inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0';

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
      // The same people's cards: an exit changes who is on the cycle and what each put in.
      ['account-funding', cycleId],
      ['partner-money', cycleId],
    ]) {
      void qc.invalidateQueries({ queryKey });
    }
  };
}

/** What each person can take from the cycle, and what was taken: read once, shown on the people's cards and in `TakenCard`. */
export function useTakeMoney(cycleId: string) {
  const canRead = useCan('takeMoney.read');
  const query = useQuery<TakeMoneyView>({
    queryKey: ['take-money', cycleId],
    queryFn: () => api.get(`/cycles/${cycleId}/take`).then((r) => r.data.data ?? r.data),
    enabled: canRead,
  });
  const data = query.data;
  const view = !query.isError && data && Array.isArray(data.people) && Array.isArray(data.taken) ? data : undefined;
  return { canRead, isLoading: query.isLoading, view, refetch: query.refetch };
}

/** Why nothing, or no profit, can be taken now: over the people's cards, where the buttons would be. */
export function TakeNotes({ view }: { view: TakeMoneyView | undefined }) {
  const t = useTranslations('takeMoney');
  const codeLabel = useCodeLabel();
  if (!view?.locked && !view?.problem) return null;
  return (
    <div className="space-y-2">
      {view.locked && (
        <p data-testid="take-money-locked" className="rounded-xl bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
          {t('locked', { reason: codeLabel('profitDrawLock', view.locked) })}
        </p>
      )}
      {view.problem && (
        <p data-testid="take-money-problem" className="flex items-start gap-2 rounded-xl bg-warning/10 px-3.5 py-2.5 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          {t('problem')}
        </p>
      )}
    </div>
  );
}

/** What the takes come out of — profit collected, capital recovered — and every one so far, with its undo. */
export function TakenCard({ cycleId, take }: { cycleId: string; take: ReturnType<typeof useTakeMoney> }) {
  const t = useTranslations('takeMoney');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const canReverse = useCan('profitDraw.reverse');
  const [undoing, setUndoing] = useState<Taken | null>(null);

  if (!take.canRead) return null;
  if (take.isLoading) return <TakenCardSkeleton />;
  const data = take.view;
  if (!data) {
    return (
      <section data-testid="take-money-error" className={CARD}>
        <CardTitle />
        <EmptyState
          size="compact"
          icon={AlertTriangle}
          title={t('loadFailed')}
          action={{ label: t('retry'), onClick: () => void take.refetch() }}
          className="text-destructive"
        />
      </section>
    );
  }

  const anyExited = data.people.some((p) => p.exit);
  const pct = (v: string) => <bdi dir="ltr">{formatNumber(num(v), { maximumFractionDigits: 2 })}</bdi>;

  return (
    <section data-testid="take-money-card" className={cn(CARD, 'space-y-4')}>
      <div>
        <CardTitle />
        <p className="mt-1 text-sm text-muted-foreground">{data.people.length === 0 ? t('noPeople') : t('intro')}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-xl bg-muted p-3.5">
          <p className="text-xs font-semibold text-muted-foreground">{t('collected')}</p>
          <p data-testid="take-money-collected" className={cn(FIGURE, num(data.collectedProfitEgp) > 0 ? 'text-success' : 'text-foreground')}>
            <Money value={data.collectedProfitEgp} currencyClassName={STAT_CURRENCY} />
          </p>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <p>{t('collectedHint')}</p>
            {data.profitEgp !== null && (
              <p>{t.rich('profitSoFar', { amount: () => <Money value={data.profitEgp} />, pct: () => pct(data.sharePaidPct) })}</p>
            )}
          </div>
        </div>
        <div className="min-w-0 rounded-xl bg-muted p-3.5">
          <p className="text-xs font-semibold text-muted-foreground">{t('recovered')}</p>
          <p data-testid="take-money-recovered" className={cn(FIGURE, 'text-foreground')}>
            <bdi dir="ltr">{formatNumber(num(data.recoveredPct), { maximumFractionDigits: 2 })}%</bdi>
          </p>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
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

      {data.taken.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noneYet')}</p>
      ) : (
        <QtyList>
          {data.taken.map((d) => {
            const standing = !d.reversedAt && !d.settled && !d.exit;
            return (
              <li
                key={d.id}
                data-testid="taken-row"
                data-taken={d.id}
                data-kind={d.kind}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-3 text-sm"
              >
                <div className="min-w-0 flex-1 basis-40">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <bdi className="min-w-0 font-semibold text-foreground [overflow-wrap:anywhere]">{d.name}</bdi>
                    <span
                      data-testid="taken-kind"
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                        d.kind === 'PROFIT' ? 'bg-success/10 text-success' : 'bg-info/12 text-info',
                      )}
                    >
                      {t(`kind${d.kind}`)}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">{formatDate(d.takenOn)}</p>
                  {d.note && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]"><bdi>{d.note}</bdi></p>}
                  {d.reversedAt && (
                    <p data-testid="taken-reversed" className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {d.reversalReason ? t('reversedReason', { reason: d.reversalReason }) : t('reversed')}
                    </p>
                  )}
                  {d.settled && !d.reversedAt && (
                    <p data-testid="taken-settled" className="text-xs text-muted-foreground">{t(`settled${d.kind}`)}</p>
                  )}
                  {d.exit && <p data-testid="taken-exit" className="text-xs text-muted-foreground">{t('exit.paidAtExit')}</p>}
                </div>
                <div className="ms-auto flex items-center gap-3">
                  <Money
                    value={d.amountEgp}
                    className={cn('font-semibold whitespace-nowrap tabular-nums', d.reversedAt ? 'text-muted-foreground line-through' : 'text-foreground')}
                  />
                  {standing && canReverse && !data.locked && (
                    <button type="button" data-testid="undo-taken" onClick={() => setUndoing(d)} className={linkButton}>
                      <Undo2 className="size-4" aria-hidden="true" />
                      {t('undo')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </QtyList>
      )}

      {undoing && <UndoTakenDialog cycleId={cycleId} taken={undoing} onClose={() => setUndoing(null)} />}
    </section>
  );
}

const CARD = 'rounded-xl border border-border bg-card p-4 sm:p-5';
const FIGURE = 'mt-0.5 font-display text-[1.75rem] leading-tight font-extrabold tabular-nums';

function CardTitle() {
  const t = useTranslations('takeMoney');
  return <h2 className="apex-heading text-xl leading-tight font-extrabold text-foreground">{t('historyHeading')}</h2>;
}

/** One take: pick who, an amount up to his total; the split is shown before Take is pressed. */
export function TakeMoneyDialog({
  cycleId,
  code,
  people,
  defaultPerson,
  onClose,
}: {
  cycleId: string;
  /** The cycle's code, under the title. */
  code: string;
  people: TakePerson[];
  /** The signed-in partner, when he is on this cycle. */
  defaultPerson?: string;
  onClose: () => void;
}) {
  const t = useTranslations('takeMoney');
  const ta = useTranslations('accounts');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { formatMoney } = useNumberFormat();
  const { addToast } = useToast();
  const refresh = useRefreshTaken(cycleId);
  const [who, setWho] = useState(defaultPerson ?? '');
  const [amount, setAmount] = useState('');
  const { pending, refusal, setRefusal, send } = useDialogSend(t('failed'));
  const chosen = people.find((p) => p.userId === who);
  const profitRoom = piastres(chosen?.profit?.availableEgp);
  const capitalRoom = piastres(chosen?.capital.availableEgp);
  const total = piastres(chosen?.availableEgp);
  const asked = piastres(amount);
  const split = chosen ? splitTake(asked, profitRoom, capitalRoom) : null;

  const part = (v: number) => <Money value={v / 100} />;

  return (
    <Dialog
      size="wide"
      title={t('takeTitle')}
      subtitle={code}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'take-money-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary form="take-money-form" pending={pending} label={t('take')} />
        </>
      }
    >
      <ValidatedForm
        id="take-money-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!chosen) return;
          if (!(asked > 0)) return setRefusal(t('notPositive'));
          if (asked > total) {
            return setRefusal(
              total <= 0
                ? t('nothingAvailable', { name: chosen.name })
                : t('overAvailable', { name: chosen.name, max: formatMoney(total / 100) }),
            );
          }
          const fd = new FormData(e.currentTarget);
          const body = {
            userId: chosen.userId,
            amountEgp: asked / 100,
            takenOn: (fd.get('takenOn') as string) || undefined,
            note: ((fd.get('note') as string) || '').trim() || undefined,
          };
          void send(async () => {
            try {
              await api.post(`/cycles/${cycleId}/take`, body);
            } finally {
              // Also after a refusal: the server's figures may have moved since the card was read.
              refresh();
            }
            addToast(t('saved', { name: chosen.name }), 'success');
            onClose();
          });
        }}
      >
        <FormWithEffect
          effect={
            <EffectPanel title={t('theirMoney')} testId="take-effect">
              {chosen && (
                <>
                  <EffectRow testId="take-money-max" label={t('colTotal')} value={<Money value={chosen.availableEgp} />} />
                  <p data-testid="take-rooms" className="text-xs text-muted-foreground">
                    {t.rich('rooms', { profit: () => part(profitRoom), capital: () => part(capitalRoom) })}
                  </p>
                  <TakingRows can={total / 100} amount={amount} testId="take" />
                </>
              )}
              {split && (
                <p data-testid="take-split">
                  <span className="block text-xs text-muted-foreground">{t('splitLabel')}</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {split.profit > 0 && split.capital > 0
                      ? t.rich('splitBoth', { profit: () => part(split.profit), capital: () => part(split.capital) })
                      : split.profit > 0
                        ? t.rich('splitProfit', { profit: () => part(split.profit) })
                        : t.rich('splitCapital', { capital: () => part(split.capital) })}
                  </span>
                </p>
              )}
              <p className="text-xs text-muted-foreground">{t('takeHint')}</p>
            </EffectPanel>
          }
        >
          <FieldLabel label={t('person')} required>
            <Select
              kind="person"
              name="person"
              required
              value={who}
              onChange={(v) => {
                setWho(v);
                setRefusal(null);
              }}
              placeholder={tph('choosePerson')}
              options={people.map((p) => ({ value: p.userId, label: p.name }))}
            />
          </FieldLabel>
          <div>
            <BigAmountField
              id="take-money-amount"
              name="amountEgp"
              required
              label={t('amount')}
              value={amount}
              onChange={(v) => {
                setAmount(v);
                setRefusal(null);
              }}
              currency="EGP"
              placeholder={tph('money')}
            />
            {chosen && total > 0 && (
              <FillButton
                testId="take-all"
                fieldId="take-money-amount"
                label={ta.rich('allOfIt', { amount: () => part(total) })}
                onClick={() => {
                  setAmount(String(total / 100));
                  setRefusal(null);
                }}
              />
            )}
          </div>
          <FieldLabel label={t('date')} required>
            <DatePicker name="takenOn" required disableFuture defaultValue={businessToday()} />
          </FieldLabel>
          <FieldLabel label={t('note')} optional>
            <textarea name="note" rows={2} maxLength={500} placeholder={tph('profitDrawNote')} className={cn(popupInputClass, 'resize-y')} />
          </FieldLabel>
        </FormWithEffect>
        <DialogAlert message={refusal} testId="take-money-problem" />
      </ValidatedForm>
    </Dialog>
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
  const { pending, refusal, send } = useDialogSend(t('exit.failed'));

  const preview = useQuery<ExitPreview>({
    queryKey: ['take-money', cycleId, 'exit', participantId],
    queryFn: () => api.get(`/cycles/${cycleId}/participants/${participantId}/exit`).then((r) => r.data.data ?? r.data),
    retry: false,
  });
  const f = preview.data;
  const loadProblem = preview.isError ? apiError(preview.error, t('exit.failed')) : null;
  const figure = (value: string, testId: string, className?: string) => (
    <span data-testid={testId}>
      <Money value={value} className={className} />
    </span>
  );

  return (
    <Dialog
      title={t('exit.title', { name })}
      description={t('exit.hint')}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'exit-investor-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary form="exit-investor-form" pending={pending} disabled={!f} label={t('exit.submit')} />
        </>
      }
    >
      <ValidatedForm
        id="exit-investor-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!f) return;
          const fd = new FormData(e.currentTarget);
          const body = {
            exitedOn: (fd.get('exitedOn') as string) || undefined,
            note: ((fd.get('note') as string) || '').trim() || undefined,
          };
          void send(async () => {
            try {
              await api.post(`/cycles/${cycleId}/participants/${participantId}/exit`, body);
            } finally {
              refresh();
            }
            void preview.refetch();
            addToast(t('exit.saved', { name }), 'success');
            onClose();
          });
        }}
      >
        {preview.isLoading && (
          <SkeletonRegion testId="exit-investor-loading" className="space-y-2.5 rounded-xl bg-muted p-4">
            {repeat(3, (i) => (
              <div key={i} className="flex justify-between gap-3">
                <SkeletonText className="w-2/5" />
                <SkeletonText className="w-24" />
              </div>
            ))}
            <Skeleton className="h-7 w-full" />
          </SkeletonRegion>
        )}
        {f && (
          <EffectPanel testId="exit-figures" className="sm:min-h-0">
            <EffectRow label={t('exit.capital')} value={figure(f.capitalEgp, 'exit-capital')} />
            <EffectRow
              label={t.rich('exit.profitShare', {
                pct: () => <bdi dir="ltr">{formatNumber(num(f.sharePct), { maximumFractionDigits: 2 })}%</bdi>,
                profit: () => <Money value={f.cycleProfitEgp} />,
              })}
              value={figure(f.profitEgp, 'exit-profit')}
            />
            {num(f.investorFeeEgp) > 0 && (
              <p data-testid="exit-fee" className="text-xs text-muted-foreground">
                {t.rich('exit.afterFee', { fee: () => <Money value={f.investorFeeEgp} />, gross: () => <Money value={f.grossProfitEgp} /> })}
              </p>
            )}
            {num(f.takenProfitEgp) > 0 && (
              <EffectRow tone="bad" label={t('exit.takenProfit')} value={figure(String(-num(f.takenProfitEgp)), 'exit-taken-profit')} />
            )}
            {num(f.takenCapitalEgp) > 0 && (
              <EffectRow tone="bad" label={t('exit.takenCapital')} value={figure(String(-num(f.takenCapitalEgp)), 'exit-taken-capital')} />
            )}
            <EffectRow
              rule
              label={<span className="font-semibold text-foreground">{t('exit.payout')}</span>}
              value={figure(f.payoutEgp, 'exit-payout', 'font-display text-2xl leading-none font-extrabold')}
            />
            <p data-testid="exit-split" className="text-xs text-muted-foreground">
              {t.rich('exit.split', { profit: () => <Money value={f.payProfitEgp} />, capital: () => <Money value={f.payCapitalEgp} /> })}
            </p>
          </EffectPanel>
        )}
        <p data-testid="exit-from" className="text-xs text-muted-foreground">
          {t('exit.from')}
        </p>
        <FieldLabel label={t('exit.date')} required>
          <DatePicker name="exitedOn" required disableFuture defaultValue={businessToday()} />
        </FieldLabel>
        <FieldLabel label={t('note')} optional>
          <textarea name="note" rows={2} maxLength={500} placeholder={tph('profitDrawNote')} className={cn(popupInputClass, 'resize-y')} />
        </FieldLabel>
        <DialogAlert message={refusal ?? loadProblem} testId="exit-investor-problem" />
      </ValidatedForm>
    </Dialog>
  );
}

/** Undo one part taken — profit or capital — once, with a reason. Both go through the same endpoint. */
export function UndoTakenDialog({ cycleId, taken, onClose }: { cycleId: string; taken: Taken; onClose: () => void }) {
  const t = useTranslations('takeMoney');
  const tph = useTranslations('placeholders');
  const { formatDate } = useDateFormat();
  const { addToast } = useToast();
  const refresh = useRefreshTaken(cycleId);

  return (
    <ConfirmDialog
      title={t(`undoTitle${taken.kind}`)}
      subtitle={`${taken.name} · ${formatDate(taken.takenOn)}`}
      formId="undo-taken-form"
      cardProps={{ 'data-testid': 'undo-taken-dialog' }}
      refusalTestId="undo-taken-problem"
      outcomes={[
        { kind: 'goesBack', what: t.rich('undoGoesBack', { amount: () => <Money value={taken.amountEgp} /> }) },
        { kind: 'comesOff', what: t('undoComesOff', { name: taken.name }) },
        { kind: 'stays', what: t('undoStays') },
      ]}
      reason={{ id: 'undo-taken-reason', maxLength: 500, placeholder: tph('reverseReason') }}
      confirmLabel={t('undo')}
      onConfirm={async (reason) => {
        try {
          await api.post(`/profit-draws/${taken.id}/reverse`, { reason });
        } finally {
          refresh();
        }
        addToast(t('undoSaved'), 'success');
        onClose();
      }}
      onClose={onClose}
    />
  );
}

/** `TakenCard` while it loads: its real title, the two figures and a few takes. */
export function TakenCardSkeleton() {
  return (
    <section data-testid="take-money-loading" className={cn(CARD, 'space-y-4')}>
      <CardTitle />
      <SkeletonRegion testId="take-money-skeleton" className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {repeat(2, (i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <div className="space-y-3">
          {repeat(2, (i) => (
            <div key={i} className="flex justify-between gap-3">
              <SkeletonText className="w-40" />
              <SkeletonText className="w-24" />
            </div>
          ))}
        </div>
      </SkeletonRegion>
    </section>
  );
}
