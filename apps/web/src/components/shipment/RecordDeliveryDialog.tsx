'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { businessToday } from '@/lib/dates';
import { DatePicker } from '@/components/ui/date-picker';
import { useAnnounceStatusMove } from './status-move';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { NoteField } from '@/components/ui/popup-parts';
import { CountsHeading, CountsTotal, ProductCounts, type CountRow } from './ProductCounts';
import { useRefreshShipment } from './ShipmentDialog';
import { fieldValue, onTheWayByLine, parseQty, type ShipmentLeg } from './shipment-model';

/**
 * Record a delivery: goods that reached the end of a leg on one day
 * (BUSINESS_LOGIC §1, 2026-10-10).
 *
 * Each product starts at what the leg still has on the way, because the usual
 * delivery is "the rest of it". A quantity the reader typed is kept as typed,
 * whatever the panel refetches underneath. The date is Cairo's today and later
 * days cannot be picked, as the server refuses them.
 *
 * Nothing is capped here: more than is on the way is the server's refusal
 * (`DELIVERY_EXCEEDS_IN_TRANSIT`), shown translated, with the dialog left open
 * and every value as typed.
 */
export function RecordDeliveryDialog({
  leg,
  productNames,
  onClose,
  onSaved,
}: {
  leg: ShipmentLeg;
  productNames: Record<string, string>;
  onClose: () => void;
  /** Runs once the server accepted the delivery, before the dialog closes — a save, not a cancel. */
  onSaved?: (res: unknown) => void;
}) {
  const t = useTranslations('shipment');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const announce = useAnnounceStatusMove();
  const refresh = useRefreshShipment();

  const [arrivedOn, setArrivedOn] = useState(() => businessToday());
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Set before the request: `pending` only disables the button after a render.
  const submitting = useRef(false);

  const prefill = onTheWayByLine(leg);
  const rows = leg.lines.filter((l) => l.onTheWay > 0 || Object.prototype.hasOwnProperty.call(typed, l.purchaseOrderItemId));

  const counts: CountRow[] = rows.map((row) => ({
    id: row.purchaseOrderItemId,
    name: productNames[row.purchaseOrderItemId] ?? '—',
    hint: t('onTheWayCount', { count: row.onTheWay }),
    value: fieldValue(typed, prefill, row.purchaseOrderItemId),
    max: row.onTheWay,
  }));
  const onType = (id: string, value: string) => {
    setTyped((prev) => ({ ...prev, [id]: value }));
    setRefusal(null);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;

    const lines: { purchaseOrderItemId: string; qty: number }[] = [];
    for (const row of rows) {
      const qty = parseQty(fieldValue(typed, prefill, row.purchaseOrderItemId));
      if (qty === null) {
        setRefusal(t('qtyNotNumber', { product: productNames[row.purchaseOrderItemId] ?? '' }));
        return;
      }
      if (qty !== 0) lines.push({ purchaseOrderItemId: row.purchaseOrderItemId, qty });
    }
    if (lines.length === 0) {
      setRefusal(t('nothingEntered'));
      return;
    }

    submitting.current = true;
    setPending(true);
    setRefusal(null);
    let res: unknown;
    try {
      res = await api.post(`/shipping/legs/${leg.legId}/deliveries`, {
        arrivedOn,
        lines,
        note: note.trim() || undefined,
      });
    } catch (err) {
      setRefusal(apiError(err, t('deliveryFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    refresh();
    // The delivery may have moved the cycle on (L3): say where it now stands.
    announce(t('deliveryRecorded'), res);
    onSaved?.(res);
    onClose();
  };

  return (
    <Dialog
      data-shipment-dialog="record-delivery"
      title={t('recordDelivery')}
      description={
        <>
          {t('legHeading', { leg: leg.sequence })}
          {leg.destination && (
            <>
              {' · '}
              {t.rich('legArrivedIn', { place: leg.destination, name: (chunks) => <bdi>{chunks}</bdi> })}
            </>
          )}
        </>
      }
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footerStart={<CountsTotal rows={counts} hint={(rest) => t(rest ? 'someArrive' : 'allArrive')} />}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={t('recordDelivery')} />
        </>
      }
      bodyClassName="space-y-5"
    >
      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {t('deliveredOn')}
          <FieldMark required />
        </label>
        <DatePicker
          name="arrivedOn"
          required
          disableFuture
          value={arrivedOn}
          onChange={(v) => setArrivedOn(v || businessToday())}
        />
      </div>

      {counts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('nothingOnTheWay')}</p>
      ) : (
        <div>
          <CountsHeading label={t('qtyPerProduct')} rows={counts} onType={onType} />
          <ProductCounts rows={counts} prefix="delivery-qty" onType={onType} />
        </div>
      )}

      <NoteField id="delivery-note" label={t('note')} value={note} onChange={setNote} placeholder={t('notePlaceholder')} />

      <DialogAlert message={refusal} />
    </Dialog>
  );
}
