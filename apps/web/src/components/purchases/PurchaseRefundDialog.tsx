'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { savedOrderTotal } from '@/lib/purchase-totals';
import { refundInEgp } from '@/components/shipment/shipment-model';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { BigAmountField, EffectBar, EffectPanel, EffectRow, FormWithEffect } from '@/components/ui/form-parts';
import { Money } from '@/components/ui/money';
import { NoteField } from '@/components/ui/popup-parts';
import { useToast } from '@/components/ui/toast';
import { ValidatedForm } from '@/components/ui/validated-form';

const FORM_ID = 'purchases-3-form';

export interface OrderRefund {
  id: string;
  amount: number | string;
  currency: string;
  fxRateToEgp: number | string;
  reason?: string | null;
  recordedOn: string;
  /** Set when the money was handed back: it stays on record and counts for nothing (§6). */
  reversedAt?: string | null;
}

/** A pound figure in piastres, so a sum of them is a sum of whole numbers. */
const cents = (egp: number) => Math.round(egp * 100);

/** What refunds that still count come to, in pounds: each to the cent, as the server books them. */
export function refundedInEgp(refunds: OrderRefund[]): number {
  return (
    refunds
      .filter((r) => !r.reversedAt)
      .reduce((sum, r) => sum + cents(refundInEgp(String(r.amount), String(r.fxRateToEgp)) ?? 0), 0) / 100
  );
}

/**
 * Money the supplier gives back on an order (§6), in the order's own currency
 * and at its rate. Beside it, what the order cost in pounds, what came back
 * already and what is left with this refund off it. More than the order is the
 * server's refusal (`REFUND_EXCEEDS_ORDER`); the form only says it first.
 */
export function PurchaseRefundDialog({
  order,
  items,
  refunds,
  onClose,
}: {
  order: { id: string; reference: string; currency: string; fxRateToEgp: number | string };
  /** The order's lines and refunds; undefined until they are loaded. */
  items: { lineTotal: number | string }[] | undefined;
  refunds: OrderRefund[] | undefined;
  onClose: () => void;
}) {
  const t = useTranslations('purchases');
  const ts = useTranslations('shipment');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const submitting = useRef(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');

  const rate = String(order.fxRateToEgp);
  const total = savedOrderTotal(items);
  const cost = total === null ? null : (refundInEgp(String(total), rate) ?? 0);
  const refunded = refunds ? refundedInEgp(refunds) : null;
  const thisRefund = refundInEgp(amount, rate);
  const left = cost === null || refunded === null ? null : (cents(cost) - cents(refunded) - cents(thisRefund ?? 0)) / 100;

  const record = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/purchases/${order.id}/refunds`, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['purchase'] });
      toast(t('refundRecorded'), 'success');
      onClose();
    },
    onError: (error) => toast(apiError(error, t('refundFailed')), 'error'),
    onSettled: () => {
      submitting.current = false;
    },
  });

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    record.mutate({
      amount: Number(amount),
      currency: order.currency,
      fxRateToEgp: order.fxRateToEgp,
      reason,
      recordedOn: new FormData(e.currentTarget).get('recordedOn'),
    });
  };

  return (
    <Dialog
      title={t('recordRefund')}
      subtitle={order.reference}
      size="wide"
      onClose={onClose}
      busy={record.isPending}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={record.isPending} label={tc('cancel')} />
          <DialogPrimary form={FORM_ID} pending={record.isPending} label={t('recordRefund')} />
        </>
      }
    >
      <ValidatedForm id={FORM_ID} onSubmit={submit} className="space-y-4">
        <FormWithEffect
          effect={
            <EffectPanel title={t('theOrder')} testId="order-refund-summary">
              {cost !== null && refunded !== null && (
                <EffectBar
                  total={cost}
                  parts={[
                    { value: refunded, tone: 'info' },
                    { value: thisRefund ?? 0, tone: 'good' },
                  ]}
                />
              )}
              <EffectRow label={t('orderCost')} value={cost === null ? '—' : <Money value={cost} />} />
              {refunded !== null && refunded > 0 && <EffectRow label={t('refundedSoFar')} value={<Money value={refunded} />} tone="info" />}
              <EffectRow
                label={t('thisRefund')}
                value={thisRefund === null ? '—' : <Money value={thisRefund} />}
                tone={thisRefund === null ? 'plain' : 'good'}
              />
              <EffectRow
                rule
                testId="order-cost-left"
                label={t('costAfterRefunds')}
                value={left === null ? '—' : <Money value={Math.max(0, left)} />}
              />
            </EffectPanel>
          }
        >
          <BigAmountField
            id="purchase-refund-amount"
            name="amount"
            label={t('amount')}
            required
            value={amount}
            onChange={setAmount}
            currency={order.currency}
            placeholder={tph('money')}
            // Said as it is typed; the server is still the one that refuses it.
            error={left !== null && left < 0 ? t('moreThanOrder') : undefined}
          />
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground">
              {ts('refundedOn')}
              <FieldMark required />
            </label>
            <DatePicker name="recordedOn" required disableFuture />
          </div>
          <NoteField
            id="purchase-refund-reason"
            label={t('reason')}
            value={reason}
            onChange={setReason}
            placeholder={tph('purchaseRefundReason')}
            maxLength={5000}
          />
        </FormWithEffect>
      </ValidatedForm>
    </Dialog>
  );
}
