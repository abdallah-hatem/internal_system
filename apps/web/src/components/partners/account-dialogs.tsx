'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCurrencyRates } from '@/lib/currency-rates';
import { businessToday } from '@/lib/dates';
import { egpAtRate } from '@/lib/egp-at-rate';
import { useDialogSend } from '@/lib/use-dialog-send';
import { useToast } from '@/components/ui/toast';
import { fundingPct } from '@/components/cycles/funding-summary';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { Money } from '@/components/ui/money';
import { DatePicker } from '@/components/ui/date-picker';
import { Select } from '@/components/ui/select';
import { CurrencyRateFields } from '@/components/ui/currency-rate-fields';
import { FieldLabel, FieldMark } from '@/components/ui/fields';
import { BigAmountField, EffectBar, EffectPanel, EffectRow, FormWithEffect } from '@/components/ui/form-parts';
import { FillButton, popupInputClass } from '@/components/ui/popup-fields';
import { ValidatedForm } from '@/components/ui/validated-form';

/**
 * The dialogs a partner's running account needs (BUSINESS_LOGIC §8, owner
 * 2026-10-25): record a payment they made to a supplier (an advance), take
 * money out, reverse an entry, set a cycle's funding target. Opened from the
 * Partners page and the cycle's funding panel alike — one form each. Every
 * rule (never below zero, no future date, the rate) is the server's; the
 * screen says its refusal.
 */

export interface AccountMovement {
  id: string;
  kind: 'ADVANCE' | 'CONTRIBUTION' | 'WITHDRAWAL' | 'PAYOUT_LEFT_IN' | 'EXPENSE_PAID';
  amountEgp: string;
  signedEgp: string;
  amount: string;
  currency: string;
  fxRateToEgp: string;
  occurredOn: string;
  cycleId: string | null;
  cycleCode: string | null;
  settlementId: string | null;
  /** The shipping payment it was taken for (§2, 2027-01-01): undone with that payment, not here. */
  freightPaymentId?: string | null;
  note: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
}

export interface PartnerAccount {
  partnerUserId: string;
  name: string;
  email: string;
  active: boolean;
  balanceEgp: string;
  advancedEgp: string;
  leftInEgp: string;
  /** Expenses he paid from his own pocket (§9 "Paid by"): the business owes them back. */
  expensesPaidEgp?: string;
  contributedEgp: string;
  withdrawnEgp: string;
  /** His balance by pot (owner 2026-10-26): money tied to no cycle, which is all that can come out… */
  untiedEgp: string;
  /** …and each cycle's undrawn advances, which only that cycle can draw. */
  byCycle: { cycleId: string; cycleCode: string; amountEgp: string }[];
  movements: AccountMovement[];
}

