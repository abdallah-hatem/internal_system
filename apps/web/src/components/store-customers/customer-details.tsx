'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { SHOP_CUSTOMER_ORDERS, type ShopCustomer, type ShopCustomerDetail } from '@/shared-contract/shop';
import { Dialog } from '@/components/ui/dialog';
import { MessageCircle, Phone } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { ShopStatusPill } from '@/components/online-orders/shop-status-pill';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { mailHref, telHref, whatsappHref } from '@/lib/reach';
import { governorateName } from '@/lib/shop-orders';
import { KindMark } from './kind-mark';

export const STORE_CUSTOMERS_KEY = 'store-customers';

const isHidden = (email: string) => /@privaterelay\.appleid\.com$/i.test(email);

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Email({ value }: { value: string }) {
  const href = mailHref(value);
  return href ? (
    <a href={href} dir="ltr" className="hover:underline">
      {value}
    </a>
  ) : (
    <bdi>{value}</bdi>
  );
}

/** One person of the store: beside the list where there is room, in the floating window where there is not. */
export function CustomerDetails({
  id,
  row,
  onClose,
}: {
  id: string;
  /** The list's own row, shown at once while their orders load. */
  row?: ShopCustomer;
  /** Given: a window over the page. Left out: a card in it. */
  onClose?: () => void;
}) {
  const t = useTranslations('storeCustomers');
  const locale = useLocale();
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const query = useQuery({
    queryKey: [STORE_CUSTOMERS_KEY, 'one', id],
    staleTime: 0,
    queryFn: async () => (await api.get(`/shop/customers/${encodeURIComponent(id)}`)).data.data as ShopCustomerDetail,
  });
  const full = query.data;
  const person = full ?? row;
  const name = person?.name ?? t('noName');
  const whatsapp = whatsappHref(person?.phone);
  const call = telHref(person?.phone);
  const area = full?.address && governorateName(full.address.governorate, locale);

  /** Their row is here and the rest is on its way: it keeps the room it will take. */
  const loading = !full && !query.isError && !!person?.orders;

  const title = person ? <LatinText className="font-bold">{name}</LatinText> : t('title');
  const actions = (whatsapp || call) && (
    <div className="flex w-full gap-2">
      {whatsapp && (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90"
        >
          <MessageCircle className="size-5" />
          {t('whatsapp')}
        </a>
      )}
      {call && (
        <a
          href={call}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted"
        >
          <Phone className="size-5" />
          {t('call')}
        </a>
      )}
    </div>
  );

  const body = !person ? (
    query.isError ? null : (
      <SkeletonRegion testId="store-customer-skeleton" className="space-y-3">
        {repeat(4, (i) => (
          <div key={i}>
            <SkeletonText size="xs" className="w-24" />
            <SkeletonText className="w-40" />
          </div>
        ))}
      </SkeletonRegion>
    )
  ) : (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        <KindMark kind={person.kind} />
        {person.alsoGuest && <KindMark kind="GUEST" />}
      </div>
      <dl className="grid gap-3">
        {person.signInEmail && person.kind !== 'GUEST' && (
          <Fact label={t(`signInEmail.${person.kind}`)}>
            <Email value={person.signInEmail} />
            {isHidden(person.signInEmail) && (
              <span className="block text-xs font-normal text-muted-foreground">{t('hidden')}</span>
            )}
          </Fact>
        )}
        {person.orderEmail && person.orderEmail !== person.signInEmail && (
          <Fact label={t('orderEmail')}>
            <Email value={person.orderEmail} />
          </Fact>
        )}
        {person.phone ? (
          <Fact label={t('phone')}>
            <LatinText dir="ltr" className="tabular-nums">
              {person.phone}
            </LatinText>
          </Fact>
        ) : (
          <Fact label={t('unknownLabel')}>
            <span className="font-normal text-muted-foreground">{t('unknown')}</span>
          </Fact>
        )}
        {loading && (
          <Fact label={t('address')}>
            <SkeletonText className="w-36" />
            <SkeletonText className="w-28" />
          </Fact>
        )}
        {full?.address && (
          <Fact label={t('address')}>
            <bdi>{full.address.line}</bdi>
            <span className="block">
              <bdi>{full.address.city}</bdi>
              {area !== full.address.city && `${locale === 'ar' ? '،' : ','} ${area}`}
            </span>
            {full.address.notes && <bdi className="block font-normal text-muted-foreground">{full.address.notes}</bdi>}
          </Fact>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Fact label={t('firstAt')}>{formatDate(person.firstAt)}</Fact>
          <Fact label={t('lastAt')}>{formatDate(person.lastAt)}</Fact>
        </div>
      </dl>
      {person.alsoGuest && <p className="text-xs text-muted-foreground">{t('alsoGuest')}</p>}

      <section className="space-y-1">
        <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-bold text-foreground">
          {person.orders ? t('orders', { count: person.orders, n: formatNumber(person.orders) }) : t('noOrder')}
          {person.orders > 0 && (
            <span title={t('spentHint')}>
              <span className="font-normal text-muted-foreground">{t('spent')}</span> <Money value={person.spentEgp} />
            </span>
          )}
        </h3>
        {person.orders > 0 && <p className="text-xs text-muted-foreground">{t('spentHint')}</p>}
        {loading && (
          <SkeletonRegion testId="store-customer-orders-skeleton" className="divide-y divide-border">
            {repeat(Math.min(person.orders, 5), (i) => (
              <div key={i} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <SkeletonText className="w-24" />
                  <SkeletonText size="xs" className="w-20" />
                </div>
                <div className="flex flex-col items-end gap-1">
                  <SkeletonText className="w-20" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              </div>
            ))}
          </SkeletonRegion>
        )}
        {full && (
          <ul className="divide-y divide-border" data-testid="store-customer-orders">
            {full.history.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/online-orders?order=${o.id}`}
                  aria-label={t('openOrder', { number: o.number })}
                  className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 text-sm hover:bg-muted"
                >
                  <span className="min-w-0">
                    <LatinText className="block w-fit font-mono font-bold">{o.number}</LatinText>
                    <span className="block text-xs text-muted-foreground">
                      {formatDate(o.at)}
                      {o.asGuest && person.kind !== 'GUEST' && ` · ${t('asGuest')}`}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-col items-end gap-1">
                    <Money value={o.totalEgp} className="font-bold tabular-nums" />
                    <ShopStatusPill status={o.status} returnedAs={o.returnedAs} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {full && full.orders > SHOP_CUSTOMER_ORDERS && (
          <p className="text-xs text-muted-foreground">{t('latest', { n: formatNumber(SHOP_CUSTOMER_ORDERS) })}</p>
        )}
      </section>
      {loading && <div className="h-11" />}
      {full?.customerId && (
        <Link href={`/customers/${full.customerId}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-info hover:underline">
          {t('customerPage')}
        </Link>
      )}
    </div>
  );
  const failed = query.isError && (
    <p role="alert" className="mb-3 text-sm text-destructive">
      {apiError(query.error, t('loadFailed'))}
    </p>
  );

  if (onClose) {
    return (
      <Dialog title={title} onClose={onClose} size="sm" cardProps={{ 'data-testid': 'store-customer' }} footer={actions || undefined}>
        {failed}
        {body}
      </Dialog>
    );
  }
  return (
    <section
      aria-label={t('details', { name })}
      data-testid="store-customer"
      className="sticky top-4 flex max-h-[calc(100dvh-8rem)] flex-col rounded-xl border border-border bg-card"
    >
      <h2 className="px-5 pt-5 text-lg text-foreground">{title}</h2>
      <div className="scrollbar-clean mx-1.5 min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
        {failed}
        {body}
      </div>
      {actions && <div className="border-t border-border p-4">{actions}</div>}
    </section>
  );
}
