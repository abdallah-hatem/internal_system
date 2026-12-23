'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { api } from '@/lib/api';
import { localName } from '@/lib/localized-name';
import { useNumberFormat } from '@/lib/numbers';
import { selectOnFocusWithin } from '@/lib/select-on-focus';
import { useDialogSend } from '@/lib/use-dialog-send';
import { parseQty } from '@/components/shipment/shipment-model';
import { Dialog, DialogAlert, DialogCancel } from '@/components/ui/dialog';
import { DialogSave } from '@/components/ui/dialog-save';
import { EffectPanel, FooterTotal, QtyHeading, QtyList, QtyStepper } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';

/**
 * "Returned" on a samples order (BUSINESS_LOGIC §4, owner 2026-10-28: "I
 * should be able to pick which sample a shop returned"). Each product the shop
 * holds on the order, with how many came back — all of it unless lowered; 0
 * for what stays. The server decides what that means (`POST
 * …/samples/return` with the lines): the chosen units back on the batches they
 * left, the rest still samples on this order, or the order ended as returned
 * when nothing is left. Every refusal is the server's, shown here.
 *
 * The page keeps it mounted; what was typed lives in the pop-up itself, which
 * goes with every close — Cancel, ×, Escape, done — so the next visit starts
 * again from "all" (CLAUDE.md §13).
 */

export interface ReturnSamplesOrder {
  id: string;
  orderNo: string;
  customerId: string;
  version: number;
  items?: {
    productId: string;
    product?: { name: string; nameAr?: string | null; sku: string };
    quantity: number | string;
  }[];
}

interface Row {
  productId: string;
  name: string;
  sku: string;
  out: number;
}

/** The products on the order and the units of each at the shop, in line order. */
function rowsOf(order: ReturnSamplesOrder, locale: string): Row[] {
  const rows = new Map<string, Row>();
  for (const item of order.items ?? []) {
    const row = rows.get(item.productId) ?? {
      productId: item.productId,
      name: item.product ? localName(item.product, locale) : item.productId,
      sku: item.product?.sku ?? '',
      out: 0,
    };
    row.out += Number(item.quantity);
    rows.set(item.productId, row);
  }
  return [...rows.values()].filter((r) => r.out > 0);
}

export function ReturnSamplesDialog({
  order,
  ...rest
}: {
  /** The samples order being returned; null while the dialog is closed. */
  order: ReturnSamplesOrder | null;
  onClose: () => void;
  /** After the server recorded it: the status the order ends in. */
  onReturned: (status: string) => void;
}) {
  return order ? <OpenReturn key={order.id} order={order} {...rest} /> : null;
}

function OpenReturn({
  order,
  onClose,
  onReturned,
}: {
  order: ReturnSamplesOrder;
  onClose: () => void;
  onReturned: (status: string) => void;
}) {
  const t = useTranslations('sales.samples');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  // Only what was changed is kept; an untouched product reads "all".
  const [edits, setEdits] = useState<Record<string, string>>({});
  const { pending, refusal, send } = useDialogSend(tc('error'));

  const rows = rowsOf(order, locale);
  const parsed = rows.map((r) => {
    const text = edits[r.productId] ?? String(r.out);
    // Emptied is not "none came back": it asks for the number.
    const qty = text.trim() === '' ? null : parseQty(text);
    return { ...r, text, qty: qty ?? 0, valid: qty !== null && qty >= 0 && qty <= r.out };
  });
  const allValid = parsed.every((p) => p.valid);
  const back = parsed.reduce((s, p) => s + (p.valid ? p.qty : 0), 0);
  const out = parsed.reduce((s, p) => s + p.out, 0);
  const stay = out - back;
  const nothing = allValid && back === 0;

  return (
    <Dialog
      title={t('returnTitle')}
      subtitle={order.orderNo}
      onClose={onClose}
      size="md"
      busy={pending}
      cardProps={{ 'data-testid': 'samples-return-dialog' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!allValid || nothing) return;
        void send(async () => {
          const res = await api.post(`/sales/orders/${order.id}/samples/return`, {
            lines: parsed.filter((p) => p.qty > 0).map((p) => ({ productId: p.productId, quantity: p.qty })),
            customerId: order.customerId,
            version: order.version,
          });
          onClose();
          onReturned(String(res.data?.data?.status ?? res.data?.status ?? ''));
        });
      }}
      footerStart={
        <FooterTotal
          testId="samples-return-total"
          value={t('returnOf', { back: allValid ? formatNumber(back) : '—', out: formatNumber(out) })}
          hint={t('returnGoBack')}
        />
      }
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogSave
            testId="samples-return-confirm"
            disabled={!allValid || nothing}
            pending={pending}
            label={t('returnConfirm')}
          />
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <QtyHeading
            label={t('returnEach')}
            action={
              nothing
                ? { label: t('returnAll'), onClick: () => setEdits({}), testId: 'samples-return-all' }
                : {
                    label: tc('clear'),
                    onClick: () => setEdits(Object.fromEntries(rows.map((r) => [r.productId, '0']))),
                    testId: 'samples-return-clear',
                  }
            }
          />
          <QtyList>
            {parsed.map((p) => {
              const id = `samples-return-${p.productId}`;
              return (
                <li
                  key={p.productId}
                  data-testid="samples-return-row"
                  data-product={p.productId}
                  className="flex items-center justify-between gap-3 px-3.5 py-3"
                >
                  <label htmlFor={id} className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                      <LatinText>{p.name}</LatinText>
                    </span>
                    <span className="block text-xs text-muted-foreground">{t('returnAtShop', { units: formatNumber(p.out) })}</span>
                  </label>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className="contents" {...selectOnFocusWithin}>
                      <QtyStepper
                        id={id}
                        of={p.name}
                        value={p.text}
                        onChange={(value) => setEdits((was) => ({ ...was, [p.productId]: value }))}
                        max={p.out}
                        invalid={!p.valid}
                        disabled={pending}
                        placeholder={tph('quantitySmall')}
                        inputProps={{ 'aria-label': t('returnQtyLabel', { product: p.name }), 'data-field': 'returned' }}
                      />
                    </span>
                    {!p.valid && (
                      <span className="mt-1 text-xs text-destructive" data-testid="samples-return-invalid">
                        {t('returnQtyInvalid', { max: formatNumber(p.out) })}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </QtyList>
        </div>
        {allValid && (
          <EffectPanel testId="samples-return-summary" className="sm:min-h-0">
            <p className="text-foreground">
              {nothing ? t('returnNothing') : stay <= 0 ? t('returnBody') : t('returnPart', { stay })}
            </p>
          </EffectPanel>
        )}
        <DialogAlert message={refusal} testId="samples-return-refusal" />
      </div>
    </Dialog>
  );
}