/** Everything an account change can move, refreshed together. */
export function useRefreshAccounts() {
  const qc = useQueryClient();
  return () => {
    for (const key of [['partner-accounts'], ['account-funding'], ['cycle'], ['cycles'], ['landedCost'], ['users', 'participation']]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };
}

/** The form's own line for a refusal, or a note, as the server takes it. */
const optional = (value: FormDataEntryValue | null) => ((value as string) || '').trim() || undefined;

function NoteInput({ placeholder }: { placeholder: string }) {
  const t = useTranslations('accounts');
  return (
    <FieldLabel label={t('note')} optional>
      <input name="note" maxLength={500} placeholder={placeholder} className={popupInputClass} />
    </FieldLabel>
  );
}

/** They paid a supplier for a cycle from their own pocket. */
export function RecordAdvanceDialog({
  partners,
  partnerUserId,
  cycles,
  cycleId,
  onClose,
}: {
  /** Who may have paid, each with what their account holds now (`balanceEgp`). */
  partners: { partnerUserId: string; name: string; balanceEgp: string }[];
  /** Preselected partner; the cards stay to change it. */
  partnerUserId?: string;
  /** The cycles they may have paid for, each with its currency. */
  cycles: { id: string; code: string; currency: string }[];
  /** A fixed cycle (from the cycle's own page): no cycle picker. */
  cycleId?: string;
  onClose: () => void;
}) {
  const t = useTranslations('accounts');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { addToast } = useToast();
  const refresh = useRefreshAccounts();
  const rates = useCurrencyRates();
  const [who, setWho] = useState(partnerUserId ?? '');
  const [cycle, setCycle] = useState(cycleId ?? '');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<string | null>(null);
  const [rate, setRate] = useState('');
  const { pending, refusal, setRefusal, send } = useDialogSend(t('advanceFailed'));
  const chosen = cycles.find((c) => c.id === cycle);
  const currencies = [...new Set(['EGP', ...(chosen ? [chosen.currency] : []), ...Object.keys(rates)])];
  const paidIn = currency ?? chosen?.currency ?? 'EGP';
  const partner = partners.find((p) => p.partnerUserId === who);
  const adds = egpAtRate(amount, rate);

  return (
    <Dialog
      size="wide"
      title={t('advanceTitle')}
      subtitle={cycleId ? chosen?.code : undefined}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'record-advance-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary form="record-advance-form" pending={pending} label={t('recordPayment')} />
        </>
      }
    >
      <ValidatedForm
        id="record-advance-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const typedRate = fd.get('fxRateToEgp');
          const body = {
            cycleId: cycle,
            amount: Number(amount),
            currency: fd.get('currency') || 'EGP',
            ...(typedRate ? { fxRateToEgp: Number(typedRate) } : {}),
            paidOn: (fd.get('paidOn') as string) || undefined,
            note: optional(fd.get('note')),
          };
          void send(async () => {
            await api.post(`/partner-accounts/${who}/advances`, body);
            refresh();
            addToast(t('advanceSaved', { name: partner?.name ?? '' }), 'success');
            onClose();
          });
        }}
      >
        <FormWithEffect
          effect={
            <EffectPanel title={t('theAccount')} testId="advance-effect">
              {partner && <EffectRow label={t('before')} value={<Money value={partner.balanceEgp} />} />}
              <EffectRow
                testId="advance-adds"
                label={t('thisAdds')}
                tone={adds ? 'good' : 'plain'}
                value={adds === null ? '—' : <Money value={adds} />}
              />
              {partner && adds !== null && (
                <EffectRow
                  rule
                  testId="advance-after"
                  label={t('after')}
                  value={<Money value={Math.round((Number(partner.balanceEgp) + adds) * 100) / 100} />}
                />
              )}
              <p className="text-xs text-muted-foreground">
                {chosen ? t.rich('countsTowards', { cycle: () => <bdi>{chosen.code}</bdi> }) : t('cashStays')}
              </p>
            </EffectPanel>
          }
        >
          <BigAmountField
            id="advance-amount"
            name="amount"
            required
            label={t('amountPaid')}
            value={amount}
            onChange={(v) => {
              setAmount(v);
              setRefusal(null);
            }}
            currency={paidIn}
            placeholder={tph('money')}
          />
          <ChoiceCards
            name="partner"
            compact
            required
            columns="grid-cols-2 sm:grid-cols-3"
            legend={
              <>
                {t('whoPaid')}
                <FieldMark required />
              </>
            }
            value={who}
            onChange={(v) => {
              setWho(v);
              setRefusal(null);
            }}
            options={partners.map((p) => ({ value: p.partnerUserId, label: p.name }))}
          />
          {!cycleId && (
            <FieldLabel label={t('forCycle')} required>
              <Select
                kind="cycle"
                name="cycle"
                required
                value={cycle}
                onChange={(v) => {
                  setCycle(v);
                  setCurrency(null);
                  setRefusal(null);
                }}
                placeholder={tph('chooseCycle')}
                searchPlaceholder={tph('searchCycles')}
                options={cycles.map((c) => ({ value: c.id, label: c.code, hint: c.currency }))}
              />
            </FieldLabel>
          )}
          {/* Keyed by the cycle, so picking another cycle starts its currency over. */}
          <CurrencyRateFields
            key={chosen?.id ?? 'none'}
            rateName="fxRateToEgp"
            currencies={currencies}
            defaultCurrency={chosen?.currency ?? 'EGP'}
            currencyLabel={t('currency')}
            rateLabel={t('rate')}
            required
            onCurrencyChange={setCurrency}
            onRateChange={setRate}
            trail={
              <FieldLabel label={t('datePaid')} required>
                <DatePicker name="paidOn" required disableFuture defaultValue={businessToday()} />
              </FieldLabel>
            }
          />
          <NoteInput placeholder={tph('advanceNote')} />
        </FormWithEffect>
        <DialogAlert message={refusal} />
      </ValidatedForm>
    </Dialog>
  );
}

/**
 * What is typed off what can be taken, and what is left. Nobody goes below
 * zero: past what there is, it says how far past, never a balance under zero.
 */
