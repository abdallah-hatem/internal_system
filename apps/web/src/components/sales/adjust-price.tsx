'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TrendingDown } from '@/components/ui/icons';

import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { businessToday } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useCan } from '@/lib/can';
import { localName } from '@/lib/localized-name';
import { useDialogSend } from '@/lib/use-dialog-send';
import { Dialog, DialogAlert, DialogCancel } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldLabel } from '@/components/ui/fields';
import { BigAmountField, EffectPanel, EffectRow, FormWithEffect } from '@/components/ui/form-parts';
import { Money } from '@/components/ui/money';
import { popupInputClass } from '@/components/ui/popup-fields';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { useOrderHistory, type HistoryProduct } from './order-history';

/**
 * Lowering a price after the order is confirmed (BUSINESS_LOGIC §4, owner
 * 2026-10-22): the "Adjust price" button on the sale order popup and the
 * popup behind it. The server decides everything — which units it covers,
 * what it takes off, what the shop owes after — and refuses with a code; this
 * shows its preview as the person types and sends exactly what they saw.
 */

/** A sale the shop still owes on: the only kind the server lowers. */
const ADJUSTABLE_STATUSES = ['CONFIRMED', 'PARTIALLY_PAID'];

export interface AdjustSale {
  id: string;
  orderNo: string;
  status: string;
  currency: string;
  orderedAt?: string;
  createdAt?: string;
  /** From `GET /sales/orders/:id`: the sale's live plan, or null. */
  contractPlan?: { reference: string; status: string } | null;
}

/** Whether the button is offered at all: a draft, a paid, returned or cancelled sale never is. */
export function canOfferPriceAdjustment(sale: Pick<AdjustSale, 'status'>): boolean {
  return ADJUSTABLE_STATUSES.includes(sale.status);
}

export function AdjustPriceButton({ sale, onOpen }: { sale: AdjustSale; onOpen: () => void }) {
  const t = useTranslations('sales.adjustPrice');
  const may = useCan('sale.adjustPrice');
  if (!may || !canOfferPriceAdjustment(sale)) return null;
  return (
    <button
      type="button"
      data-testid="order-adjust-price"
      onClick={onOpen}
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-muted"
    >
      <TrendingDown className="h-4 w-4" />
      {t('open')}
    </button>
  );
}

/** The text `ms` after it last changed — what the preview is asked about. */
function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** How long typing pauses before the preview is asked. */
export const PREVIEW_DELAY_MS = 350;

interface PreviewResult {
  saleItemId: string;
  product: string;
  adjustedOn: string;
  previousUnitPrice: string;
  newUnitPrice: string;
  qty: string;
  amountEgp: string;
  owedBefore: string;
  owedAfter: string;
}

/**
 * Everything a lower price changes, and nothing else: the order and its
 * history, the sales list, the shop's balance and statement, and every revenue
 * figure — dashboard, P&L, a cycle's profit and its settlement. Stock and
 * payments do not move.
 */
export const PRICE_ADJUSTMENT_INVALIDATES = (orderId: string) => [
  ['sale', orderId],
  ['sales'],
  ['customers'],
  ['customer'],
  ['analytics'],
  ['cycle'],
  ['settlements'],
];

