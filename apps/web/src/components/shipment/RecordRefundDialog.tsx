'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { businessToday } from '@/lib/dates';
import { formatAmount } from '@/lib/numbers';
import { DatePicker } from '@/components/ui/date-picker';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { FieldMark } from '@/components/ui/fields';
import { BigAmountField, EffectBar, EffectPanel, EffectRow, FormWithEffect } from '@/components/ui/form-parts';
import { Package, Truck } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { NoteField } from '@/components/ui/popup-parts';
import { CurrencyRateFields } from '@/components/ui/currency-rate-fields';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { useRefreshShipment } from './ShipmentDialog';
import { lossRecovery, refundInEgp, type ShipmentLoss } from './shipment-model';

export interface RefundPayer {
  type: 'SHIPPING_PROVIDER' | 'SUPPLIER';
  id: string;
  name: string;
}

const CURRENCIES = ['EGP', 'USD', 'AED', 'CNY'];

/**
 * Record money given back for a loss (BUSINESS_LOGIC §6, amendment 13).
 *
 * Beside the form, the loss: what it cost, what was refunded so far and what is
 * not recovered, as the server reports them, with this refund taken off as it
 * is typed (owner 2026-12-24). Whoever pays is one of two:
 * the leg's shipping provider or the order's supplier — the server refuses
 * anyone else. The currency's rate is filled from the app's FX rates, as every
 * other money form does, and stays editable.
 *
 * More than the loss (`REFUND_EXCEEDS_LOSS`) is the server's refusal, in the
 * reader's language, with every value kept as typed.
 */
export function RecordRefundDialog({
  loss,
  leg,
  productName,
  payers,
  onClose,
}: {
  loss: ShipmentLoss;
  /** The number of the leg it was lost on. */
  leg: number;
  productName: string;
  payers: RefundPayer[];
  onClose: () => void;
}) {
  const t = useTranslations('shipment');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const toast = useToast();
  const refresh = useRefreshShipment();
  const { cost, refunded, unrecovered } = lossRecovery(loss);

  const [payer, setPayer] = useState(() => (payers.length === 1 ? key(payers[0]) : ''));
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EGP');
  const [rate, setRate] = useState('1');
  const [recordedOn, setRecordedOn] = useState(() => businessToday());
  const [reason, setReason] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  const thisRefund = refundInEgp(amount, rate);
  // In piastres: 550.00 − 200.00 − 350.00 must be nothing, not a sliver of it.
  const leftCents = Math.round(unrecovered * 100) - Math.round((thisRefund ?? 0) * 100);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    const fd = new FormData(e.currentTarget);
    const chosen = payers.find((p) => key(p) === payer);
    if (!chosen) {
      setRefusal(t('payerRequired'));
      return;
    }
    const value = Number(amount);
    if (!(value > 0)) {
      setRefusal(t('amountNotPositive'));
      return;
    }
    const paidIn = String(fd.get('currency') || 'EGP');
    const fxRateToEgp = paidIn === 'EGP' ? 1 : Number(fd.get('fxRateToEgp'));
    if (!(fxRateToEgp > 0)) {
      setRefusal(t('rateRequired'));
      return;
    }

    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/shipping/losses/${loss.id}/refunds`, {
        amount: value,
        currency: paidIn,
        fxRateToEgp,
        recordedOn,
        payer: { type: chosen.type, id: chosen.id },
        reason: reason.trim() || undefined,
      });
    } catch (err) {
      setRefusal(apiError(err, t('refundFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    refresh();
    toast.success(t('refundRecorded'));
    onClose();
  };

  return (
    <Dialog
      data-shipment-dialog="record-refund"
      size="wide"
      title={t('recordRefund')}
      description={t.rich('refundFor', {
        product: productName,
        qty: Number(loss.qty),
        leg,
        name: (chunks) => <LatinText>{chunks}</LatinText>,
      })}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={t('recordRefund')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <FormWithEffect
        effect={
          <EffectPanel title={t('theLoss')} testId="refund-summary">
            <EffectBar
              total={cost}
              parts={[
                { value: refunded, tone: 'info' },
                { value: thisRefund ?? 0, tone: 'good' },
              ]}
            />
            <EffectRow label={t('lossCost')} value={<Money value={cost} />} />
            {refunded > 0 && <EffectRow label={t('refundedSoFar')} value={<Money value={refunded} />} tone="info" />}
            <EffectRow
              label={t('thisRefund')}
              value={thisRefund === null ? '—' : <Money value={thisRefund} />}
              tone={thisRefund === null ? 'plain' : 'good'}
            />
            <EffectRow
              rule
              label={t('unrecovered')}
              value={<Money value={Math.max(0, leftCents) / 100} />}
              tone={leftCents > 0 ? 'bad' : 'good'}
            />
          </EffectPanel>
        }
      >
        <BigAmountField
          id="refund-amount"
          label={t('refundAmount')}
          required
          value={amount}
          onChange={(raw) => {
            setAmount(raw);
            setRefusal(null);
          }}
          currency={currency}
          placeholder={currency === 'EGP' && unrecovered > 0 ? formatAmount(unrecovered) : tph('money')}
          // Said as it is typed; the server is still the one that refuses it.
          error={leftCents < 0 ? t('moreThanLoss') : undefined}
        />

        <ChoiceCards
          name="payer"
          compact
          columns="grid-cols-2"
          legend={
            <>
              {t('payer')}
              <FieldMark required />
            </>
          }
          options={payers.map((p) => ({
            value: key(p),
            label: p.type === 'SHIPPING_PROVIDER' ? t('payerProvider') : t('payerSupplier'),
            description: <LatinText>{p.name}</LatinText>,
            icon: p.type === 'SHIPPING_PROVIDER' ? Truck : Package,
          }))}
          value={payer}
          onChange={(v) => {
            setPayer(v);
            setRefusal(null);
          }}
          required
        />

        <CurrencyRateFields
          rateName="fxRateToEgp"
          currencies={CURRENCIES}
          defaultCurrency="EGP"
          currencyLabel={t('currency')}
          rateLabel={t('fxRate')}
          required
          onCurrencyChange={setCurrency}
          onRateChange={setRate}
          trail={
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('refundedOn')}
                <FieldMark required />
              </label>
              <DatePicker
                name="recordedOn"
                required
                disableFuture
                value={recordedOn}
                onChange={(v) => setRecordedOn(v || businessToday())}
              />
            </div>
          }
        />

        <NoteField
          id="refund-reason"
          label={t('note')}
          value={reason}
          onChange={setReason}
          placeholder={t('refundReasonPlaceholder')}
        />

        <DialogAlert message={refusal} />
      </FormWithEffect>
    </Dialog>
  );
}

const key = (p: RefundPayer) => `${p.type}:${p.id}`;
