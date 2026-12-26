'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { OfficeShopActionResult, OfficeShopOrder, ShopRefusedFee } from '@/shared-contract/shop';
import { Checkbox } from '@/components/ui/checkbox';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { apiErrorCode, useApiError } from '@/lib/api-error';
import { useNumberFormat } from '@/lib/numbers';
import {
  HOLD_MINUTES,
  LATE_PROOF_DAYS,
  NEEDS_REASON,
  cancelAsksForMoney,
  cancelIsRefund,
  moneyEffect,
  runShopAction,
  type ShopAction,
  type ShopActionBody,
} from '@/lib/shop-orders';
import { actionLabelKey } from './action-labels';

/**
 * Refusals that mean the order on screen is no longer the order on the server
 * — someone else moved it, its sale changed, or its hold ran out. The screen reads it again
 * rather than leaving a button that will only be refused once more.
 */
export const REFETCH_ON: ReadonlySet<string> = new Set([
  'STALE_VERSION',
  'SHOP_ORDER_WRONG_STATUS',
  'SHOP_ORDER_EXPIRED',
  // Its sale changed on the Sales page: another amount to take, or none.
  'SHOP_CASH_CHANGED',
  'SHOP_SALE_RETURNED',
  'SHOP_SALE_ALREADY_PAID',
]);

/** A Latin figure inside an Arabic sentence stays one left-to-right run. */
const isolate = (s: string) => `⁦${s}⁩`;

const REASON_MAX = 300;

/** What happened to the delivery fee at the door: taken, not owed, or refused with the parcel. */
const FEE_ANSWERS: readonly ShopRefusedFee[] = ['PAID', 'NOT_OWED', 'NOT_PAID'];

/**
 * "Are you sure", saying what the money does before anything is pressed
 * (owner: "Records 2,225.00 EGP received by InstaPay and creates the sale").
 * Sends the version the screen showed; a reason where the buyer is told one;
 * cancelling, the partner's word that the money went back: of a paid order, or of
 * a transfer still being checked that turns out to have arrived; and, refused at
 * the door, whether the buyer paid the delivery (owner 2026-12-26).
 */
