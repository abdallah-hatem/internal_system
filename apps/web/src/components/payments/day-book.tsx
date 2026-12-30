'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Banknote, CreditCard, FileText, Landmark, Wallet, type IconComponent } from '@/components/ui/icons';
import { CustomerLink } from '@/components/ui/entity-link';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { formatLongDay } from '@/lib/dates';
import { useCodeLabel } from '@/lib/labels';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

/** A payment as the list and its page carry it. */
export interface Payment {
  id: string;
  customerId: string;
  customer?: { displayName: string };
  amount: number | string;
  currency: string;
  method?: string | null;
  reference?: string | null;
  receivedOn: string;
  status: string;
  /** What it was for, in the partner's words (§7c). */
  note?: string | null;
  /** Still his balance out of it, the server's figure (§7c). */
  left?: string;
}

/** One sum per currency: a payment in dirhams is never added to pounds. */
export interface CurrencyTotal {
  currency: string;
  amount: string;
}

/**
 * A day of the book as `GET /payments` answers it in `meta.days`: how many
 * payments the whole day holds under the filters shown, and what stands of
 * them. A day split over two pages reads the same on both.
 */
export interface PaymentDay {
  day: string;
  count: number;
  totals: CurrencyTotal[];
}

export const METHOD_ICON: Record<string, IconComponent> = {
  CASH: Banknote,
  BANK_TRANSFER: Landmark,
  BANK: Landmark,
  CHEQUE: FileText,
  MOBILE_WALLET: Wallet,
  INSTAPAY: Wallet,
};

export const paymentDay = (p: Pick<Payment, 'receivedOn'>) => p.receivedOn.slice(0, 10);

/** The page's payments under their days, in the order the API gave them. */
export function byPaymentDay(payments: readonly Payment[]): { day: string; payments: Payment[] }[] {
  const days: { day: string; payments: Payment[] }[] = [];
  for (const p of payments) {
    const day = paymentDay(p);
    const last = days[days.length - 1];
    if (last?.day === day) last.payments.push(p);
    else days.push({ day, payments: [p] });
  }
  return days;
}

export function ReversedPill({ className }: { className?: string }) {
  const codeLabel = useCodeLabel();
  return (
    <span className={cn('inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-semibold text-destructive', className)}>
      {codeLabel('paymentStatus', 'REVERSED')}
    </span>
  );
}

/** Sums joined: "1,200.00 EGP + 300.00 AED"; a day whose payments were all reversed is 0. */
export function Totals({ totals, className }: { totals: readonly CurrencyTotal[]; className?: string }) {
  if (totals.length === 0) return <Money value={0} className={className} />;
  return (
    <span className="inline-flex flex-wrap items-baseline justify-end gap-x-1">
      {totals.map((s, i) => (
        <span key={s.currency}>
          {i > 0 && <span className="me-1 text-muted-foreground">+</span>}
          <Money value={s.amount} currency={s.currency} className={className} />
        </span>
      ))}
    </span>
  );
}

const ROW = 'relative flex min-h-16 items-center gap-3 border-t border-border px-4 py-3';

/**
 * The payments as a day book (owner 2026-12-22, Payments B): under the day the
 * money arrived, each day with its count and total. A reversed payment stays in
 * its place, struck through, and is in no total.
 */
export function DayBook({
  payments,
  days,
  selectedId,
  onSelect,
  busy = false,
  empty,
}: {
  payments: readonly Payment[];
  days: readonly PaymentDay[];
  /** The payment open in the pane beside the list. */
  selectedId?: string;
  onSelect: (p: Payment) => void;
  /** A new range is loading; the rows shown are the last one's. */
  busy?: boolean;
  empty: ReactNode;
}) {
  const t = useTranslations('payments');
  const locale = useLocale();
  const codeLabel = useCodeLabel();
  const { formatNumber } = useNumberFormat();
  const facts = new Map(days.map((d) => [d.day, d]));

  return (
    <div
      data-testid="payments-table"
      aria-busy={busy}
      className={cn('overflow-hidden rounded-xl border border-border bg-card transition-opacity', busy && 'opacity-60')}
    >
      {payments.length === 0
        ? empty
        : byPaymentDay(payments).map(({ day, payments: rows }, i) => {
            const fact = facts.get(day);
            return (
              <section key={day} data-testid="payment-day" data-day={day} className={i > 0 ? 'border-t border-border' : ''}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-muted/60 px-4 py-2.5">
                  <h2 className="text-sm font-bold text-foreground">{formatLongDay(day, locale)}</h2>
                  {fact && (
                    <p className="ms-auto flex flex-wrap items-baseline justify-end gap-x-1.5 text-xs text-muted-foreground" data-testid="payment-day-total">
                      <span>{t('dayCount', { count: fact.count, n: formatNumber(fact.count) })}</span>
                      <span aria-hidden="true">·</span>
                      <Totals totals={fact.totals} className="text-sm font-bold text-success" />
                    </p>
                  )}
                </div>
                <ul>
                  {rows.map((p) => {
                    const Icon = METHOD_ICON[p.method ?? ''] ?? CreditCard;
                    const reversed = p.status === 'REVERSED';
                    const selected = p.id === selectedId;
                    return (
                      <li
                        key={p.id}
                        data-testid="payment-row"
                        data-status={p.status}
                        className={cn(ROW, 'transition-colors hover:bg-muted/40', selected && 'xl:bg-primary/5')}
                      >
                        {selected && <span aria-hidden="true" className="absolute inset-y-0 start-0 hidden w-[3px] bg-primary xl:block" />}
                        {/* The whole row opens the payment; the customer's name, above it, opens the customer. */}
                        <button
                          type="button"
                          data-testid="payment-open"
                          aria-current={selected || undefined}
                          aria-label={t('openPayment', { customer: p.customer?.displayName ?? '—' })}
                          onClick={() => onSelect(p)}
                          className="absolute inset-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        />
                        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex min-w-0 text-sm font-semibold text-foreground">
                            <span className="relative flex min-w-0 max-w-full">
                              <CustomerLink id={p.customerId} name={p.customer?.displayName} truncate />
                            </span>
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {p.method ? codeLabel('paymentMethod', p.method) : '—'}
                            {p.reference && (
                              <>
                                {' · '}
                                <bdi dir="ltr" className="font-mono">{p.reference}</bdi>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                          {reversed && <ReversedPill className="order-last sm:order-none" />}
                          <span dir="ltr" className={cn('text-sm font-bold tabular-nums', reversed ? 'text-muted-foreground line-through' : 'text-success')}>
                            {!reversed && '+'}
                            <Money value={p.amount} currency={p.currency} />
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
    </div>
  );
}

/** The book before it arrives: two days, traced from the rows above. Change one, change the other. */
export function DayBookSkeleton({ rows }: { rows: number }) {
  return (
    <SkeletonGroup testId="payments-skeleton" className="overflow-hidden rounded-xl border border-border bg-card">
      {repeat(rows, (i) => (
        <div key={i}>
          {i % 5 === 0 && (
            <div className={cn('flex items-baseline justify-between bg-muted/60 px-4 py-2.5', i > 0 && 'border-t border-border')}>
              <SkeletonText className="w-36" />
              <SkeletonText className="w-28" />
            </div>
          )}
          <div data-testid="skeleton-row" className={ROW}>
            <Skeleton className="size-9 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <SkeletonText className="w-2/5" />
              <SkeletonText size="xs" className="mt-0.5 w-1/3" />
            </div>
            <SkeletonText className="w-24" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}
