'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { RateField } from '@/components/shipment/Handovers';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { LatinText } from '@/components/ui/latin-text';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';

/** Everything that is worked out from an order's rate. */
const RATE_KEYS = ['purchases', 'purchase', 'costPayments', 'landedCost', 'cycles', 'cycle', 'financing', 'analytics', 'account-funding', 'partner-money', 'take-money'];

/**
 * The rate of an order still in draft (§15, owner 2027-01-02): entered at an
 * estimate, put right once the money is paid. What the order comes to in
 * pounds is said as the rate is typed; the server decides whether it may change.
 */
export function OrderRateDialog({
  order,
  total,
  onClose,
}: {
  order: { id: string; reference: string; currency: string; fxRateToEgp: number | string };
  /** The order's total in its own currency; null until it is known. */
  total: number | null;
  onClose: () => void;
}) {
  const t = useTranslations('purchases');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const toast = useToast();
  const queryClient = useQueryClient();
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [rate, setRate] = useState(() => String(Number(order.fxRateToEgp)));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.put(`/purchases/${order.id}/rate`, { fxRateToEgp: Number(rate) });
      for (const key of RATE_KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
      toast.success(t('rateChanged'));
      onClose();
    } catch (err) {
      setRefusal(apiError(err, t('changeRateFailed')));
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog
      cardProps={{ 'data-testid': 'order-rate-dialog' }}
      title={t('changeRate')}
      description={t.rich('changeRateHint', {
        name: () => <LatinText>{order.reference}</LatinText>,
        rate: String(Number(order.fxRateToEgp)),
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
    >
      <RateField
        id="order-rate"
        name="fxRateToEgp"
        label={t('rateFor', { currency: order.currency })}
        amount={total === null ? '' : String(total)}
        currency={order.currency}
        rate={rate}
        onRate={(v) => {
          setRate(v);
          setRefusal(null);
        }}
        hintTestId="order-rate-hint"
      />
      <DialogAlert message={refusal} />
    </Dialog>
  );
}
