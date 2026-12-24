'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { EffectPanel, EffectRow } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { NoteField } from '@/components/ui/popup-parts';
import { useToast } from '@/components/ui/toast';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { ProductCounts } from './ProductCounts';
import { useRefreshShipment } from './ShipmentDialog';
import { useLandedUnitCosts } from './ReceiveDeliveryDialog';
import { losableByLine, num, parseQty, type ShipmentLeg } from './shipment-model';

type Step = 'edit' | 'confirm' | 'done';

/** How long the confirm button stays disabled after it replaces Continue. */
const CONFIRM_ARM_MS = 400;

/**
 * Mark goods lost on a leg (BUSINESS_LOGIC §1, §2, 2026-10-10).
 *
 * Three steps. The quantities and an optional reason, the estimated loss
 * following what is typed (owner 2026-12-24); then a confirm step that shows it
 * product by product; then, once booked, the amount the server actually booked.
 *
 * Which figure is which (rule 11). There is no preview endpoint, and the
 * client must not have its own definition of a loss's cost. So:
 * - the first two steps show each quantity times the costing endpoint's landed
 *   cost per ordered unit, and says plainly that it is an estimate — the line
 *   that accounts for an order line's last units takes the rounding residual on
 *   the server, so it can differ by a few piastres;
 * - the done step shows the `costEgp` of the losses the server returned, the
 *   amount on the books, which is the figure the panel shows from then on.
 */
