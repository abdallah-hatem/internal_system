'use client';

import type { KeyboardEvent, ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronRight, Edit, Mail, Phone, ShoppingCart, Wallet } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { toCents } from '@/lib/customer-balance';
import { initials } from '@/lib/initials';

/** What a customer's account card shows. */
export interface CustomerCardData {
  displayName: string;
  type: string;
  phone?: string | null;
  email?: string | null;
  outstandingBalance: number | string;
  /** His money with us (§7c), in EGP. */
  creditBalance?: number | string | null;
  currency?: string;
  _count?: {
    saleOrders: number;
    payments: number;
    branches?: number;
  };
}

const TYPE_PILL_COLORS: Record<string, string> = {
  B2B: 'bg-info/12 text-info',
  B2C: 'bg-success/12 text-success',
};

function balanceTone(balance: number) {
  if (balance > 0) return { rule: 'border-s-chip-info', text: 'text-info', labelKey: 'balance' as const };
  if (balance < 0) return { rule: 'border-s-chip-destructive', text: 'text-destructive', labelKey: 'weOweThem' as const };
  return { rule: 'border-s-chip-success', text: 'text-success', labelKey: 'settled' as const };
}

const SHELL = 'flex flex-col overflow-hidden rounded-xl border border-border bg-card';

/**
 * A customer's account card, in the Customers list and beside the form that
 * makes or changes one (owner 2026-12-22, customer form B). One definition, so
 * what the form promises is what the list then shows.
 */
export function CustomerCard({
  customer,
  onPay,
  onEdit,
}: {
  customer: CustomerCardData & { id: string };
  onPay: () => void;
  onEdit: () => void;
}) {
  const t = useTranslations('customers');
  const tc = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const href = `/${locale}/customers/${customer.id}`;

  const openOnKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      router.push(href);
    }
  };

  return (
    <article
      role="button"
      tabIndex={0}
      data-testid="customer-card"
      onClick={() => router.push(href)}
      onKeyDown={openOnKey}
      className={`${SHELL} cursor-pointer transition-all hover:border-primary/45 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <CardBody
        customer={customer}
        name={
          <Link href={href} onClick={(e) => e.stopPropagation()} title={customer.displayName} className={NAME}>
            {customer.displayName}
          </Link>
        }
      />
      <div className="flex items-center gap-1.5 border-t border-border bg-muted/30 px-3 py-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPay();
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
        >
          <Wallet className="h-3.5 w-3.5" />
          {t('recordPayment')}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Edit className="h-3.5 w-3.5" />
          {tc('edit')}
        </button>
        <span className="ms-auto inline-flex items-center gap-0.5 text-xs font-semibold text-primary">
          {t('open')}
          <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </span>
      </div>
    </article>
  );
}

/** The same card as it will look, with nothing to press: it is beside the form that makes it. */
export function CustomerCardPreview({ customer }: { customer: CustomerCardData }) {
  const t = useTranslations('customers');
  const named = customer.displayName.trim();
  return (
    // The fields say all of it already; a screen reader need not hear it twice.
    <div aria-hidden="true" data-testid="customer-preview" className="h-fit rounded-xl bg-muted p-3 sm:p-4">
      <p className="mb-2 text-xs font-medium text-muted-foreground">{t('previewTitle')}</p>
      <div className={SHELL}>
        <CardBody
          customer={customer}
          name={<p className={`${NAME} ${named ? '' : 'text-muted-foreground'}`}>{named || t('previewName')}</p>}
        />
      </div>
    </div>
  );
}

const NAME = 'line-clamp-2 break-words text-sm font-bold leading-snug text-foreground';

function CardBody({ customer, name }: { customer: CustomerCardData; name: ReactNode }) {
  const t = useTranslations('customers');
  const tm = useTranslations('customerBalance');
  const bal = Number(customer.outstandingBalance ?? 0);
  const tone = balanceTone(bal);
  const branchCount = customer._count?.branches ?? 0;
  const pillColor = TYPE_PILL_COLORS[customer.type] ?? 'bg-muted text-muted-foreground';
  return (
    <div className="flex-1 p-4">
      {/* Identity */}
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={`flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${pillColor}`}
        >
          {initials(customer.displayName)}
        </span>
        <div className="min-w-0 flex-1">
          {name}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide ${pillColor}`}
            >
              {customer.type === 'B2B' ? t('b2b') : t('b2c')}
            </span>
            {branchCount > 0 && (
              <span className="inline-flex items-center whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {t('branchesCount', { count: branchCount })}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Hero balance figure */}
      <div className={`mt-4 border-s-[3px] ps-2.5 ${tone.rule}`}>
        {/* His money with us (§7c) is beside what he owes, never taken off it,
            and on the label's own line: every card stays the same height. */}
        <div className="flex items-baseline justify-between gap-2 text-xs font-semibold">
          <p className="min-w-0 truncate text-muted-foreground">{t(tone.labelKey)}</p>
          {toCents(customer.creditBalance) > 0 && (
            <p data-testid="customer-credit" className="shrink-0 whitespace-nowrap text-success">
              {tm('withUsShort')} <Money value={customer.creditBalance} />
            </p>
          )}
        </div>
        <div data-testid="customer-balance" className={`mt-0.5 ${tone.text}`}>
          <Money
            value={Math.abs(bal)}
            currency={customer.currency ?? 'EGP'}
            className="text-2xl font-extrabold tracking-tight"
          />
        </div>
      </div>

      {/* Contact & history */}
      <div className="mt-3 space-y-1 text-xs text-muted-foreground">
        <p className="flex items-center gap-1.5">
          <Phone className="h-3.5 w-3.5 shrink-0" />
          {customer.phone ? <LatinText dir="ltr" truncate>{customer.phone}</LatinText> : '—'}
        </p>
        <p className="flex min-w-0 items-center gap-1.5">
          <Mail className="h-3.5 w-3.5 shrink-0" />
          {customer.email ? <LatinText truncate>{customer.email}</LatinText> : t('noEmail')}
        </p>
        {customer._count && (
          <p className="flex items-center gap-1.5">
            <ShoppingCart className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t('ordersSummary', {
                orders: customer._count.saleOrders,
                payments: customer._count.payments,
              })}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

/** Traced from the card above: change one, change the other. */
export function CustomerCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
    >
      <div className="flex-1 p-4">
        <div className="flex items-start gap-3">
          <Skeleton className="size-10 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <SkeletonText className="w-3/4" />
            <div className="flex items-center gap-1.5">
              <Skeleton className="h-5 w-12 rounded-full" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          </div>
        </div>
        <div className="mt-4 space-y-1.5 border-s-[3px] border-s-border ps-2.5">
          <SkeletonText size="xs" className="w-16" />
          <Skeleton className="h-7 w-32 rounded" />
        </div>
        <div className="mt-3 space-y-1">
          <SkeletonText size="xs" className="w-28" />
          <SkeletonText size="xs" className="w-40" />
          <SkeletonText size="xs" className="w-32" />
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-border bg-muted/30 px-3 py-2">
        <Skeleton className="h-[30px] w-20 rounded-lg" />
        <Skeleton className="h-7 w-14 rounded-lg" />
        <Skeleton className="ms-auto h-5 w-12 rounded" />
      </div>
    </div>
  );
}