export function TakingRows({ can, amount, testId }: { can: number; amount: string; testId: string }) {
  const t = useTranslations('accounts');
  const taking = Number(amount) || 0;
  const left = Math.round((can - taking) * 100) / 100;
  return (
    <>
      <EffectRow
        testId={`${testId}-taking`}
        label={t('takingNow')}
        tone={taking > 0 ? 'bad' : 'plain'}
        value={<Money value={taking > 0 ? -taking : 0} />}
      />
      <EffectRow
        rule
        testId={`${testId}-left`}
        label={left < 0 ? t('tooMuchBy') : t('leftAfter')}
        tone={left < 0 ? 'bad' : 'plain'}
        value={<Money value={Math.abs(left)} />}
      />
    </>
  );
}

/** Money they take out of their account, never more than it holds. */
export function WithdrawDialog({ account, onClose }: { account: PartnerAccount; onClose: () => void }) {
  const t = useTranslations('accounts');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { addToast } = useToast();
  const refresh = useRefreshAccounts();
  const [amount, setAmount] = useState('');
  const { pending, refusal, setRefusal, send } = useDialogSend(t('withdrawFailed'));
  const canTake = Math.max(Number(account.untiedEgp ?? account.balanceEgp), 0);

  return (
    <Dialog
      size="wide"
      title={t('takeOut')}
      subtitle={t('accountOf', { name: account.name })}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'withdraw-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary form="withdraw-form" pending={pending} label={t('takeItOut')} />
        </>
      }
    >
      <ValidatedForm
        id="withdraw-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const body = {
            amountEgp: Number(amount),
            takenOn: (fd.get('takenOn') as string) || undefined,
            note: optional(fd.get('note')),
          };
          void send(async () => {
            await api.post(`/partner-accounts/${account.partnerUserId}/withdrawals`, body);
            refresh();
            addToast(t('withdrawSaved', { name: account.name }), 'success');
            onClose();
          });
        }}
      >
        <FormWithEffect
          effect={
            <EffectPanel title={t('theAccount')} testId="withdraw-effect">
              <EffectRow testId="withdraw-can-take" label={t('canTake')} value={<Money value={canTake} />} />
              <TakingRows can={canTake} amount={amount} testId="withdraw" />
              <p className="text-xs text-muted-foreground">{t('withdrawHint')}</p>
            </EffectPanel>
          }
        >
          <div>
            <BigAmountField
              id="withdraw-amount"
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
            {canTake > 0 && (
              <FillButton
                testId="withdraw-all"
                fieldId="withdraw-amount"
                label={t.rich('allOfIt', { amount: () => <Money value={canTake} /> })}
                onClick={() => {
                  setAmount(canTake.toFixed(2));
                  setRefusal(null);
                }}
              />
            )}
          </div>
          <FieldLabel label={t('date')} required>
            <DatePicker name="takenOn" required disableFuture defaultValue={businessToday()} />
          </FieldLabel>
          <NoteInput placeholder={tph('withdrawNote')} />
        </FormWithEffect>
        <DialogAlert message={refusal} />
      </ValidatedForm>
    </Dialog>
  );
}

/** Reverse one entry, once, with a reason (§9). */
export function ReverseMovementDialog({
  account,
  movement,
  onClose,
}: {
  account: Pick<PartnerAccount, 'partnerUserId' | 'name'>;
  movement: Pick<AccountMovement, 'id' | 'kind' | 'signedEgp' | 'cycleCode'>;
  onClose: () => void;
}) {
  const t = useTranslations('accounts');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { addToast } = useToast();
  const refresh = useRefreshAccounts();
  const signed = Number(movement.signedEgp);
  const parts = { name: account.name, amount: () => <Money value={Math.abs(signed)} /> };

  return (
    <ConfirmDialog
      title={t('reverseTitle')}
      subtitle={[t(`kind.${movement.kind}`), movement.cycleCode].filter(Boolean).join(' · ')}
      formId="reverse-movement-form"
      cardProps={{ 'data-testid': 'reverse-movement-dialog' }}
      outcomes={[
        signed > 0
          ? { kind: 'comesOff' as const, what: t.rich('reverseComesOff', parts) }
          : { kind: 'goesBack' as const, what: t.rich('reverseGoesBack', parts) },
        // Drawn into a cycle: what they have in that cycle goes down with it.
        ...(movement.kind === 'CONTRIBUTION' && movement.cycleCode
          ? [{ kind: 'comesOff' as const, what: t('reverseCycle', { name: account.name, cycle: movement.cycleCode }) }]
          : []),
        { kind: 'stays', what: t('reverseStays') },
      ]}
      reason={{ id: 'reverse-movement-reason', maxLength: 500, placeholder: tph('reverseReason') }}
      confirmLabel={t('reverse')}
      onConfirm={async (reason) => {
        await api.post(`/partner-accounts/${account.partnerUserId}/movements/${movement.id}/reverse`, { reason });
        refresh();
        addToast(t('reversedDone'), 'success');
        onClose();
      }}
      onClose={onClose}
    >
      {movement.kind === 'ADVANCE' && <p className="text-xs text-muted-foreground">{t('reverseHint')}</p>}
    </ConfirmDialog>
  );
}

