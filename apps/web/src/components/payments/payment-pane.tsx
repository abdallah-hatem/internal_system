'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { ArrowRightLeft, RotateCcw } from '@/components/ui/icons';
import { CustomerLink, RecordLink } from '@/components/ui/entity-link';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useDateFormat } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { toCents as cents } from '@/lib/customer-balance';
import { cn } from '@/lib/utils';
import type { Payment } from './day-book';

interface Allocation {
  id: string;
  saleOrderId: string;
  amount: number | string;
  /** The day it was paid from his balance (§7c); null when it was paid as the money came in. */
  appliedOn?: string | null;
  saleOrder?: { id: string; orderNo: string } | null;
}

/**
 * One payment, opened: beside the day book on a wide screen, in a dialog below
 * that (owner 2026-12-22, Payments B). What the list row carries shows at once;
 * where the money went is read from the payment itself.
 */
export function PaymentPane({
  payment,
  onAllocate,
  onReverse,
}: {
  payment: Payment;
  onAllocate: () => void;
  onReverse: () => void;
}) {
  const t = useTranslations('payments');
  const tm = useTranslations('customerBalance');
  const codeLabel = useCodeLabel();
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const { data, isLoading, error } = useQuery<Payment & { allocations?: Allocation[] }>({
    queryKey: ['payment', payment.id],
    queryFn: () => api.get(`/payments/${payment.id}`).then((r) => r.data.data ?? r.data),
  });
  const reversed = payment.status === 'REVERSED';
  const allocations = data?.allocations ?? [];
  // Still with us, on no order (§7c). The server's figure knows what was given
  // back; an older one is worked out from the orders alone.
  const loose = data?.left !== undefined ? cents(data.left) : cents(payment.amount) - allocations.reduce((s, a) => s + cents(a.amount), 0);
  const note = data?.note ?? payment.note;

  return (
    <div data-testid="payment-pane" data-payment={payment.id}>
      <div className="px-5 pb-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-xs font-semibold text-muted-foreground">
            {t('payment')}
            {payment.reference && <> <bdi dir="ltr" className="font-mono">{payment.reference}</bdi></>}
          </p>
          <span
            className={cn(
              'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
              reversed ? 'bg-destructive/12 text-destructive' : 'bg-success/12 text-success',
            )}
          >
            {codeLabel('paymentStatus', payment.status)}
          </span>
        </div>
        <p className={cn('mt-2 font-display text-[2.25rem] font-extrabold leading-none text-foreground', reversed && 'text-muted-foreground line-through')}>
          <Money value={payment.amount} currency={payment.currency} currencyClassName="font-sans text-sm font-bold text-muted-foreground" />
        </p>
        <p className="mt-2 break-words text-sm font-semibold">
          <CustomerLink id={payment.customerId} name={payment.customer?.displayName} />
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-4 border-t border-border px-5 py-4 text-sm">
        {(
          [
            [t('method'), payment.method ? codeLabel('paymentMethod', payment.method) : '—'],
            [t('receivedOn'), formatDate(payment.receivedOn)],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 font-semibold text-foreground">{value}</dd>
          </div>
        ))}
        {note && (
          <div className="col-span-2">
            <dt className="text-xs text-muted-foreground">{tm('note')}</dt>
            <dd dir="auto" data-testid="payment-note" className="mt-0.5 text-start text-foreground [overflow-wrap:anywhere]">{note}</dd>
          </div>
        )}
      </dl>
      <div className="border-t border-border px-5 py-4 text-sm" data-testid="payment-applied">
        <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{t('appliedTo')}</h3>
        {error ? (
          <p role="alert" className="text-destructive">{apiError(error, t('loadFailed'))}</p>
        ) : isLoading ? (
          <SkeletonRegion className="space-y-2">
            {repeat(2, (i) => (
              <div key={i} className="flex justify-between gap-3">
                <SkeletonText className="w-28" />
                <SkeletonText className="w-20" />
              </div>
            ))}
          </SkeletonRegion>
        ) : reversed ? (
          // Reversing put every pound back on its orders.
          <p className="text-muted-foreground">{t('appliedReversed')}</p>
        ) : (
          <ul className="divide-y divide-dashed divide-border">
            {allocations.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <span className="grid min-w-0">
                  <bdi dir="ltr" className="font-mono">
                    <RecordLink href={`/sales?order=${a.saleOrderId}`} label={a.saleOrder?.orderNo ?? '—'} />
                  </bdi>
                  {a.appliedOn && (
                    <span data-testid="allocation-from-balance" className="block text-xs text-muted-foreground">
                      {tm('usedOn', { date: formatDate(`${a.appliedOn.slice(0, 10)}T12:00:00Z`) })}
                    </span>
                  )}
                </span>
                <Money value={a.amount} currency={payment.currency} className="font-semibold" />
              </li>
            ))}
            {loose > 0 && (
              <li data-testid="payment-loose" className="flex items-center justify-between gap-3 py-2 text-success first:pt-0 last:pb-0">
                <span>{tm('stillHis')}</span>
                <Money value={loose / 100} currency={payment.currency} className="font-semibold" />
              </li>
            )}
          </ul>
        )}
      </div>
      {payment.status === 'RECORDED' && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onAllocate}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted max-[359px]:px-2 max-[359px]:text-xs sm:min-h-9"
          >
            <ArrowRightLeft className="size-4" />
            {t('allocate')}
          </button>
          <button
            type="button"
            onClick={onReverse}
            className="ms-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 max-[359px]:px-2 max-[359px]:text-xs sm:min-h-9"
          >
            <RotateCcw className="size-4" />
            {t('reverse')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The pane's frame and what it holds, while the first page is on its way. */
export function PaymentPaneSkeleton() {
  return (
    <div>
      <div className="space-y-2 px-5 py-4">
        <div className="flex justify-between">
          <SkeletonText size="xs" className="w-24" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
        <SkeletonText size="2xl" className="w-40" />
        <SkeletonText className="w-32" />
      </div>
      <div className="grid grid-cols-2 gap-4 border-t border-border px-5 py-4">
        {repeat(2, (i) => <SkeletonText key={i} className="w-24" />)}
      </div>
      <div className="space-y-2 border-t border-border px-5 py-4">
        <SkeletonText size="xs" className="w-20" />
        <SkeletonText className="w-full" />
      </div>
    </div>
  );
}
