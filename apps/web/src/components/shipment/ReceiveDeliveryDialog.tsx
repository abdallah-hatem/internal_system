'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { businessToday, useDateFormat } from '@/lib/dates';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldLabel } from '@/components/ui/fields';
import { FooterTotal, QtyList } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { QtyField } from '@/components/ui/popup-parts';
import { useNumberFormat } from '@/lib/numbers';
import { useAnnounceStatusMove } from './status-move';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { useRefreshShipment } from './ShipmentDialog';
import {
  countOver,
  countShort,
  fieldValue,
  parseQty,
  receivableByLine,
  sumCounts,
  type ShipmentDelivery,
  type ShipmentLeg,
} from './shipment-model';

interface LandedCostItem {
  purchaseOrderItemId: string;
  landedUnitCostEgp: string;
}

/** The cycle's landed cost per ordered unit, read from the costing endpoint. One cache entry per cycle. */
export function useLandedUnitCosts(cycleId: string) {
  const { data } = useQuery<{ items?: LandedCostItem[] }>({
    queryKey: ['landedCost', cycleId],
    queryFn: () => api.get(`/costing/cycles/${cycleId}/landed-cost`).then((r) => r.data),
    retry: false,
  });
  return new Map((data?.items ?? []).map((i) => [i.purchaseOrderItemId, Number(i.landedUnitCostEgp)]));
}

/**
 * Receive one last-leg delivery into stock (BUSINESS_LOGIC §3, 2026-10-10).
 *
 * One component, opened from the cycle's Shipment panel and from the inventory
 * page's "Receive stock" list. Each line starts at what is still to be received
 * from it. The landed cost per unit is shown as the costing endpoint states it
 * (per unit ORDERED, §2); the server decides the cost it books, and an
 * override is sent only when one is typed.
 *
 * Two quick clicks send one receipt: the guard is a ref set before the
 * request, because the disabled button only lands after a render.
 *
 * "Received on" (§3, 2026-10-16) is the day the goods were counted in: the
 * delivery's arrival day to start with — entering a shipment that came weeks
 * ago is the usual reason to open this late — never before it and never after
 * today. It is the day FIFO and a back-dated sale read.
 */