/** A cycle's optional funding target, in its own currency at the rate typed. */
export function FundingTargetDialog({
  cycleId,
  code,
  cycleCurrency,
  target,
  putIn,
  onClose,
}: {
  cycleId: string;
  code: string;
  cycleCurrency: string;
  target: { amount: string; currency: string; fxRateToEgp: string } | null;
  /** Everything put into the cycle so far, as the funding card has it. */
  putIn: { totalEgp: string; inTargetCurrency: string | null };
  onClose: () => void;
}) {
  const t = useTranslations('accounts');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { addToast } = useToast();
  const refresh = useRefreshAccounts();
  const rates = useCurrencyRates();
  const [amount, setAmount] = useState(target?.amount ?? '');
  const [currency, setCurrency] = useState(target?.currency ?? cycleCurrency);
  const [rate, setRate] = useState('');
  const { pending, refusal, setRefusal, send } = useDialogSend(t('targetFailed'));

  const save = (body: Record<string, unknown>) =>
    void send(async () => {
      await api.put(`/cycles/${cycleId}/funding-target`, body);
      refresh();
      addToast(t('targetSaved'), 'success');
      onClose();
    });

  // How much of it that is depends on the target's currency and rate: known in
  // pounds, and for the target as it stands. For any other the server works it
  // out on saving, so no share is shown (a payment in the target's own currency
  // counts at its face, one in another at the rate).
  const asStands = !!target && currency === target.currency && Number(rate) === Number(target.fxRateToEgp);
  const paid = currency === 'EGP' ? Number(putIn.totalEgp) : asStands && putIn.inTargetCurrency !== null ? Number(putIn.inTargetCurrency) : null;
  const needs = Number(amount) || 0;
  const pct = paid !== null && needs > 0 ? fundingPct(paid, needs) : null;

  return (
    <Dialog
      title={t('targetTitle')}
      subtitle={code}
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'funding-target-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          {target && (
            <button
              type="button"
              data-testid="remove-target"
              onClick={() => save({ amount: null })}
              disabled={pending}
              className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-lg border border-border bg-card px-4 py-2 text-base font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10 sm:text-sm"
            >
              {t('removeTarget')}
            </button>
          )}
          <DialogPrimary form="funding-target-form" pending={pending} label={t('saveTarget')} />
        </>
      }
    >
      <ValidatedForm
        id="funding-target-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const typedRate = fd.get('fxRateToEgp');
          save({
            amount: Number(amount),
            currency: fd.get('currency') || cycleCurrency,
            ...(typedRate ? { fxRateToEgp: Number(typedRate) } : {}),
          });
        }}
      >
        <BigAmountField
          id="target-amount"
          name="amount"
          required
          label={t('targetAmount')}
          value={amount}
          onChange={(v) => {
            setAmount(v);
            setRefusal(null);
          }}
          currency={currency}
          placeholder={tph('money')}
        />
        <CurrencyRateFields
          rateName="fxRateToEgp"
          currencies={[...new Set(['EGP', cycleCurrency, ...Object.keys(rates)])]}
          defaultCurrency={target?.currency ?? cycleCurrency}
          defaultRate={target?.fxRateToEgp}
          currencyLabel={t('currency')}
          rateLabel={t('rate')}
          required
          onCurrencyChange={setCurrency}
          onRateChange={setRate}
        />
        <EffectPanel testId="target-effect" className="sm:min-h-0">
          <EffectRow
            testId="target-put-in"
            label={t('putInSoFar')}
            value={paid === null ? <Money value={putIn.totalEgp} /> : <Money value={paid} currency={currency} />}
          />
          {pct !== null && paid !== null && (
            <>
              <EffectBar parts={[{ value: paid, tone: 'good' }]} total={needs} />
              <p data-testid="target-progress" className="text-xs text-muted-foreground">
                {pct >= 100
                  ? t('targetReached')
                  : t.rich('targetToGo', { pct, left: () => <Money value={needs - paid} currency={currency} /> })}
              </p>
            </>
          )}
        </EffectPanel>
        <DialogAlert message={refusal} />
      </ValidatedForm>
    </Dialog>
  );
}
