'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { BigAmountField, EffectPanel, EffectRow, FormWithEffect } from '@/components/ui/form-parts';
import { Banknote, CheckCheck, Landmark, Smartphone, Wallet } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { NoteField } from '@/components/ui/popup-parts';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { toCents, useMoneyText, useRefreshMoney } from '@/lib/customer-balance';
import { businessToday } from '@/lib/dates';
import { newIdempotencyKey } from '@/lib/idempotency-key';
import { useCodeLabel } from '@/lib/labels';
import { useDialogSend } from '@/lib/use-dialog-send';

/** How a down payment comes in, and how it is given back. */
const BALANCE_METHODS = [
  { value: 'CASH', icon: Banknote },
  { value: 'INSTAPAY', icon: Wallet },
  { value: 'BANK_TRANSFER', icon: Landmark },
  { value: 'MOBILE_WALLET', icon: Smartphone },
  { value: 'CHEQUE', icon: CheckCheck },
] as const;

export function BalanceMethod({ legend, value, onChange }: { legend: string; value: string; onChange: (value: string) => void }) {
  const codeLabel = useCodeLabel();
  return (
    <ChoiceCards
      compact
      name="method"
      legend={legend}
      columns="grid-cols-2"
      value={value}
      onChange={onChange}
      options={BALANCE_METHODS.map((m) => ({ value: m.value, label: codeLabel('paymentMethod', m.value), icon: m.icon }))}
    />
  );
}

/** The day money came in, or went back: today unless said otherwise, never a day that has not come. */
export function BalanceDay({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (day: string) => void }) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-foreground">
        {label}
        <FieldMark required />
      </label>
      <DatePicker
        className="max-sm:[&_button]:min-h-11"
        name={name}
        required
        disableFuture
        value={value}
        onChange={(day) => onChange(day || businessToday())}
      />
    </div>
  );
}

/**
 * "Add down payment" (BUSINESS_LOGIC §7c, owner 2026-12-30): money he gives
 * before anything is agreed. It is a payment like any other, sent with
 * `keepExtra`: what he owes is paid first, and the rest waits as his balance.
 *
 * What it will do is a preview from the server's figures; `kept` in the answer
 * is what it did.
 */
export function DownPaymentDialog({
  customer,
  owes,
  balance,
  onClose,
}: {
  customer: { id: string; displayName: string };
  /** What he owes now and what is already with us, from the server. */
  owes: number | string;
  balance: number | string;
  onClose: () => void;
}) {
  const t = useTranslations('customerBalance');
  const tg = useTranslations('payments.goes');
  const tp = useTranslations('payments');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const toast = useToast();
  const moneyText = useMoneyText();
  const refreshMoney = useRefreshMoney();
  const { pending, refusal, setRefusal, send } = useDialogSend(tp('recordFailed'));
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [amount, setAmount] = useState('');
  const [receivedOn, setReceivedOn] = useState(() => businessToday());
  const [method, setMethod] = useState('CASH');
  const [note, setNote] = useState('');

  const cents = toCents(amount);
  const owesCents = toCents(owes);
  const pays = Math.min(cents, owesCents);
  const kept = cents - pays;
  const after = toCents(balance) + kept;
  const money = (value: number) => <Money value={value / 100} className="whitespace-nowrap" />;

  return (
    <Dialog
      title={t('add')}
      subtitle={customer.displayName}
      size="lg"
      onClose={onClose}
      busy={pending}
      cardProps={{ 'data-testid': 'down-payment-dialog' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!(cents > 0)) return setRefusal(te('AMOUNT_NOT_POSITIVE'));
        void send(async () => {
          const res = await api.post(
            '/payments',
            {
              customerId: customer.id,
              amount: cents / 100,
              currency: 'EGP',
              method,
              receivedOn,
              keepExtra: true,
              ...(note.trim() ? { note: note.trim() } : {}),
            },
            { headers: { 'Idempotency-Key': idempotencyKey } },
          );
          const left = toCents(res.data?.data?.kept);
          refreshMoney();
          toast.success(left > 0 ? t('recordedKept', { amount: moneyText(left) }) : t('recorded'));
          onClose();
        });
      }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} testId="down-payment-save" />
        </>
      }
    >
      <FormWithEffect
        effect={
          <EffectPanel testId="down-payment-effect">
            {owesCents > 0 && (
              <>
                <EffectRow label={t('owesNow')} value={money(owesCents)} testId="down-payment-owes" />
                <EffectRow label={t('paysDebt')} value={money(pays)} testId="down-payment-pays" />
              </>
            )}
            <EffectRow label={t('balanceAfter')} value={money(after)} tone="good" rule={owesCents > 0} testId="down-payment-after" />
            <p data-testid="down-payment-says" className="text-xs text-muted-foreground">
              {cents > 0 && kept === 0 ? t('allPaysDebt') : t('notASale')}
            </p>
          </EffectPanel>
        }
      >
        <BigAmountField
          id="down-payment-amount"
          name="amount"
          label={tg('amountReceived')}
          required
          value={amount}
          currency="EGP"
          onChange={(raw) => {
            setAmount(raw);
            setRefusal(null);
          }}
        />
        <BalanceDay
          label={tg('receivedOn')}
          name="receivedOn"
          value={receivedOn}
          onChange={(day) => {
            setReceivedOn(day);
            setRefusal(null);
          }}
        />
        <BalanceMethod legend={t('howPaid')} value={method} onChange={setMethod} />
        <NoteField
          id="down-payment-note"
          label={t('whatFor')}
          value={note}
          onChange={setNote}
          placeholder={t('whatForPlaceholder')}
        />
        <DialogAlert message={refusal} testId="down-payment-refusal" />
      </FormWithEffect>
    </Dialog>
  );
}