export function ShopActionDialog({
  order,
  action,
  onClose,
  onDone,
  onStale,
}: {
  order: OfficeShopOrder;
  action: ShopAction;
  onClose: () => void;
  onDone: (result: OfficeShopActionResult) => void;
  /** The order changed under us: the caller reads it again and says why. */
  onStale: (message: string) => void;
}) {
  const t = useTranslations('onlineOrders');
  const apiError = useApiError();
  const { formatMoney } = useNumberFormat();
  const reasonId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const needsReason = NEEDS_REASON.has(action);
  const refund = action === 'cancel' && cancelIsRefund(order);
  const asksForMoney = action === 'cancel' && !refund && cancelAsksForMoney(order);
  const [arrived, setArrived] = useState<'' | 'no' | 'yes'>('');
  const fee = Number(order.deliveryFeeEgp);
  const asksForFee = action === 'returned' && fee > 0;
  const [feeAnswer, setFeeAnswer] = useState<'' | ShopRefusedFee>('');
  const label = t(`action.${actionLabelKey(action, order)}`);

  // Held from the press, not from the re-render: a second click in the same
  // frame sees `isPending` still false and would send the action twice.
  const sending = useRef(false);
  const run = useMutation({
    mutationFn: (body: Omit<ShopActionBody, 'version'>) =>
      runShopAction(order.id, action, { version: order.version, ...body }),
    onSuccess: onDone,
    onSettled: () => {
      sending.current = false;
    },
    onError: (err) => {
      const message = apiError(err, t('actionFailed'));
      const code = apiErrorCode(err);
      if (code && REFETCH_ON.has(code)) onStale(message);
      else setProblem(message);
    },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending.current) return;
    const data = new FormData(e.currentTarget);
    const reason = String(data.get('reason') ?? '').trim();
    if (needsReason && reason.length < 2) return setProblem(t('reasonTooShort'));
    if (asksForFee && !feeAnswer) return setProblem(t('refusedFee.required'));
    if (asksForMoney && !arrived) return setProblem(t('moneyArrived.required'));
    const sentBack = refund || arrived === 'yes';
    if (sentBack && data.get('refunded') !== 'on') return setProblem(t('refundRequired'));
    setProblem(null);
    sending.current = true;
    run.mutate({
      ...(needsReason ? { reason } : {}),
      ...(asksForFee && feeAnswer ? { fee: feeAnswer } : {}),
      ...(asksForMoney ? { moneyArrived: arrived === 'yes' } : {}),
      ...(sentBack ? { refunded: true } : {}),
      ...(action === 'deliver' && order.cashDueEgp ? { cashEgp: order.cashDueEgp } : {}),
    });
  };

  const feeText = isolate(formatMoney(order.deliveryFeeEgp));
  // Cash on delivery takes what its sale owes now, which part returned makes less than the order's total.
  const total = (action === 'deliver' || action === 'ship') && order.cashDueEgp ? order.cashDueEgp : order.totalEgp;
  const effect = t(`effect.${moneyEffect(action, order)}`, {
    total: isolate(formatMoney(total)),
    buyer: order.buyerName,
    minutes: HOLD_MINUTES,
    days: LATE_PROOF_DAYS,
  });
  const takesMoney = action === 'payment-received' || (action === 'deliver' && order.paymentMethod === 'COD');

  return (
    <Dialog
      title={label}
      subtitle={order.number}
      size="sm"
      onClose={onClose}
      onSubmit={submit}
      busy={run.isPending}
      // It opens over the order's drawer, which is as wide on a phone: inset
      // further, outlined and over a deeper shade, so the drawer underneath
      // reads as set back rather than as the same card going on (UI audit
      // 2026-12-17, 28).
      className="px-6 sm:px-4"
      // A shade added to the scrim's, black in either theme as the scrim is.
      style={{ backgroundColor: 'rgb(0 0 0 / 0.3)' }}
      cardProps={{ 'data-testid': 'shop-action-dialog', className: 'border border-border' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={run.isPending} label={t('back')} />
          <DialogPrimary
            pending={run.isPending}
            label={label}
            destructive={action === 'cancel' || action === 'returned' || action === 'payment-not-found'}
          />
        </>
      }
    >
      <div className="space-y-4">
        <p data-testid="money-effect" className="rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-sm font-medium leading-relaxed text-foreground">
          {action === 'returned' && (feeAnswer || !asksForFee) && (
            <span className="block">{t(feeAnswer === 'PAID' ? 'refusedFee.recorded' : 'refusedFee.nothing', { fee: feeText })}</span>
          )}
          {effect}
          {takesMoney && fee > 0 && (
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {t('effect.feeSplit', {
                subtotal: isolate(formatMoney(Number(total) - fee)),
                fee: feeText,
              })}
            </span>
          )}
          {total !== order.totalEgp && (
            <span data-testid="cash-less" className="mt-1 block text-xs font-normal text-muted-foreground">
              {t('effect.cashLess', { total: isolate(formatMoney(order.totalEgp)) })}
            </span>
          )}
        </p>
        {action === 'payment-received' && <p className="text-xs text-muted-foreground">{t('detail.checkTheBank')}</p>}
        {asksForFee && (
          <div>
            <ChoiceCards
              name="refusedFee"
              legend={t('refusedFee.question', { fee: feeText })}
              options={FEE_ANSWERS.map((value) => ({ value, label: t(`refusedFee.${value}`) }))}
              value={feeAnswer}
              onChange={(v) => setFeeAnswer(v as ShopRefusedFee)}
              columns="grid-cols-1"
              compact
            />
            <p className="mt-2 text-xs text-muted-foreground">{t('refusedFee.rule')}</p>
          </div>
        )}
        {needsReason && (
          <div>
            <label htmlFor={reasonId} className="mb-1 block text-sm font-medium text-foreground">
              {t('reasonLabel')}
              <span aria-hidden="true" className="ms-1 text-destructive">
                *
              </span>
            </label>
            <textarea
              id={reasonId}
              name="reason"
              required
              rows={3}
              maxLength={REASON_MAX}
              placeholder={t(`reasonPh.${action as 'cancel'}`)}
              dir="auto"
              className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-base leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
            />
          </div>
        )}
        {refund && (
          <Checkbox name="refunded" className="font-medium" label={t('refundConfirm', { total: isolate(formatMoney(order.totalEgp)) })} />
        )}
        {asksForMoney && (
          <div className="space-y-3">
            <ChoiceCards
              name="moneyArrived"
              legend={t('moneyArrived.question')}
              options={[
                { value: 'no', label: t('moneyArrived.no') },
                { value: 'yes', label: t('moneyArrived.yes') },
              ]}
              value={arrived}
              onChange={(v) => setArrived(v as 'no' | 'yes')}
              compact
            />
            {arrived === 'yes' && <Checkbox name="refunded" className="font-medium" label={t('moneyArrived.sentBack')} />}
          </div>
        )}
        <DialogAlert message={problem} testId="shop-action-error" />
      </div>
    </Dialog>
  );
}
