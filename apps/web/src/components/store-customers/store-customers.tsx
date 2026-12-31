'use client';

import { useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ShopCustomer, ShopCustomerKind } from '@/shared-contract/shop';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { EmptyState } from '@/components/ui/empty-state';
import { AppleLogo, CheckCircle, GoogleLogo, Phone, Users } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { FilterChoices, FilterGroup, ListToolbar, listSort } from '@/components/ui/list-toolbar';
import { Money } from '@/components/ui/money';
import { NoMatch } from '@/components/ui/no-match';
import { Pagination } from '@/components/ui/pagination';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useApiError } from '@/lib/api-error';
import { useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useServerList } from '@/lib/server-list';
import { useIsWide } from '@/lib/use-phone';
import { cn } from '@/lib/utils';
import { CustomerDetails, STORE_CUSTOMERS_KEY } from './customer-details';
import { KIND_ICON, KindMark } from './kind-mark';

const KINDS = {
  all: { api: null, icon: Users },
  google: { api: 'GOOGLE', icon: GoogleLogo },
  apple: { api: 'APPLE', icon: AppleLogo },
  guest: { api: 'GUEST', icon: Phone },
} as const satisfies Record<string, { api: ShopCustomerKind | null; icon: typeof Users }>;
type Kind = keyof typeof KINDS;
const KIND_KEYS = Object.keys(KINDS) as Kind[];
const isKind = (v: string): v is Kind => Object.hasOwn(KINDS, v);

/** Two lines on a phone; one from 40rem of its own width, wherever the details leave it. */
const rowLayout =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 @min-[40rem]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_5rem_8rem] @min-[40rem]:gap-x-4';
const noSubscribe = () => () => {};

/**
 * Store customers (BUSINESS_LOGIC §24, owner 2026-12-31: "customers from store signed in from apple or google, or a guest
 * by phone"). The cards count each kind and choose it; the details sit beside the list, or in a window where there is no room.
 */