export function AdjustPriceDialog({ sale, onClose }: { sale: AdjustSale; onClose: () => void }) {
  const t = useTranslations('sales.adjustPrice');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const tph = useTranslations('placeholders');
  const locale = useLocale();
  const apiError = useApiError();
  const { addToast } = useToast();
  const { formatMoney: money, formatNumber } = useNumberFormat();
  // An amount inside an Arabic sentence is its own left-to-right run, or
  // "1,200.00 EGP" is drawn as "EGP 1,200.00". English is left as it is.
  const formatMoney = (v: string | number, currency?: string) =>
    locale === 'ar' ? `\u2068${money(v, currency)}\u2069` : money(v, currency);
  const queryClient = useQueryClient();

  const history = useOrderHistory(sale.id);
  const lines: HistoryProduct[] = (history.data?.products ?? []).filter((p) => Number(p.holds) > 0);
  const underContract = sale.contractPlan?.status === 'ACTIVE';

  // Each field is the person's alone: nothing fetched is ever written into
  // them, so a refetch of the order or its history cannot replace a typed price.
  const [chosenLine, setChosenLine] = useState('');
  const [price, setPrice] = useState('');
  const today = businessToday();
  const [day, setDay] = useState(today);
  const [note, setNote] = useState('');

  // With one line to choose, it is chosen; never over a choice already made.
  const lineId = chosenLine || (lines.length === 1 ? lines[0].saleItemId : '');
  const line = lines.find((l) => l.saleItemId === lineId);
  // The server refuses a day before the sale (PRICE_ADJUSTMENT_BEFORE_SALE).
  const soldAt = sale.orderedAt ?? sale.createdAt;
  const soldOn = soldAt ? businessToday(new Date(soldAt)) : undefined;

  const asked = { lineId, price, day };
  const askedKey = JSON.stringify(asked);
  const settledKey = useSettled(askedKey, PREVIEW_DELAY_MS);
  const settled = JSON.parse(settledKey) as typeof asked;
  const ready = Boolean(settled.lineId && settled.price !== '' && settled.day) && !underContract;
  const body = (q: typeof asked) => ({
    saleItemId: q.lineId,
    newUnitPrice: Number(q.price),
    adjustedOn: q.day,
    ...(note.trim() ? { reason: note.trim() } : {}),
  });

  const preview = useQuery({
    // Outside the order's own key: refreshing the order after a save must not
    // ask this question again of an order whose price has already dropped.
    queryKey: ['price-adjustment-preview', sale.id, settled.lineId, settled.price, settled.day],
    queryFn: () =>
      api
        .post(`/sales/orders/${sale.id}/price-adjustments/preview`, body(settled))
        .then((r) => (r.data.data ?? r.data) as PreviewResult),
    enabled: ready,
    retry: false,
    gcTime: 0,
  });

  const current = settledKey === askedKey && ready;
  const shown = current && preview.isSuccess ? preview.data : null;
  const refusal = current && preview.isError ? apiError(preview.error, t('previewFailed')) : null;

  const { pending, refusal: saveRefusal, setRefusal, send } = useDialogSend(t('failed'));
  const canSave = Boolean(shown) && !preview.isFetching;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSave) return;
    void send(async () => {
      const res = await api.post(`/sales/orders/${sale.id}/price-adjustments`, body(asked));
      const done = (res.data.data ?? res.data) as PreviewResult;
      for (const queryKey of PRICE_ADJUSTMENT_INVALIDATES(sale.id)) {
        void queryClient.invalidateQueries({ queryKey });
      }
      addToast(t('saved', { order: sale.orderNo, owes: formatMoney(done.owedAfter, sale.currency) }), 'success');
      onClose();
    });
  };
  /** A change to what was refused: the refusal goes with it. */
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setRefusal(null);
    };

  const noLines = history.isSuccess && lines.length === 0;
  const amount = (value: string | number) => <Money value={value} currency={sale.currency} />;

  return (
    <Dialog
      title={t('title')}
      subtitle={sale.orderNo}
      onClose={onClose}
      // The panel beside the form only where there is a form.
      size={underContract || history.isError || noLines ? 'md' : 'wide'}
      busy={pending}
      onSubmit={submit}
      cardProps={{ 'data-testid': 'adjust-price-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          {!underContract && (
            <DialogSave testId="adjust-price-save" disabled={!canSave} pending={pending} label={t('save')} />
          )}
        </>
      }
    >
      {underContract ? (
        // Knowable from the order, so said before anything is typed (§4 GUESS:
        // not under an instalment contract).
        <DialogAlert
          testId="adjust-price-blocked"
          message={te('PRICE_ADJUSTMENT_UNDER_CONTRACT', {
            order: sale.orderNo,
            plan: sale.contractPlan?.reference ?? '',
          })}
        />
      ) : history.isPending ? (
        <div aria-hidden="true" data-testid="adjust-price-skeleton">
          <FormWithEffect
            effect={
              <EffectPanel>
                <Skeleton className="h-6 w-32" />
                <PreviewSkeleton />
              </EffectPanel>
            }
          >
            {['h-10', 'h-14', 'h-10', 'h-16'].map((height, i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className={`${height} w-full`} />
              </div>
            ))}
          </FormWithEffect>
        </div>
      ) : history.isError ? (
        <DialogAlert testId="adjust-price-refusal" message={apiError(history.error, tc('error'))} />
      ) : noLines ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground" data-testid="adjust-price-no-lines">
          {t('noLines')}
        </p>
      ) : (
        <div className="space-y-4">
          <FormWithEffect
            effect={
              <EffectPanel title={t('previewTitle')} testId="adjust-price-preview">
                <div aria-live="polite" className="space-y-2.5">
                  {refusal ? (
                    <p role="alert" data-testid="adjust-price-refusal" className="text-destructive">
                      {refusal}
                    </p>
                  ) : shown ? (
                    <WhatItDoes shown={shown} amount={amount} />
                  ) : ready || (lineId && price !== '') ? (
                    <div aria-hidden="true" data-testid="adjust-preview-pending">
                      <PreviewSkeleton />
                    </div>
                  ) : (
                    <p className="text-muted-foreground" data-testid="adjust-preview-empty">
                      {t('previewEmpty')}
                    </p>
                  )}
                </div>
              </EffectPanel>
            }
          >
            <FieldLabel label={t('line')} required>
              <Select
                id="adjust-line"
                value={lineId}
                onChange={edit(setChosenLine)}
                placeholder={t('linePlaceholder')}
                disabled={pending}
                options={lines.map((l) => ({
                  value: l.saleItemId,
                  label: t('lineHeld', {
                    product: localName({ name: l.product, nameAr: l.productAr }, locale),
                    held: formatNumber(l.holds),
                  }),
                  hint: t('currentPrice', { price: formatMoney(l.priceNow, sale.currency) }),
                  keywords: `${l.product} ${l.productAr ?? ''}`,
                }))}
              />
            </FieldLabel>
            <BigAmountField
              id="adjust-price"
              label={t('newPrice')}
              required
              value={price}
              onChange={edit(setPrice)}
              currency={sale.currency}
              placeholder={tph('money')}
              inputProps={{ 'data-testid': 'adjust-price-input' }}
              hint={
                line && (
                  <span data-testid="adjust-price-current">
                    {t('currentPrice', { price: formatMoney(line.priceNow, sale.currency) })}
                  </span>
                )
              }
            />
            <FieldLabel label={t('day')} required>
              <DatePicker
                id="adjust-day"
                value={day}
                min={soldOn}
                max={today}
                disableFuture
                clearable={false}
                disabled={pending}
                onChange={edit(setDay)}
                placeholder={t('day')}
              />
            </FieldLabel>
            <FieldLabel label={t('note')} optional>
              <textarea
                id="adjust-note"
                data-testid="adjust-price-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('notePlaceholder')}
                rows={2}
                maxLength={500}
                disabled={pending}
                className={`${popupInputClass} resize-y leading-relaxed`}
              />
            </FieldLabel>
          </FormWithEffect>
          <DialogAlert testId="adjust-price-save-refusal" message={saveRefusal} />
        </div>
      )}
    </Dialog>
  );
}

