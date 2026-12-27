'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { ShopRefusedFee } from '@/shared-contract/shop';
import { Checkbox } from '@/components/ui/checkbox';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import {
  ENDING,
  HOLD_MINUTES,
  LATE_PROOF_DAYS,
  NEEDS_REASON,
  cancelAsksForMoney,
  cancelIsRefund,
  moneyEffect,
  type ShopAction,
} from '@/lib/shop-orders';
import { actionLabelKey } from './action-labels';
import { CameBackLines, useCameBack } from './came-back-lines';
import { OverOrderDialog, ReasonField, isolate, readReason, useShopAction, type ShopActionProps } from './shop-action-parts';

/** What happened to the delivery fee at the door: taken, not owed, or refused with the parcel. */
const FEE_ANSWERS: readonly ShopRefusedFee[] = ['PAID', 'NOT_OWED', 'NOT_PAID'];

/**
 * "Are you sure", saying what the money does before anything is pressed
 * (owner: "Records 2,225.00 EGP received by InstaPay and creates the sale").
 * Sends the version the screen showed; a reason where the buyer is told one;
 * cancelling, the partner's word that the money went back: of a paid order, or of
 * a transfer still being checked that turns out to have arrived; and, refused at
 * the door, whether the buyer paid the delivery (owner 2026-12-26) and what
 * condition the units came back in (2026-12-27).
 */
export function ShopActionDialog({ order, action, onClose, onDone, onStale }: ShopActionProps & { action: ShopAction }) {
  const t = useTranslations('onlineOrders');
  const { formatMoney } = useNumberFormat();
  const { pending, busy, problem, setProblem, send } = useShopAction(action, { order, onDone, onStale });
  const needsReason = NEEDS_REASON.has(action);
  const refund = action === 'cancel' && cancelIsRefund(order);
  const asksForMoney = action === 'cancel' && !refund && cancelAsksForMoney(order);
  const [arrived, setArrived] = useState<'' | 'no' | 'yes'>('');
  const fee = Number(order.deliveryFeeEgp);
  const [feeAnswer, setFeeAnswer] = useState<'' | ShopRefusedFee>('');
  const out = (action === 'returned' && order.returnable?.lines) || [];
  // Faulty, or our mistake: something was wrong with it, so nobody's silence says it is good.
  const back = useCameBack(out, { whole: true, good: feeAnswer !== 'NOT_OWED' });
  const asksForFee = action === 'returned' && fee > 0;
  // Delivery was free, so there is no fee to answer about; whose doing it was still is, for what this phone did before.
  const asksWhose = action === 'returned' && fee === 0;
  const label = t(`action.${actionLabelKey(action, order)}`);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy()) return;
    const data = new FormData(e.currentTarget);
    const reason = readReason(data);
    if (needsReason && !reason) return setProblem(t('reasonTooShort'));
    if (asksForFee && !back.allLost && !feeAnswer) return setProblem(t('refusedFee.required'));
    if (out.length > 0 && !back.complete) return setProblem(t('cameBack.required'));
    if (asksForMoney && !arrived) return setProblem(t('moneyArrived.required'));
    const sentBack = refund || arrived === 'yes';
    if (sentBack && data.get('refunded') !== 'on') return setProblem(t('refundRequired'));
    send({
      ...(needsReason && reason ? { reason } : {}),
      ...((asksForFee || asksWhose) && !back.allLost && feeAnswer ? { fee: feeAnswer } : {}),
      ...(out.length > 0 ? { lines: back.lines } : {}),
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
    <OverOrderDialog
      title={label}
      subtitle={order.number}
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      cardProps={{ 'data-testid': 'shop-action-dialog', className: 'border border-border' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={t('back')} />
          <DialogPrimary pending={pending} label={label} destructive={ENDING.has(action)} />
        </>
      }
    >
      <div className="space-y-4">
        <p data-testid="money-effect" className="rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-sm font-medium leading-relaxed text-foreground">
          {action === 'returned' && (feeAnswer || !asksForFee || back.allLost) && (
            <span className="block">
              {t(feeAnswer === 'PAID' && !back.allLost ? 'refusedFee.recorded' : 'refusedFee.nothing', { fee: feeText })}
            </span>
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
          // Lost by the courier: nobody at the door was asked for the fee, so the question goes quiet but keeps its place.
          <fieldset disabled={back.allLost} className={cn('min-w-0', back.allLost && 'opacity-50')}>
            <ChoiceCards
              name="refusedFee"
              legend={t('refusedFee.question', { fee: feeText })}
              options={FEE_ANSWERS.map((value) => ({ value, label: t(`refusedFee.${value}`) }))}
              value={back.allLost ? '' : feeAnswer}
              onChange={(v) => setFeeAnswer(v as ShopRefusedFee)}
              columns="grid-cols-1"
              compact
            />
            <p className="mt-2 text-xs text-muted-foreground">{t(back.allLost ? 'refusedFee.lost' : 'refusedFee.rule')}</p>
          </fieldset>
        )}
        {asksWhose && (
          <Checkbox
            data-testid="not-theirs"
            className="font-medium"
            disabled={back.allLost || pending}
            checked={feeAnswer === 'NOT_OWED' && !back.allLost}
            onChange={(e) => setFeeAnswer(e.target.checked ? 'NOT_OWED' : '')}
            label={t('refusedFee.notTheirs')}
          />
        )}
        {out.length > 0 && <CameBackLines value={back} disabled={pending} />}
        {needsReason && <ReasonField action={action} />}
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
    </OverOrderDialog>
  );
}