export function MarkLostDialog({
  cycleId,
  leg,
  productNames,
  onClose,
}: {
  cycleId: string;
  leg: ShipmentLeg;
  productNames: Record<string, string>;
  onClose: () => void;
}) {
  const t = useTranslations('shipment');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const toast = useToast();
  const refresh = useRefreshShipment();
  const costs = useLandedUnitCosts(cycleId);

  const [step, setStep] = useState<Step>('edit');
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [booked, setBooked] = useState<number | null>(null);
  const submitting = useRef(false);
  // A double-click on the first Mark lost must not land its second click on the confirm
  // button that takes its place: the loss is only booked by a deliberate click.
  // So the confirm button arrives disabled and arms itself a moment later. It
  // used to stay enabled and silently drop a click that came too soon, which
  // looked like a button that did nothing.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (step !== 'confirm') return;
    const timer = setTimeout(() => setArmed(true), CONFIRM_ARM_MS);
    return () => clearTimeout(timer);
  }, [step]);

  const losable = losableByLine(leg);
  const rows = leg.lines.filter(
    (l) => losable[l.purchaseOrderItemId] > 0 || Object.prototype.hasOwnProperty.call(typed, l.purchaseOrderItemId),
  );

  /** The lines with a quantity, or a message saying what is wrong. */
  const chosen = (): { lines: { purchaseOrderItemId: string; qty: number }[] } | { problem: string } => {
    const lines: { purchaseOrderItemId: string; qty: number }[] = [];
    for (const row of rows) {
      const qty = parseQty(typed[row.purchaseOrderItemId] ?? '');
      if (qty === null) return { problem: t('qtyNotNumber', { product: productNames[row.purchaseOrderItemId] ?? '' }) };
      if (qty !== 0) lines.push({ purchaseOrderItemId: row.purchaseOrderItemId, qty });
    }
    return lines.length ? { lines } : { problem: t('nothingEntered') };
  };

  const picked = chosen();
  const estimateRows = 'lines' in picked
    ? picked.lines.map((l) => {
        const unit = costs.get(l.purchaseOrderItemId);
        return {
          ...l,
          estimate: unit === undefined ? null : Math.round(l.qty * unit * 100) / 100,
        };
      })
    : [];
  // Unknown while a count cannot be read or a cost has not come: a dash, never a figure short of it.
  const estimateKnown = estimateRows.length > 0 && estimateRows.every((r) => r.estimate !== null && r.qty > 0);
  const estimateTotal = estimateRows.reduce((s, r) => s + (r.estimate ?? 0), 0);

  const toConfirm = () => {
    if ('problem' in picked) {
      setRefusal(picked.problem);
      return;
    }
    setRefusal(null);
    setArmed(false);
    setStep('confirm');
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (step === 'edit') {
      toConfirm();
      return;
    }
    if (step !== 'confirm' || !armed || submitting.current || 'problem' in picked) return;

    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      const res = await api.post(`/shipping/legs/${leg.legId}/losses`, {
        lines: picked.lines,
        reason: reason.trim() || undefined,
      });
      const losses: { costEgp: number | string }[] = res.data?.data ?? [];
      setBooked(Math.round(losses.reduce((s, l) => s + num(l.costEgp), 0) * 100) / 100);
    } catch (err) {
      setRefusal(apiError(err, t('lossFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    submitting.current = false;
    setPending(false);
    refresh();
    toast.success(t('lossRecorded'));
    setStep('done');
  };

  const estimate = (note: string) => (
    <EffectPanel testId="loss-estimate">
      <EffectRow
        label={t('lossEstimate')}
        value={estimateKnown ? <Money value={estimateTotal} /> : '—'}
        tone={estimateKnown ? 'bad' : 'plain'}
      />
      <p className="text-xs text-muted-foreground">{note}</p>
    </EffectPanel>
  );

  const footer =
    step === 'edit' ? (
      <>
        <DialogCancel onClick={onClose} label={tc('cancel')} />
        <DialogPrimary destructive icon={null} label={t('markLost')} />
      </>
    ) : step === 'confirm' ? (
      <>
        {/* Not a DialogCancel: a phone hides that one, and Back is the only way to change a count. */}
        <button
          type="button"
          onClick={() => setStep('edit')}
          disabled={pending}
          className="min-h-11 cursor-pointer rounded-lg px-4 py-2 text-sm text-muted-foreground hover:bg-muted disabled:cursor-not-allowed sm:min-h-10"
        >
          {t('back')}
        </button>
        <DialogPrimary pending={pending} disabled={!armed} destructive icon={null} label={t('confirmLoss')} />
      </>
    ) : (
      <DialogPrimary type="button" onClick={onClose} label={t('done')} />
    );

  return (
    <Dialog
      data-shipment-dialog="mark-lost"
      title={t('markLost')}
      description={`${t('legHeading', { leg: leg.sequence })} · ${t('legStillToCome')}`}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={footer}
      bodyClassName="space-y-5"
    >
      {step === 'edit' && (
        <>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('nothingToLose')}</p>
          ) : (
            <ProductCounts
              prefix="lost-qty"
              rows={rows.map((row) => ({
                id: row.purchaseOrderItemId,
                name: productNames[row.purchaseOrderItemId] ?? '—',
                hint: t('upTo', { count: losable[row.purchaseOrderItemId] ?? 0 }),
                value: typed[row.purchaseOrderItemId] ?? '',
                max: losable[row.purchaseOrderItemId] ?? 0,
              }))}
              onType={(id, value) => {
                setTyped((prev) => ({ ...prev, [id]: value }));
                setRefusal(null);
              }}
            />
          )}
          <NoteField id="loss-reason" label={t('reason')} value={reason} onChange={setReason} placeholder={t('reasonPlaceholder')} />
          {estimate(t('lossEffect'))}
        </>
      )}

      {step === 'confirm' && (
        <>
          <p className="text-sm text-foreground">{t('confirmLossIntro')}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
            {estimateRows.map((r) => (
              <li key={r.purchaseOrderItemId} className="flex items-center justify-between gap-3 px-3.5 py-3">
                <span className="min-w-0 font-semibold text-foreground">
                  <LatinText>{productNames[r.purchaseOrderItemId] ?? '—'}</LatinText> <bdi className="whitespace-nowrap">× {r.qty}</bdi>
                </span>
                <span className="shrink-0">{r.estimate === null ? '—' : <Money value={r.estimate} />}</span>
              </li>
            ))}
          </ul>
          {estimate(t('lossEstimateHint'))}
        </>
      )}

      {step === 'done' && booked !== null && (
        <EffectPanel testId="loss-booked">
          <EffectRow label={t('lossBooked')} value={<Money value={booked} />} tone="bad" />
          <p className="text-xs text-muted-foreground">{t('lossBookedHint')}</p>
        </EffectPanel>
      )}

      <DialogAlert message={refusal} />
    </Dialog>
  );
}
