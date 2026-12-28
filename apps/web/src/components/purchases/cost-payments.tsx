'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Undo2 } from '@/components/ui/icons';
import { RateField } from '@/components/shipment/Handovers';
import { QUIET_BUTTON } from '@/components/cycles/money-person-card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { BigAmountField } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCurrencyRates } from '@/lib/currency-rates';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';

/** One order or leg, as `GET /cycles/:id/cost-payments` returns it. */
export interface CostToPay {
  kind: 'ORDER' | 'LEG';
  id: string;
  name: string;
  currency: string;
  total: string;
  paid: string;
  friends: string;
  toPay: string;
  payments: { id: string; paidOn: string; amount: string; currency: string; rateToEgp: string; amountEgp: string; note: string | null }[];
}

function useRefreshCostPayments() {
  const qc = useQueryClient();
  return () => {
    for (const key of ['costPayments', 'ledger', 'analytics', 'financing', 'cycle']) void qc.invalidateQueries({ queryKey: [key] });
  };
}

/**
 * What the business paid of one order or one leg, by the day it paid
 * (BUSINESS_LOGIC §9, owner 2026-12-28: "count the money on the day you
 * actually paid"). The same lines and the same form on the purchase order and
 * on the leg's card. Every figure is the server's.
 */
export function CostPayments({ cycleId, id }: { cycleId: string; id: string }) {
  const t = useTranslations('costPayments');
  const { formatDate } = useDateFormat();
  const mayRead = useCan('costPayment.read');
  const mayRecord = useCan('costPayment.record');
  const [recording, setRecording] = useState(false);
  const [undoing, setUndoing] = useState<CostToPay['payments'][number] | null>(null);
  const refresh = useRefreshCostPayments();
  const toast = useToast();
  const { data, isError } = useQuery<{ costs: CostToPay[] }>({
    queryKey: ['costPayments', cycleId],
    queryFn: () => api.get(`/cycles/${cycleId}/cost-payments`).then((r) => r.data.data),
    enabled: mayRead,
  });

  if (!mayRead) return null;
  if (isError) return <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>;
  const cost = data?.costs?.find((c) => c.id === id);
  // Nothing to pay yet: an order or a leg with no cost written on it.
  if (!cost || (Number(cost.total) === 0 && cost.payments.length === 0)) return null;
  const owes = Number(cost.toPay) > 0;

  return (
    <section data-testid="cost-payments" className="space-y-2 rounded-xl border border-border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[13px] font-semibold text-muted-foreground">{t(cost.kind === 'ORDER' ? 'titleOrder' : 'titleLeg')}</h4>
          <p data-testid="cost-to-pay" className={owes ? 'font-bold text-warning' : 'font-bold text-success'}>
            {owes ? t.rich('toPay', { amount: () => <Money value={cost.toPay} currency={cost.currency} /> }) : t('paidAll')}
          </p>
        </div>
        {owes && mayRecord && (
          <button type="button" data-testid="record-cost-payment" onClick={() => setRecording(true)} className={QUIET_BUTTON}>
            <Banknote className="size-4" aria-hidden="true" /> {t('record')}
          </button>
        )}
      </div>
      {Number(cost.friends) > 0 && (
        <p data-testid="cost-friends" className="text-[13px] text-muted-foreground">
          {t.rich('friendPaid', { amount: () => <Money value={cost.friends} currency={cost.currency} /> })}
        </p>
      )}
      {cost.payments.length > 0 ? (
        <ul className="divide-y divide-border">
          {cost.payments.map((p) => (
            <li key={p.id} data-testid="cost-payment" className="flex items-center justify-between gap-3 py-1.5 text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">
                  <Money value={p.amount} currency={p.currency} />
                </p>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {formatDate(p.paidOn)}
                  {p.currency !== 'EGP' && (
                    <>
                      {' · '}
                      {t('atRate', { rate: p.rateToEgp })}
                      {' · '}
                      <Money value={p.amountEgp} />
                    </>
                  )}
                  {p.note && <> · {p.note}</>}
                </p>
              </div>
              {mayRecord && (
                <button
                  type="button"
                  data-testid="undo-cost-payment"
                  aria-label={t('undoLabel', { date: formatDate(p.paidOn) })}
                  onClick={() => setUndoing(p)}
                  className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-8"
                >
                  <Undo2 className="size-4" aria-hidden="true" /> {t('undo')}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        owes && Number(cost.friends) === 0 && <p className="text-[13px] text-muted-foreground">{t('none')}</p>
      )}

      {recording && <CostPaymentDialog cost={cost} onClose={() => setRecording(false)} />}
      {undoing && (
        <ConfirmDialog
          title={t('undoTitle')}
          outcomes={[
            { kind: 'stops', what: t('undoStops', { date: formatDate(undoing.paidOn) }) },
            { kind: 'stays', what: t('undoStays') },
          ]}
          confirmLabel={t('undo')}
          failed={t('undoFailed')}
          onClose={() => setUndoing(null)}
          onConfirm={async () => {
            await api.post(`/cost-payments/${undoing.id}/undo`);
            refresh();
            toast.success(t('undone'));
            setUndoing(null);
          }}
        />
      )}
    </section>
  );
}

/** The day, how much (all that is left unless changed), and the rate got that day. */
export function CostPaymentDialog({ cost, onClose }: { cost: CostToPay; onClose: () => void }) {
  const t = useTranslations('costPayments');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const apiError = useApiError();
  const toast = useToast();
  const refresh = useRefreshCostPayments();
  const rates = useCurrencyRates();
  const { formatNumber } = useNumberFormat();
  const { currency, toPay } = cost;

  const [day, setDay] = useState(() => businessToday());
  const [amount, setAmount] = useState(() => String(Number(toPay)));
  const [typedRate, setTypedRate] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const rate = currency === 'EGP' ? '1' : (typedRate ?? (rates[currency] != null ? String(rates[currency]) : ''));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    if (amount.trim() === '') {
      setRefusal(t('amountRequired'));
      return;
    }
    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(cost.kind === 'ORDER' ? `/purchases/${cost.id}/payments` : `/shipping/legs/${cost.id}/payments`, {
        paidOn: day,
        amount: Number(amount),
        ...(currency === 'EGP' || rate === '' ? {} : { rateToEgp: Number(rate) }),
      });
      refresh();
      toast.success(t('recorded'));
      onClose();
    } catch (err) {
      setRefusal(apiError(err, t('recordFailed')));
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog
      cardProps={{ 'data-testid': 'cost-payment-dialog' }}
      title={t(cost.kind === 'ORDER' ? 'recordOrder' : 'recordLeg')}
      description={t.rich('recordHint', {
        name: () => <LatinText>{cost.name}</LatinText>,
        amount: () => <Money value={toPay} currency={currency} />,
      })}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <BigAmountField
        id="cost-payment-amount"
        name="amount"
        label={t('amount')}
        required
        value={amount}
        onChange={(v) => {
          setAmount(v);
          setRefusal(null);
        }}
        currency={currency}
        placeholder={tph('money')}
        hint={t('lessLeavesRest', { amount: formatNumber(Number(toPay), { maximumFractionDigits: 2 }) })}
      />
      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {t('paidOn')}
          <FieldMark required />
        </label>
        <DatePicker name="paidOn" required disableFuture value={day} onChange={(v) => setDay(v || businessToday())} />
      </div>
      {currency !== 'EGP' && (
        <div>
          <span className="mb-1 block text-sm font-medium text-foreground">{t('rateLabel')}</span>
          <RateField
            id="cost-payment-rate"
            name="rateToEgp"
            label={t('rateFor', { currency })}
            amount={amount}
            currency={currency}
            rate={rate}
            onRate={setTypedRate}
            hintTestId="cost-payment-rate-hint"
          />
        </div>
      )}
      <DialogAlert message={refusal} />
    </Dialog>
  );
}