/**
 * The server's preview, line by line. What the line becomes is its units at
 * the new price; what it was is that plus what the server takes off, so the
 * three always add up — the old price is rounded for show, and units × it
 * could be a piastre out.
 */
function WhatItDoes({ shown, amount }: { shown: PreviewResult; amount: (value: string | number) => ReactNode }) {
  const t = useTranslations('sales.adjustPrice');
  const { formatNumber } = useNumberFormat();
  const cents = (v: string | number) => Math.round(Number(v) * 100);
  const becomes = cents(Number(shown.newUnitPrice) * Number(shown.qty));
  const value = (testId: string, children: ReactNode) => <span data-testid={testId}>{children}</span>;
  return (
    <>
      <EffectRow label={t('units')} value={value('adjust-preview-units', formatNumber(shown.qty))} />
      <EffectRow
        label={t('each')}
        value={value('adjust-preview-each', amount((cents(shown.previousUnitPrice) - cents(shown.newUnitPrice)) / 100))}
      />
      <EffectRow label={t('cut')} tone="bad" value={value('adjust-preview-cut', amount(-Number(shown.amountEgp)))} />
      <EffectRow
        rule
        label={t('lineWas')}
        value={value('adjust-preview-line-was', amount((becomes + cents(shown.amountEgp)) / 100))}
      />
      <EffectRow label={t('lineBecomes')} value={value('adjust-preview-line-becomes', amount(becomes / 100))} />
      <div data-testid="adjust-preview-owes" className="space-y-2.5">
        <EffectRow rule label={t('owesNow')} value={amount(shown.owedBefore)} />
        <EffectRow label={t('owesAfter')} value={amount(shown.owedAfter)} />
      </div>
    </>
  );
}

function PreviewSkeleton() {
  return (
    <div className="space-y-3">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex justify-between gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
