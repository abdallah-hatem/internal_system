'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { BalanceDay, BalanceMethod } from '@/components/customers/down-payment-dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { BigAmountField, EffectPanel, EffectRow, FormWithEffect } from '@/components/ui/form-parts';
import { Undo2 } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { FillButton } from '@/components/ui/popup-fields';
import { NoteField } from '@/components/ui/popup-parts';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { toCents, useMoneyText, useRefreshMoney, type GivenBack } from '@/lib/customer-balance';
import { businessToday } from '@/lib/dates';
import { newIdempotencyKey } from '@/lib/idempotency-key';
import { useDialogSend } from '@/lib/use-dialog-send';

interface Props {
  customer: { id: string; displayName: string };
  onClose: () => void;
}

/**
 * "Give money back" (BUSINESS_LOGIC §7c): some or all of his balance handed
 * back to him, never more than it. Cash leaves; no sale and no profit was ever
 * made from it, so neither moves. A partner's to do — the server refuses
 * anyone else, and the button is not drawn for them.
 */
export function GiveBackDialog({ customer, balance, onClose }: Props & { balance: number | string }) {
  const t = useTranslations('customerBalance');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const toast = useToast();
  const moneyText = useMoneyText();
  const refreshMoney = useRefreshMoney();
  const { pending, refusal, setRefusal, send } = useDialogSend(t('giveBackFailed'));
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [amount, setAmount] = useState('');
  const [givenOn, setGivenOn] = useState(() => businessToday());
  const [method, setMethod] = useState('CASH');
  const [note, setNote] = useState('');

  const cents = toCents(amount);
  const balanceCents = toCents(balance);
  const over = cents > balanceCents;
  const tooMuch = te('BALANCE_NOT_ENOUGH', {
    customer: customer.displayName,
    balance: moneyText(balanceCents),
    asked: moneyText(cents),
  });
  const money = (value: number) => <Money value={value / 100} className="whitespace-nowrap" />;

  return (
    <Dialog
      title={t('giveBack')}
      subtitle={customer.displayName}
      size="lg"
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'give-back-dialog' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!(cents > 0)) return setRefusal(te('AMOUNT_NOT_POSITIVE'));
        // Said under the amount already.
        if (over) return;
        void send(async () => {
          await api.post(
            `/customers/${customer.id}/balance/give-back`,
            { amount: cents / 100, givenOn, method, ...(note.trim() ? { note: note.trim() } : {}) },
            { headers: { 'Idempotency-Key': idempotencyKey } },
          );
          refreshMoney();
          toast.success(t('given', { amount: moneyText(cents) }));
          onClose();
        });
      }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} disabled={over} label={t('giveBack')} testId="give-back-save" />
        </>
      }
    >
      <FormWithEffect
        effect={
          <EffectPanel testId="give-back-effect">
            <EffectRow label={t('balanceNow')} value={money(balanceCents)} testId="give-back-now" />
            <EffectRow label={t('givenBackNow')} value={money(cents)} testId="give-back-given" />
            <EffectRow
              label={t('balanceLeft')}
              value={over ? '—' : money(balanceCents - cents)}
              tone="good"
              rule
              testId="give-back-left"
            />
            <p className="text-xs text-muted-foreground">{t('giveBackEffect')}</p>
          </EffectPanel>
        }
      >
        <div>
          <BigAmountField
            id="give-back-amount"
            name="amount"
            label={t('giveBackAmount')}
            required
            value={amount}
            currency="EGP"
            error={over ? tooMuch : undefined}
            onChange={(raw) => {
              setAmount(raw);
              setRefusal(null);
            }}
          />
          <FillButton
            label={t('giveBackAll', { amount: moneyText(balanceCents) })}
            fieldId="give-back-amount"
            testId="give-back-all"
            onClick={() => {
              setAmount((balanceCents / 100).toFixed(2));
              setRefusal(null);
            }}
          />
        </div>
        <BalanceDay
          label={t('givenOn')}
          name="givenOn"
          value={givenOn}
          onChange={(day) => {
            setGivenOn(day);
            // A refusal about another day no longer applies.
            setRefusal(null);
          }}
        />
        <BalanceMethod legend={t('howGiven')} value={method} onChange={setMethod} />
        <NoteField
          id="give-back-note"
          label={t('giveBackWhy')}
          value={note}
          onChange={setNote}
          placeholder={t('giveBackWhyPlaceholder')}
        />
        <DialogAlert message={refusal} testId="give-back-refusal" />
      </FormWithEffect>
    </Dialog>
  );
}

/** It was entered by mistake: the money is his balance again, and the server wants to know why. */
export function UndoGiveBackDialog({ customer, given, onClose }: Props & { given: GivenBack }) {
  const t = useTranslations('customerBalance');
  const toast = useToast();
  const moneyText = useMoneyText();
  const refreshMoney = useRefreshMoney();
  const amount = moneyText(toCents(given.amount));
  return (
    <ConfirmDialog
      title={t('undoTitle')}
      subtitle={customer.displayName}
      destructive={false}
      outcomes={[
        { kind: 'goesBack', what: t('undoGoesBack', { amount }) },
        { kind: 'stays', what: t('undoStays') },
      ]}
      reason={{ id: 'undo-give-back-reason', testId: 'undo-give-back-reason', placeholder: t('undoWhyPlaceholder'), maxLength: 500 }}
      confirmLabel={t('undoConfirm')}
      confirmTestId="undo-give-back-confirm"
      refusalTestId="undo-give-back-refusal"
      failed={t('undoFailed')}
      onClose={onClose}
      onConfirm={async (reason) => {
        await api.post(`/customers/${customer.id}/balance/give-back/${given.id}/undo`, { reason });
        refreshMoney();
        toast.success(t('undoneToast', { amount }));
        onClose();
      }}
    />
  );
}

/** Undo's button on a line of money given back. */
export function UndoGiveBackButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations('customerBalance');
  return (
    <button
      type="button"
      data-testid="give-back-undo"
      onClick={onClick}
      className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-8"
    >
      <Undo2 className="size-3.5" />
      {t('undo')}
    </button>
  );
}
