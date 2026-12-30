'use client';

import { useTranslations } from 'next-intl';
import { Check } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, repeat } from '@/components/ui/skeleton';
import { useDateFormat } from '@/lib/dates';
import type { PaymentSplit, SplitOrder } from '@/lib/payment-split';
import { cn } from '@/lib/utils';

/** An unpaid order the payment can reach. */
export interface GoesOrder extends SplitOrder {
  id: string;
  orderNo?: string;
  /** When it was sold, as the API sends it. */
  soldAt?: string;
  branch?: string | null;
}

/**
 * Where a payment goes, order by order, as it is typed (owner 2026-12-22, "See
 * where it goes"). It only draws: the split is `splitOldestFirst`, the server's
 * own rule (`lib/payment-split.ts`), and nothing is worked out here.
 */
export function PaymentGoes({
  how,
  who,
  orders,
  split,
  receivedOn,
  stillOwes,
  kept = 0,
  currency,
  loading,
  empty,
  className,
}: {
  /** The rule in words: "Applied to the oldest unpaid orders first." */
  how: string;
  who?: string;
  orders: GoesOrder[];
  split: PaymentSplit<GoesOrder>;
  receivedOn: string;
  /** What the customer owes after it, in all; undefined while it is not known. */
  stillOwes?: number;
  /** What is kept as his balance once everything he owes is paid (§7c). */
  kept?: number;
  currency: string;
  loading?: boolean;
  /** Said instead of the orders when there are none. */
  empty: string;
  className?: string;
}) {
  const t = useTranslations('payments.goes');
  const tk = useTranslations('customerBalance');
  const { formatDate } = useDateFormat();
  const on = new Map(split.parts.map((p) => [p.order.id, p.cents]));

  return (
    <section data-testid="payment-goes" className={cn('rounded-xl bg-muted px-4 py-3.5 text-sm', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="shrink-0 font-semibold text-foreground">{t('title')}</h3>
        {who && (
          <span className="min-w-0 text-xs text-muted-foreground">
            <LatinText truncate>{who}</LatinText>
          </span>
        )}
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">{how}</p>

      {loading ? (
        <div data-testid="payment-goes-skeleton" className="mt-2">
          {repeat(3, (i) => (
            <div key={i} className="space-y-2 border-t border-border py-2.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-2 w-full rounded-full" />
              <Skeleton className="h-3 w-24" />
            </div>
          ))}
        </div>
      ) : orders.length === 0 ? (
        <p className="mt-2 border-t border-border pt-2.5 text-muted-foreground">{empty}</p>
      ) : (
        <ul className="scrollbar-clean mt-2 sm:max-h-[25rem] sm:overflow-y-auto">
          {orders.map((order) => {
            const owedCents = Math.round(order.outstanding * 100);
            const cents = on.get(order.id) ?? 0;
            const paidOff = cents > 0 && cents >= owedCents;
            // Money he agreed to leave with us pays a later sale too.
            const soldAfter = order.soldOn > receivedOn && cents === 0;
            return (
              <li
                key={order.id}
                data-testid="payment-goes-order"
                data-order-id={order.id}
                data-cents={cents}
                className="border-t border-border py-2.5"
              >
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <p className="min-w-0 text-xs text-muted-foreground">
                    {order.orderNo && (
                      <LatinText className="font-mono font-semibold whitespace-nowrap text-foreground">{order.orderNo}</LatinText>
                    )}
                    {order.soldAt && <> · {formatDate(order.soldAt)}</>}
                    {order.branch && (
                      <>
                        {' · '}
                        <LatinText>{order.branch}</LatinText>
                      </>
                    )}
                  </p>
                  {paidOff && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-xs font-semibold text-success">
                      <Check className="size-3" />
                      {t('paidOff')}
                    </span>
                  )}
                </div>
                <div aria-hidden="true" className="my-1.5 h-2 overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full bg-success transition-[width] duration-200 motion-reduce:transition-none"
                    style={{ width: `${owedCents > 0 ? Math.min(100, (cents / owedCents) * 100) : 0}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                  {soldAfter ? (
                    <span className="text-muted-foreground">{t('soldAfter')}</span>
                  ) : (
                    <span className={cents > 0 ? 'font-semibold text-success' : 'text-muted-foreground'}>
                      <span dir="ltr" className="whitespace-nowrap">
                        + <Money value={cents / 100} currency={currency} />
                      </span>
                    </span>
                  )}
                  <span className="whitespace-nowrap text-muted-foreground">
                    {t.rich('left', { amount: () => <Money value={(owedCents - cents) / 100} currency={currency} /> })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!loading && stillOwes !== undefined && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t-2 border-border pt-2.5 font-semibold text-foreground">
          <span>{t('stillOwe')}</span>
          <Money value={stillOwes} currency={currency} className="whitespace-nowrap font-bold" />
        </div>
      )}
      {!loading && kept > 0 && (
        <div data-testid="payment-kept" className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 font-semibold text-success">
          <span>{tk('kept')}</span>
          <Money value={kept} currency={currency} className="whitespace-nowrap font-bold" />
        </div>
      )}
    </section>
  );
}
