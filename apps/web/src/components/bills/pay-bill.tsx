'use client';

import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useCurrencyRates } from '@/lib/currency-rates';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { useDialogSend } from '@/lib/use-dialog-send';
import { CurrencyRateFields } from '@/components/ui/currency-rate-fields';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { MoneyInput } from '@/components/ui/money-input';
import { PAID_BY_BUSINESS, PaidByField, usePaidBy } from '@/components/ledger/paid-by';
import { useToast } from '@/components/ui/toast';
import { useRefreshBills, type Bill } from './bills';

/**
 * It was paid: the expense a partner would have entered by hand, and the bill
 * moves to its next day with it (§9). Opened on the usual amount, which may be
 * changed. The day it is for is the one shown when it was opened: if another
 * partner has paid it since, the server refuses rather than paying the next.
 */
export function PayBill({ bill: opened, onClose }: { bill: Bill; onClose: () => void }) {
  // As it was opened: a refresh behind the window must not change what is being paid.
  const [bill] = useState(opened);
  const t = useTranslations('bills');
  const tl = useTranslations('ledger');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const tph = useTranslations('placeholders');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const toast = useToast();
  const refresh = useRefreshBills();
  const rates = useCurrencyRates();
  const id = useId();
  const { pending, refusal, setRefusal, send } = useDialogSend(t('payFailed'));

  const [amount, setAmount] = useState(bill.amount);
  const [currency, setCurrency] = useState(bill.currency);
  const [rate, setRate] = useState('');
  const [paidOn, setPaidOn] = useState(() => businessToday());
  const [paidBy, setPaidBy] = useState(PAID_BY_BUSINESS);
  const payer = usePaidBy(paidBy);

  const currencies = useMemo(
    () => [...new Set(['EGP', 'USD', 'AED', bill.currency, ...Object.keys(rates)])],
    [rates, bill.currency],
  );

  const pay = () => {
    if (!(Number(amount) > 0)) return setRefusal(te('LEDGER_AMOUNT_NOT_POSITIVE'));
    if (currency !== 'EGP' && !(Number(rate) > 0)) return setRefusal(te('LEDGER_RATE_NOT_POSITIVE', { currency }));
    return send(async () => {
      try {
        await api.post(`/recurring-bills/${bill.id}/pay`, {
          dueOn: bill.nextDueOn,
          amount: Number(amount),
          currency,
          ...(currency === 'EGP' ? {} : { fxRateToEgp: Number(rate) }),
          paidOn,
          ...(paidBy === PAID_BY_BUSINESS ? {} : { paidByUserId: paidBy }),
        });
      } catch (err) {
        // Somebody else may have paid it: the card behind shows where it stands now.
        void refresh(true);
        throw err;
      }
      await refresh(true);
      toast.success(t('paid', { name: bill.name }));
      onClose();
    });
  };

  return (
    <Dialog
      data-testid="bill-pay"
      title={t('payTitle', { name: bill.name })}
      description={t(bill.late ? 'wasDue' : 'dueOn', { date: formatDate(bill.nextDueOn) })}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void pay();
      }}
      bodyClassName="space-y-5"
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary
            pending={pending}
            label={t('pay')}
            testId="bill-pay-save"
          />
        </>
      }
    >
      {/* An old alert opens this too, once the month it was about is paid. */}
      {!bill.due && (
        <p data-testid="bill-not-due" className="rounded-lg bg-info/10 px-3 py-2 text-sm text-foreground">
          {t('notDueYet', { date: formatDate(bill.nextDueOn) })}
        </p>
      )}

      <CurrencyRateFields
        rateName="fxRateToEgp"
        currencies={currencies}
        defaultCurrency={bill.currency}
        currencyLabel={tl('currency')}
        rateLabel={tl('fxRate')}
        required
        big
        onCurrencyChange={setCurrency}
        onRateChange={setRate}
        lead={
          <div className="min-w-0">
            <label htmlFor={`${id}-amount`} className="mb-1 block text-sm font-medium text-foreground">
              {t('amountPaid')}
              <FieldMark required />
            </label>
            <MoneyInput
              id={`${id}-amount`}
              name="amount"
              required
              value={amount}
              onChange={(raw) => {
                setAmount(raw);
                setRefusal(null);
              }}
              placeholder={tph('money')}
              className="h-14 w-full rounded-lg border border-border bg-background px-3 text-start font-display text-3xl font-bold tabular-nums focus:ring-2 focus:ring-ring focus:outline-none"
            />
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div data-bill-paid-on>
          <label className="mb-1 block text-sm font-medium text-foreground">
            {t('paidOn')}
            <FieldMark required />
          </label>
          <DatePicker
            name="paidOn"
            required
            disableFuture
            value={paidOn}
            onChange={(v) => setPaidOn(v || businessToday())}
          />
        </div>
        <PaidByField
          id={`${id}-paid-by`}
          value={paidBy}
          onChange={(v) => {
            setPaidBy(v);
            setRefusal(null);
          }}
          paidBy={payer}
        />
      </div>

      <p data-testid="bill-what-happens" className="text-sm text-muted-foreground">
        {t('whatHappens', { category: codeLabel('ledgerCategory', bill.category), date: formatDate(bill.thenOn) })}
      </p>
      <DialogAlert message={refusal} testId="bill-refusal" />
    </Dialog>
  );
}
