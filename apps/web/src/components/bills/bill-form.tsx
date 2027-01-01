'use client';

import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useCurrencyRates } from '@/lib/currency-rates';
import { useDialogSend } from '@/lib/use-dialog-send';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldMark } from '@/components/ui/fields';
import { MoneyInput } from '@/components/ui/money-input';
import { popupInputClass } from '@/components/ui/popup-fields';
import { Select } from '@/components/ui/select';
import { CategoryTiles } from '@/components/ledger/category-tiles';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { BILL_CATEGORIES, BILL_REMIND_BEFORE, useRefreshBills, type Bill } from './bills';

/**
 * A bill that comes again: what it is, how much, how often and from which day
 * (§9, owner 2027-01-01). The server checks every one of these again; its
 * refusal is said here, with everything typed still in place.
 */
export function BillForm({ bill, onClose }: { bill?: Bill; onClose: () => void }) {
  const t = useTranslations('bills');
  const tl = useTranslations('ledger');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const tph = useTranslations('placeholders');
  const toast = useToast();
  const refresh = useRefreshBills();
  const rates = useCurrencyRates();
  const id = useId();
  const { pending, refusal, setRefusal, send } = useDialogSend(t('saveFailed'));

  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill?.amount ?? '');
  const [currency, setCurrency] = useState(bill?.currency ?? 'EGP');
  const [category, setCategory] = useState(bill?.category ?? '');
  const [every, setEvery] = useState<Bill['every']>(bill?.every ?? 'MONTH');
  const [nextDueOn, setNextDueOn] = useState(bill?.nextDueOn ?? '');
  const [remind, setRemind] = useState(String(bill?.remindDaysBefore ?? 3));
  const [stopping, setStopping] = useState(false);

  const currencies = useMemo(
    () => [...new Set(['EGP', 'USD', 'AED', currency, ...Object.keys(rates)])],
    [rates, currency],
  );

  /** What is missing, in the server's words where it has them. */
  const problem = () => {
    if (!name.trim()) return t('needsName');
    if (!(Number(amount) > 0)) return te('LEDGER_AMOUNT_NOT_POSITIVE');
    if (!category) return tl('chooseCategory');
    if (!nextDueOn) return t('needsDay');
    return null;
  };

  const save = () => {
    const wrong = problem();
    if (wrong) return setRefusal(wrong);
    return send(async () => {
      const body = {
        name: name.trim(),
        category,
        amount: Number(amount),
        currency,
        every,
        nextDueOn,
        remindDaysBefore: Number(remind),
      };
      await (bill ? api.put(`/recurring-bills/${bill.id}`, body) : api.post('/recurring-bills', body));
      await refresh();
      toast.success(t('saved'));
      onClose();
    });
  };

  const typed = <V,>(set: (value: V) => void) => (value: V) => {
    set(value);
    setRefusal(null);
  };

  return (
    <>
      <Dialog
        data-testid="bill-form"
        title={bill ? t('editTitle') : t('addTitle')}
        onClose={onClose}
        busy={pending}
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void save();
        }}
        bodyClassName="space-y-5"
        footerStart={
          bill && (
            <button
              type="button"
              data-testid="bill-stop"
              disabled={pending}
              onClick={() => setStopping(true)}
              className="min-h-11 cursor-pointer rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
            >
              {t('stop')}
            </button>
          )
        }
        footer={
          <>
            <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
            <DialogPrimary pending={pending} label={bill ? tc('save') : t('add')} testId="bill-save" />
          </>
        }
      >
        <div>
          <label htmlFor={`${id}-name`} className="mb-1 block text-sm font-medium text-foreground">
            {t('name')}
            <FieldMark required />
          </label>
          <input
            id={`${id}-name`}
            name="name"
            value={name}
            maxLength={80}
            dir={name ? 'auto' : undefined}
            placeholder={tph('billName')}
            onChange={(e) => typed(setName)(e.target.value)}
            className={popupInputClass}
          />
        </div>

        <div className="field-row grid grid-cols-[minmax(0,1fr)_8.5rem] gap-3">
          <div>
            <label htmlFor={`${id}-amount`} className="mb-1 block text-sm font-medium text-foreground">
              {t('amount')}
              <FieldMark required />
            </label>
            <MoneyInput
              id={`${id}-amount`}
              name="amount"
              required
              value={amount}
              onChange={typed(setAmount)}
              placeholder={tph('money')}
              className={cn(popupInputClass, 'min-h-0 sm:min-h-0')}
            />
          </div>
          <div>
            <label htmlFor={`${id}-currency`} className="mb-1 block text-sm font-medium text-foreground">
              {tl('currency')}
            </label>
            <Select
              kind="currency"
              id={`${id}-currency`}
              name="currency"
              value={currency}
              onChange={(v) => typed(setCurrency)(v || 'EGP')}
              placeholder={tph('chooseCurrency')}
              options={currencies.map((code) => ({ value: code, label: code }))}
            />
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-foreground">
            {tl('whatFor')}
            <FieldMark required />
          </p>
          <CategoryTiles label={tl('whatFor')} categories={BILL_CATEGORIES} value={category} onChange={typed(setCategory)} />
        </div>

        <div>
          <p id={`${id}-every`} className="mb-2 text-sm font-medium text-foreground">{t('howOften')}</p>
          <div role="radiogroup" aria-labelledby={`${id}-every`} className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
            {(['MONTH', 'YEAR'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={every === v}
                data-every={v}
                onClick={() => typed(setEvery)(v)}
                className={cn(
                  'min-h-11 cursor-pointer rounded-lg px-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  every === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(`every.${v}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="field-row grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div data-bill-day>
            <label className="mb-1 block text-sm font-medium text-foreground">
              {t('nextDay')}
              <FieldMark required />
            </label>
            <DatePicker name="nextDueOn" required value={nextDueOn} onChange={typed(setNextDueOn)} />
            <p className="mt-1 text-xs text-muted-foreground">{t('nextDayHint')}</p>
          </div>
          <div>
            <label htmlFor={`${id}-remind`} className="mb-1 block text-sm font-medium text-foreground">
              {t('remind')}
            </label>
            <Select
              kind="period"
              id={`${id}-remind`}
              name="remindDaysBefore"
              searchable={false}
              value={remind}
              onChange={(v) => typed(setRemind)(v || '3')}
              placeholder={t('remind')}
              options={BILL_REMIND_BEFORE.map((d) => ({ value: String(d), label: t('remindBefore', { count: d }) }))}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t('remindHint')}</p>
          </div>
        </div>
        <DialogAlert message={refusal} testId="bill-refusal" />
      </Dialog>

      {stopping && bill && (
        <ConfirmDialog
          data-testid="bill-stop-dialog"
          title={t('stopTitle', { name: bill.name })}
          outcomes={[
            { kind: 'stops', what: t('stopReminders') },
            { kind: 'stays', what: t('stopPaid') },
          ]}
          confirmLabel={t('stop')}
          failed={t('saveFailed')}
          onClose={() => setStopping(false)}
          onConfirm={async () => {
            await api.post(`/recurring-bills/${bill.id}/stop`);
            await refresh();
            toast.success(t('stopped'));
            onClose();
          }}
        />
      )}
    </>
  );
}
