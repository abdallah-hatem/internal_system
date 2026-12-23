'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { EffectPanel } from '@/components/ui/form-parts';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { useCountryLabel } from '@/lib/countries';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { useAllRecords } from '@/lib/list-all';
import { formatAmount, formatNumber } from '@/lib/numbers';
import { orderLineTotal, orderTotals, savedOrderTotal, type OrderLineTyped } from '@/lib/purchase-totals';

export interface SlipSupplier {
  id: string;
  name: string;
  country?: string | null;
}

/**
 * The order as it will be saved, drawn as a slip that fills in beside the form
 * (owner 2026-12-24, mockup 04-1). Every figure is worked out by the server's
 * own rule (`lib/purchase-totals`); one that cannot be, because a quantity is a
 * word or a discount is over 100%, shows a dash and takes the total with it.
 */
export function OrderSlip({
  supplier,
  cycleCode,
  lines,
  currency,
  rate,
}: {
  supplier: SlipSupplier | undefined;
  cycleCode: string | undefined;
  lines: (OrderLineTyped & { key: number; name: string | undefined })[];
  currency: string;
  /** The rate the save will send. */
  rate: string;
}) {
  const t = useTranslations('purchases');
  const codeLabel = useCodeLabel();
  const country = useCountryLabel();
  const totals = orderTotals(lines, rate);

  const from: ReactNode[] = [];
  if (supplier?.country) from.push(country(supplier.country));
  if (cycleCode) from.push(t.rich('slipForCycle', { code: cycleCode, ltr: (run) => <bdi dir="ltr">{run}</bdi> }));

  return (
    <EffectPanel testId="order-slip" className="space-y-3">
      <div className="relative space-y-3 overflow-hidden rounded-xl border border-border bg-card p-4 pt-5">
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1.5 bg-[repeating-linear-gradient(110deg,currentColor_0_14px,transparent_14px_20px)] text-primary"
        />
        <div className="flex items-center justify-between gap-3">
          <h3 className="apex-heading text-2xl leading-tight font-extrabold text-foreground">{t('slipTitle')}</h3>
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
            {codeLabel('poStatus', 'DRAFT')}
          </span>
        </div>
        <div>
          <p data-testid="slip-supplier" className="text-sm font-bold text-foreground [overflow-wrap:anywhere]">
            {supplier ? <LatinText>{supplier.name}</LatinText> : <span className="font-medium text-muted-foreground">{t('slipNoSupplier')}</span>}
          </p>
          {from.length > 0 && (
            <p data-testid="slip-from" className="text-xs text-muted-foreground">
              {from.map((part, i) => (
                <span key={i}>
                  {i > 0 && ' · '}
                  {part}
                </span>
              ))}
            </p>
          )}
        </div>

        <div className="space-y-2.5 border-y-2 border-dashed border-border py-3">
          {lines.length === 0 && <p className="text-sm text-muted-foreground">{t('noItemsYet')}</p>}
          {lines.map((line) => {
            const total = orderLineTotal(line);
            return (
              <div key={line.key} data-testid="slip-line" className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">
                  {line.name ?? <span className="text-muted-foreground">{t('slipNoProduct')}</span>}
                </span>
                <span className="shrink-0 font-semibold text-foreground tabular-nums">
                  <bdi dir="ltr">{total === null ? '—' : formatAmount(total)}</bdi>
                </span>
              </div>
            );
          })}
        </div>

        <div>
          <p data-testid="slip-total" className="font-display text-2xl leading-tight font-extrabold text-foreground tabular-nums">
            {totals ? <Money value={totals.total} currency={currency} /> : '—'}
          </p>
          {totals && lines.length > 0 && (
            <p data-testid="slip-pieces" className="text-xs text-muted-foreground tabular-nums">
              {t('slipPieces', { count: totals.pieces, n: formatNumber(totals.pieces) })}
              {currency !== 'EGP' && totals.egp !== null && (
                <>
                  {' · '}
                  {t.rich('slipInPounds', {
                    amount: () => <Money value={totals.egp!} />,
                    rate: () => <bdi dir="ltr">{rate}</bdi>,
                  })}
                </>
              )}
            </p>
          )}
        </div>
      </div>
      {supplier && <LastOrderFrom supplier={supplier} />}
    </EffectPanel>
  );
}

interface EarlierOrder {
  supplierId: string;
  status: string;
  orderedOn: string;
  currency: string;
  items?: { lineTotal: number | string }[];
}

/**
 * When they were last ordered from, and for how much. `GET /purchases` has no
 * supplier filter, so their name is searched and the rows checked by id: the
 * name is on every one of their orders, so none of theirs can be missing. With
 * more matches than a list loads, or none, it says nothing rather than guess.
 */
function LastOrderFrom({ supplier }: { supplier: SlipSupplier }) {
  const t = useTranslations('purchases');
  const { formatDate } = useDateFormat();
  const { items, capped } = useAllRecords<EarlierOrder>(
    ['purchases', 'last-from', supplier.id],
    '/purchases',
    { search: supplier.name },
  );
  const last = lastOrder(items, supplier.id);
  const total = savedOrderTotal(last?.items);
  if (capped || !last || total === null) return null;
  return (
    <p data-testid="slip-last-order" className="text-xs text-muted-foreground">
      {t.rich('slipLastOrder', {
        date: formatDate(last.orderedOn),
        amount: () => <Money value={total} currency={last.currency} />,
      })}
    </p>
  );
}

/** The latest by the day it was placed; a cancelled order was never placed. */
export function lastOrder<T extends Pick<EarlierOrder, 'supplierId' | 'status' | 'orderedOn'>>(orders: T[], supplierId: string): T | null {
  return orders
    .filter((o) => o.supplierId === supplierId && o.status !== 'CANCELLED')
    .reduce<T | null>((latest, o) => (!latest || o.orderedOn > latest.orderedOn ? o : latest), null);
}
