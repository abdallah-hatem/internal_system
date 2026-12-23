'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Ship, ShoppingCart, Truck, type IconComponent } from '@/components/ui/icons';
import { Money } from '@/components/ui/money';
import { useNumberFormat } from '@/lib/numbers';
import { orderLineTotal } from '@/lib/purchase-totals';
import { legCostOf, type LegCost } from '../shipping/ShippingCostFields';

/** One order's lines at its own rate, as the summary adds them up. */
export interface OrderSoFar {
  supplier?: string | null;
  currency: string;
  fxRateToEgp: unknown;
  lines: { orderedQty: unknown; unitPrice: unknown; discount?: unknown }[];
}

const text = (v: unknown) => (v == null ? '' : String(v));
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
/** A rate someone gave: never 0, never assumed. A pound is a pound. */
const rateOf = (currency: string, fx: unknown) => (currency === 'EGP' ? 1 : n(fx) > 0 ? n(fx) : null);

/**
 * What the orders come to. `egp` is null when an order with a value has no
 * rate: a figure in pounds would then be made up (CLAUDE.md §10). `native` is
 * null when the orders are in different currencies, which cannot be added.
 */
export function ordersTotal(orders: OrderSoFar[]) {
  let lines = 0;
  let pieces = 0;
  let egp: number | null = 0;
  const totals = orders.map((o) => {
    const filled = o.lines.filter((l) => n(l.orderedQty) > 0);
    lines += filled.length;
    pieces += filled.reduce((s, l) => s + n(l.orderedQty), 0);
    // The discount is a percentage, and each line is rounded to the cent: the server's rule, written once.
    const total = filled.reduce((s, l) => s + (orderLineTotal({ qty: text(l.orderedQty), price: text(l.unitPrice), discount: text(l.discount) }) ?? 0), 0);
    const rate = rateOf(o.currency, o.fxRateToEgp);
    if (total !== 0) egp = egp === null || rate === null ? null : egp + total * rate;
    return { currency: o.currency, total, rate };
  });
  const currencies = [...new Set(totals.map((t) => t.currency))];
  const rates = [...new Set(totals.map((t) => t.rate))];
  return {
    lines,
    pieces,
    egp: egp as number | null,
    native: currencies.length === 1 ? { currency: currencies[0], total: totals.reduce((s, t) => s + t.total, 0) } : null,
    rate: rates.length === 1 ? rates[0] : null,
  };
}

/** The legs priced so far: a leg with no price yet is counted as waiting, not as free. */
export function legsTotal(legs: LegCost[]) {
  const costs = legs.map(legCostOf);
  const priced = costs.filter((c) => c.native > 0);
  return {
    priced: priced.length,
    of: legs.length,
    egp: priced.some((c) => c.egp === null) ? null : priced.reduce((s, c) => s + (c.egp ?? 0), 0),
  };
}

/**
 * "This cycle": what has been entered so far, kept beside the form as it is
 * filled in (New cycle B, owner 2026-12-22). Figures only from what is on the
 * page; what is not known yet is a dash.
 */
export function CycleSoFar({
  code,
  originType,
  currency,
  rate,
  orders,
  legs,
}: {
  code?: string | null;
  originType: string;
  currency: string;
  /** Today's rate for the cycle's currency; undefined when none is recorded. */
  rate?: number;
  orders: OrderSoFar[];
  legs: LegCost[];
}) {
  const t = useTranslations('wizard');
  const { formatNumber } = useNumberFormat();
  const order = ordersTotal(orders);
  const shipping = legsTotal(legs);
  const suppliers = [...new Set(orders.map((o) => o.supplier).filter(Boolean))];
  const Mode = originType === 'UAE_DIRECT' ? Truck : Ship;

  return (
    <aside
      data-testid="cycle-so-far"
      aria-label={t('soFar')}
      // First on a phone once there is something to say, beside the form from lg up.
      className={`space-y-3 lg:sticky lg:top-4 lg:order-last lg:block ${originType ? '' : 'hidden'}`}
    >
      <div className="rounded-xl border border-border border-t-[3px] border-t-primary bg-card p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold text-foreground">{t('soFar')}</h2>
          {code && <bdi dir="ltr" className="font-mono text-xs text-muted-foreground">{code}</bdi>}
        </div>
        <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-foreground">
          <Mode aria-hidden="true" className="size-4 shrink-0 text-primary rtl:-scale-x-100" />
          {originType ? (originType === 'UAE_DIRECT' ? t('routeUaeDirect') : t('routeChina')) : t('notChosen')}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm lg:grid-cols-1">
          <Fact label={t('currency')}>
            {currency ? (
              <>
                {currency}
                {currency !== 'EGP' && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {' '}
                    {rate ? <bdi dir="ltr">1 {currency} = {rate} EGP</bdi> : t('noRateSet')}
                  </span>
                )}
              </>
            ) : '—'}
          </Fact>
          <Fact label={t('supplier')}>{suppliers.length ? <bdi className="break-words">{suppliers.join(', ')}</bdi> : '—'}</Fact>
          <Fact label={t('orderSoFar')}>
            {order.lines ? t('linesPieces', { lines: order.lines, pieces: formatNumber(order.pieces), count: order.pieces }) : '—'}
          </Fact>
        </dl>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
        <Figure
          testId="so-far-order"
          icon={ShoppingCart}
          label={t('orderTotal')}
          egp={order.lines ? order.egp : null}
          note={
            !order.lines ? null : order.egp === null ? t('needsRate') : order.native && order.native.currency !== 'EGP' ? (
              <>
                <Money value={order.native.total} currency={order.native.currency} />
                {order.rate ? <> × <bdi dir="ltr">{order.rate}</bdi></> : null}
              </>
            ) : null
          }
        />
        <Figure
          testId="so-far-shipping"
          icon={Truck}
          label={t('shippingSoFar')}
          egp={shipping.priced ? shipping.egp : null}
          note={shipping.priced && shipping.egp === null ? t('needsRate') : t('legsPriced', { priced: shipping.priced, of: shipping.of })}
        />
      </div>
      <p className="hidden rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground lg:block">{t('fundingLater')}</p>
    </aside>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium text-foreground">{children}</dd>
    </div>
  );
}

function Figure({ testId, icon: Icon, label, egp, note }: { testId: string; icon: IconComponent; label: string; egp: number | null; note: ReactNode }) {
  return (
    <div data-testid={testId} className="min-w-0 rounded-xl border border-border bg-card p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon aria-hidden="true" className="size-4 shrink-0" /> {label}
      </p>
      <p className="mt-1 text-lg font-bold tabular-nums text-foreground sm:text-2xl">{egp === null ? '—' : <Money value={egp} />}</p>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
