'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { EffectPanel, EffectRow } from '@/components/ui/form-parts';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { apiErrorCode, useApiError } from '@/lib/api-error';
import { useNumberFormat } from '@/lib/numbers';
import { SHOP_ORDERS_KEY, moneyEffect, quoteShopReturn } from '@/lib/shop-orders';
import { CameBackLines, useCameBack } from './came-back-lines';
import { OverOrderDialog, REFETCH_ON, ReasonField, isolate, readReason, useShopAction, type ShopActionProps } from './shop-action-parts';

/**
 * "Return" on a finished order (§24, owner 2026-12-27): what came back and in
 * what condition, whether the delivery fee goes back too, and the exact amount
 * to send, which the API works out. The partner sends it, says so, and only
 * then is anything recorded. If the amount is another by then, nothing is.
 */
export function ShopReturnDialog({ order, onClose, onDone, onStale }: ShopActionProps) {
  const t = useTranslations('onlineOrders');
  const tr = useTranslations('onlineOrders.returning');
  const apiError = useApiError();
  const { formatMoney } = useNumberFormat();
  const { pending, busy, problem, setProblem, send } = useShopAction('return', { order, onDone, onStale });

  const returnable = order.returnable;
  const out = returnable?.lines ?? [];
  const feeEgp = returnable?.feeEgp ?? null;
  const back = useCameBack(out, { whole: returnable?.whole ?? false, good: false });
  const [feeBack, setFeeBack] = useState<'' | 'yes' | 'no'>('');

  const linesReady = out.length === 0 || (back.complete && back.lines.length > 0);
  const feeReady = !feeEgp || feeBack !== '';
  const giveFeeBack = feeBack === 'yes';
  const quote = useQuery({
    queryKey: [SHOP_ORDERS_KEY, 'return-quote', order.id, order.version, back.lines, giveFeeBack],
    queryFn: () => quoteShopReturn(order.id, back.lines, giveFeeBack),
    enabled: linesReady && feeReady,
    // Money to send: asked again each time, never remembered.
    gcTime: 0,
    retry: false,
  });
  const total = linesReady && feeReady ? quote.data?.totalEgp : undefined;
  const owed = Number(total ?? 0) > 0;

  // The order changed under the pop-up: read again, as for a refused press.
  const refused = quote.error;
  useEffect(() => {
    const code = refused && apiErrorCode(refused);
    if (code && (REFETCH_ON.has(code) || code === 'SHOP_RETURN_NOTHING')) onStale(apiError(refused, t('actionFailed')));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per refusal, not per render of the page behind
  }, [refused]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy()) return;
    const data = new FormData(e.currentTarget);
    if (!linesReady) return setProblem(tr(back.valid && !back.whole ? 'nothingBack' : 'sayEach'));
    if (!feeReady) return setProblem(tr('feeRequired'));
    if (total === undefined) return setProblem(quote.isError ? apiError(quote.error, tr('noAmount')) : tr('waitAmount'));
    if (owed && data.get('sent') !== 'on') return setProblem(t('refundRequired'));
    const reason = readReason(data);
    if (!reason) return setProblem(t('reasonTooShort'));
    send({ reason, lines: back.lines, giveFeeBack, refundEgp: total, ...(owed ? { refunded: true } : {}) });
  };

  return (
    <OverOrderDialog
      title={t('action.return')}
      subtitle={order.number}
      size="md"
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      cardProps={{ 'data-testid': 'shop-return-dialog', className: 'border border-border' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={t('back')} />
          <DialogPrimary pending={pending} label={tr('record')} />
        </>
      }
    >
      <div className="space-y-5">
        <p data-testid="money-effect" className="text-sm leading-relaxed text-muted-foreground">
          {t(`effect.${moneyEffect('return', order)}`)}
          {returnable?.whole && out.length > 0 && ` ${tr('whole')}`}
        </p>
        {out.length > 0 && <CameBackLines value={back} disabled={pending} />}
        {feeEgp && (
          <fieldset disabled={pending} className="min-w-0">
            <ChoiceCards
              name="giveFeeBack"
              legend={tr('feeQuestion', { fee: isolate(formatMoney(feeEgp)) })}
              options={[
                { value: 'no', label: tr('feeKeep') },
                { value: 'yes', label: tr('feeGive') },
              ]}
              value={feeBack}
              onChange={(v) => setFeeBack(v as 'yes' | 'no')}
              compact
            />
            <p className="mt-2 text-xs text-muted-foreground">{tr('feeRule')}</p>
          </fieldset>
        )}
        <EffectPanel testId="return-amount" className="sm:min-h-0">
          {total !== undefined ? (
            <>
              {feeEgp && giveFeeBack && (
                <>
                  <EffectRow label={tr('goods')} value={<Money value={quote.data!.goodsEgp} />} />
                  <EffectRow label={t('detail.delivery')} value={<Money value={quote.data!.feeEgp} />} />
                </>
              )}
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="font-semibold text-foreground">{tr('send')}</span>
                <span data-testid="return-total">
                  <Money value={total} className="font-display text-2xl font-extrabold tabular-nums text-foreground" />
                </span>
              </div>
              {/* A new amount is a new promise: ticked for one, it is not ticked for the next. */}
              {owed && (
                <Checkbox
                  key={total}
                  name="sent"
                  disabled={pending}
                  className="min-h-11 border-t border-border pt-2.5 font-medium"
                  label={tr('sent', { total: isolate(formatMoney(total)) })}
                />
              )}
            </>
          ) : quote.isFetching ? (
            <div className="flex items-center justify-between gap-3" aria-busy="true">
              <span className="font-semibold text-foreground">{tr('send')}</span>
              <Skeleton className="h-8 w-32 rounded-lg" />
            </div>
          ) : quote.isError && linesReady && feeReady ? (
            <p role="alert" className="text-destructive">
              {apiError(quote.error, tr('noAmount'))}
            </p>
          ) : (
            <p className="text-muted-foreground">{tr('amountLater')}</p>
          )}
        </EffectPanel>
        <ReasonField action="return" />
        <DialogAlert message={problem} testId="shop-action-error" />
      </div>
    </OverOrderDialog>
  );
}