export function ReceiveDeliveryDialog({
  cycleId,
  leg,
  delivery,
  productNames,
  onClose,
}: {
  cycleId: string;
  leg: ShipmentLeg;
  delivery: ShipmentDelivery;
  productNames: Record<string, string>;
  onClose: () => void;
}) {
  const t = useTranslations('shipment');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const announce = useAnnounceStatusMove();
  const refresh = useRefreshShipment();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const n = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  const costs = useLandedUnitCosts(cycleId);

  const [typed, setTyped] = useState<Record<string, string>>({});
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const arrivedOn = delivery.arrivedOn.slice(0, 10);
  const [receivedOn, setReceivedOn] = useState(() => {
    const today = businessToday();
    return arrivedOn < today ? arrivedOn : today;
  });
  const submitting = useRef(false);

  const prefill = receivableByLine(delivery, leg);
  const rows = delivery.lines.filter(
    (l) => prefill[l.id] > 0 || Object.prototype.hasOwnProperty.call(typed, l.id),
  );

  const count = (id: string) => fieldValue(typed, prefill, id);
  const counted = sumCounts(rows.map((r) => count(r.id)));
  const toReceive = sumCounts(rows.map((r) => String(prefill[r.id] ?? 0))) ?? 0;
  const short = sumCounts(rows.map((r) => String(countShort(count(r.id), prefill[r.id] ?? 0)))) ?? 0;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;

    const items: { deliveryLineId: string; receivedQty: number; landedUnitCostEgp?: number }[] = [];
    for (const row of rows) {
      const name = productNames[row.purchaseOrderItemId] ?? '';
      const qty = parseQty(fieldValue(typed, prefill, row.id));
      if (qty === null) {
        setRefusal(t('qtyNotNumber', { product: name }));
        return;
      }
      if (qty === 0) continue;
      const overrideText = (overrides[row.id] ?? '').trim();
      let override: number | undefined;
      if (overrideText) {
        const parsed = parseQty(overrideText);
        if (parsed === null) {
          setRefusal(t('costNotNumber', { product: name }));
          return;
        }
        override = parsed;
      }
      items.push({
        deliveryLineId: row.id,
        receivedQty: qty,
        ...(override !== undefined ? { landedUnitCostEgp: override } : {}),
      });
    }
    if (items.length === 0) {
      setRefusal(t('nothingEntered'));
      return;
    }

    submitting.current = true;
    setPending(true);
    setRefusal(null);
    let res: unknown;
    try {
      res = await api.post('/receipts/verify', {
        cycleId,
        deliveryId: delivery.id,
        receivedOn,
        items,
      });
    } catch (err) {
      setRefusal(apiError(err, t('receiveFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    refresh();
    // The first receipt moves the cycle on to Selling (§3): say so.
    announce(t('received'), res);
    onClose();
  };

  return (
    <Dialog
      data-shipment-dialog="receive-delivery"
      title={t('receiveIntoStock')}
      description={t('deliveryOf', { date: formatDate(delivery.arrivedOn) })}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footerStart={
        rows.length > 0 && (
          <FooterTotal
            testId="counts-total"
            value={t('countOf', { count: counted === null ? '—' : n(counted), total: n(toReceive) })}
            hint={t('onTheShelf')}
          />
        )
      }
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={t('receiveIntoStock')} />
        </>
      }
      bodyClassName="space-y-5"
    >
      <FieldLabel label={t('receivedOn')} required>
        <DatePicker
          name="receivedOn"
          required
          disableFuture
          min={arrivedOn}
          value={receivedOn}
          onChange={(day) => {
            setReceivedOn(day || arrivedOn);
            setRefusal(null);
          }}
        />
      </FieldLabel>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('nothingWaitingOnDelivery')}</p>
      ) : (
        <QtyList>
          {rows.map((row) => {
            const id = row.id;
            const name = productNames[row.purchaseOrderItemId] ?? '—';
            const left = prefill[id] ?? 0;
            const unit = costs.get(row.purchaseOrderItemId);
            const over = countOver(count(id), left);
            const fewer = countShort(count(id), left);
            return (
              <li key={id} className="space-y-2.5 px-3.5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={`receive-qty-${id}`} className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                      <LatinText>{name}</LatinText>
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {/* Counted in before, or part of it lost: how much is left is not what was delivered. */}
                      {left === row.qty
                        ? t('deliveredCount', { count: n(row.qty) })
                        : t('deliveredReceived', { delivered: n(row.qty), received: n(row.received) })}
                      {fewer > 0 && (
                        <>
                          {' · '}
                          <span data-testid="receive-fewer" className="font-semibold text-warning">
                            {t(left === row.qty ? 'fewerThanDelivered' : 'fewerThanLeft', { count: n(fewer) })}
                          </span>
                        </>
                      )}
                      {over > 0 && (
                        <>
                          {' · '}
                          <span data-testid="count-over" className="font-medium text-destructive">
                            {t('moreThanThere', { count: n(over) })}
                          </span>
                        </>
                      )}
                    </span>
                  </label>
                  <QtyField
                    id={`receive-qty-${id}`}
                    of={name}
                    value={count(id)}
                    onChange={(value) => {
                      setTyped((prev) => ({ ...prev, [id]: value }));
                      setRefusal(null);
                    }}
                    max={left}
                    invalid={over > 0}
                    placeholder="0"
                    inputProps={{ 'data-testid': 'receive-qty', 'data-line': id }}
                  />
                </div>
                {/* What one costs landed, and a different cost for when this lot's is not that. */}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
                  <span>
                    {t('landedUnitCost')}{' '}
                    <span data-testid="receive-unit-cost" className="font-medium text-foreground">
                      {unit !== undefined ? <Money value={unit} /> : '—'}
                    </span>
                  </span>
                  <label className="flex items-center gap-2">
                    {t('costOverride')}
                    <input
                      data-testid="receive-cost-override"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={overrides[id] ?? ''}
                      onChange={(e) => {
                        const value = e.target.value;
                        setOverrides((prev) => ({ ...prev, [id]: value }));
                        setRefusal(null);
                      }}
                      placeholder={t('costOverridePlaceholder')}
                      className="h-11 w-28 min-w-0 rounded-lg border border-border bg-card px-3 text-base text-foreground tabular-nums placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none sm:h-8 sm:text-sm"
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </QtyList>
      )}
      {short > 0 && (
        <p data-testid="receive-short" className="rounded-xl bg-muted px-3.5 py-3 text-sm text-foreground">
          {t('staysWaitingNote', { count: short, n: n(short) })}
        </p>
      )}
      <DialogAlert message={refusal} />
    </Dialog>
  );
}