export function StoreCustomers() {
  const t = useTranslations('storeCustomers');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const wide = useIsWide();

  const list = useServerList<ShopCustomer>({
    queryKey: STORE_CUSTOMERS_KEY,
    path: '/shop/customers',
    filters: {
      kind: { param: 'kind', toApi: (v) => (isKind(v) ? KINDS[v].api : null) },
      ordered: 'ordered',
    },
    defaults: { kind: 'all' },
  });
  const kind: Kind = isKind(list.get('kind')) ? (list.get('kind') as Kind) : 'all';
  const counts = (list.meta as { counts?: Record<Kind, number> } | undefined)?.counts;

  // `?person=<id>` — the link from an order — opens them; closing forgets it and keeps the list as it was.
  const [chosen, setChosen] = useState<string | null>(() => searchParams.get('person'));
  const choose = (id: string | null) => {
    if (searchParams.get('person')) {
      const rest = new URLSearchParams(searchParams.toString());
      rest.delete('person');
      const qs = rest.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
    setChosen(id);
  };
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  // Beside the list there is always someone: the first, until another is pressed or the one pressed is filtered away.
  const fromLink = !!chosen && chosen === searchParams.get('person');
  const listed = list.rows.some((c) => c.id === chosen);
  const shown = wide ? (listed || fromLink ? chosen : (list.rows[0]?.id ?? null)) : chosen;
  const row = list.rows.find((c) => c.id === shown);
  const nothingYet = !list.isLoading && !list.error && list.total === 0 && !list.filtered;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PhoneCluster className="space-y-5">
        <h1 className="apex-heading text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{t('title')}</h1>
        <div role="group" className="grid auto-rows-fr grid-cols-2 gap-3 lg:grid-cols-4" aria-label={t('summary')}>
          {KIND_KEYS.map((key) => {
            const active = kind === key;
            const Icon = KINDS[key].icon;
            return (
              <button
                type="button"
                key={key}
                data-testid={`store-customers-${key}`}
                aria-pressed={active}
                onClick={() => list.set('kind', active ? 'all' : key)}
                className={cn(
                  'relative flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border bg-card p-4 text-start max-sm:gap-2.5 max-sm:p-3 shadow-sm transition-colors',
                  active ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-primary/50 hover:bg-muted/30',
                )}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                  <Icon className="size-5" />
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-display text-2xl font-extrabold leading-none text-card-foreground">
                    {list.isLoading && !counts ? <Skeleton className="h-6 w-8" /> : counts ? formatNumber(counts[key]) : '—'}
                  </span>
                  <span className="text-sm font-semibold leading-5 text-muted-foreground">{t(`card.${key}`)}</span>
                </span>
                {active && <CheckCircle className="absolute end-2.5 top-2.5 size-4 text-primary" />}
              </button>
            );
          })}
        </div>
      </PhoneCluster>
      <PhoneSheet className="space-y-5">
        <ListToolbar
          {...list.toolbar}
          search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
          sort={listSort(list, {
            recent: t('sort.recent'),
            spent: t('sort.spent'),
            orders: t('sort.orders'),
            name: t('sort.name'),
          })}
          filters={
            <>
              <FilterGroup label={t('how')}>
                <FilterChoices
                  label={t('how')}
                  testId="store-customers-kind-filter"
                  value={kind}
                  onChange={(v) => list.set('kind', v)}
                  options={KIND_KEYS.map((k) => ({ value: k, label: t(`card.${k}`) }))}
                />
              </FilterGroup>
              <FilterGroup label={t('ordered')}>
                <FilterChoices
                  label={t('ordered')}
                  testId="store-customers-ordered-filter"
                  value={list.get('ordered')}
                  onChange={(v) => list.set('ordered', v)}
                  options={[
                    { value: '', label: tc('any') },
                    { value: 'yes', label: t('orderedYes') },
                    { value: 'no', label: t('orderedNo') },
                  ]}
                />
              </FilterGroup>
            </>
          }
          after={
            list.error && (
              <p role="alert" className="text-sm text-destructive">
                {apiError(list.error, tc('error'))}
              </p>
            )
          }
        />
        {list.isLoading && <LoadingStatus />}

        {nothingYet ? (
          <div className="rounded-[10px] border border-border bg-card">
            <EmptyState icon={Users} title={t('noneYet')} description={t('noneYetHint')} />
          </div>
        ) : (
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
            <div className="min-w-0 space-y-5">
              <div className="@container" data-testid="store-customers-table" aria-busy={list.isLoading || list.reloading}>
                {list.isLoading ? (
                  <SkeletonGroup
                    testId="store-customers-skeleton"
                    className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
                  >
                    {repeat(list.pageSize, (i) => (
                      <div key={i} className={cn(rowLayout, 'py-3.5')}>
                        <div className="flex items-center gap-3">
                          <Skeleton className="size-10 shrink-0 rounded-lg" />
                          <div>
                            <SkeletonText className="w-28" />
                            <SkeletonText size="xs" className="w-36" />
                          </div>
                        </div>
                        <Skeleton className="hidden h-6 w-20 rounded-full @min-[40rem]:block" />
                        <div className="hidden @min-[40rem]:block">
                          <SkeletonText className="w-14" />
                        </div>
                        <div className="justify-self-end">
                          <SkeletonText className="w-20" />
                          <SkeletonText size="xs" className="w-16" />
                        </div>
                      </div>
                    ))}
                  </SkeletonGroup>
                ) : list.rows.length === 0 ? (
                  !list.error && <NoMatch filtered={list.filtered} onClear={list.clear} />
                ) : (
                  <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                    {list.rows.map((c) => {
                      const Icon = KIND_ICON[c.kind];
                      const name = c.name ?? t('noName');
                      const reach = c.kind === 'GUEST' ? c.phone : (c.signInEmail ?? c.phone);
                      const orders = t('orders', { count: c.orders, n: formatNumber(c.orders) });
                      const on = wide && c.id === shown;
                      return (
                        <li key={c.id}>
                          <button
                            type="button"
                            data-testid="store-customer-row"
                            data-kind={c.kind}
                            aria-label={t('open', { name })}
                            aria-describedby={`store-customer-${c.id}`}
                            aria-current={on || undefined}
                            onClick={() => choose(c.id)}
                            className={cn(
                              rowLayout,
                              'w-full cursor-pointer py-3.5 text-start text-sm text-card-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                              on ? 'bg-primary/8' : 'hover:bg-muted/40',
                            )}
                          >
                            <span id={`store-customer-${c.id}`} className="sr-only">
                              {t(`kindTitle.${c.kind}`)} · {c.orders > 0 ? orders : t('noOrder')}
                              {c.orders > 0 && (
                                <>
                                  {' '}
                                  · {t('spent')} <Money value={c.spentEgp} />
                                </>
                              )}
                            </span>
                            <span className="flex min-w-0 items-center gap-3">
                              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
                                <Icon className="size-5" />
                              </span>
                              <span className="min-w-0">
                                <LatinText truncate className={cn('block font-bold', !c.name && 'text-muted-foreground')}>
                                  {name}
                                </LatinText>
                                {reach && (
                                  <LatinText dir="ltr" truncate className="block max-w-full text-xs tabular-nums text-muted-foreground">
                                    {reach}
                                  </LatinText>
                                )}
                              </span>
                            </span>
                            <span className="col-span-2 row-start-2 flex flex-wrap items-center gap-1.5 ps-[3.25rem] @min-[40rem]:col-auto @min-[40rem]:row-auto @min-[40rem]:ps-0">
                              <KindMark kind={c.kind} />
                              {c.alsoGuest && <KindMark kind="GUEST" />}
                              <span className="text-xs text-muted-foreground @min-[40rem]:hidden">{c.orders > 0 && orders}</span>
                            </span>
                            <span className="hidden text-muted-foreground @min-[40rem]:block">{c.orders > 0 && orders}</span>
                            <span className="col-start-2 row-start-1 text-end @min-[40rem]:col-auto @min-[40rem]:row-auto">
                              {c.orders > 0 ? (
                                <Money
                                  value={c.spentEgp}
                                  className="block font-bold tabular-nums"
                                  currencyClassName="text-xs text-muted-foreground"
                                />
                              ) : (
                                <span className="block text-muted-foreground">{t('noOrder')}</span>
                              )}
                              {/* What "Latest first" goes by: their last order or their last sign-in. */}
                              <span className="text-xs text-muted-foreground" title={t('lastAt')}>
                                {formatDate(c.lastAt)}
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              {!list.isLoading && list.total > 0 && (
                <Pagination
                  page={list.page}
                  totalPages={list.totalPages}
                  onPageChange={list.setPage}
                  totalItems={list.total}
                  pageSize={list.pageSize}
                />
              )}
            </div>
            {wide &&
              (shown ? (
                <CustomerDetails key={shown} id={shown} row={row} />
              ) : (
                list.isLoading && <Skeleton className="h-96 rounded-xl" />
              ))}
          </div>
        )}
        {/* Only once mounted: the server never draws a dialog (hydration). */}
        {!wide && shown && hydrated && (
          <CustomerDetails key={shown} id={shown} row={row} onClose={() => choose(null)} />
        )}
      </PhoneSheet>
    </div>
  );
}
