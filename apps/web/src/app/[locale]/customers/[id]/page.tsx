'use client';

import { LatinText } from '@/components/ui/latin-text';
import { useAllRecords } from '@/lib/list-all';
import { ListCapNotice } from '@/components/ui/list-cap-notice';
import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cachedListRow } from '@/lib/server-list';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api } from '../../../../lib/api';
import { useDateFormat } from '../../../../lib/dates';
import { useCodeLabel } from '../../../../lib/labels';
import { Money } from '../../../../components/ui/money';
import { EmptyState } from '../../../../components/ui/empty-state';
import {
  RecordPaymentDialog,
  oldestFirst,
} from '../../../../components/payments/RecordPaymentDialog';
import {
  Wallet, ShoppingCart, AlertTriangle, Plus, HandCoins,
} from '@/components/ui/icons';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { BackLink } from '../../../../components/ui/back-link';
import { CustomerStatement } from '../../../../components/customers/customer-statement';
import { ContractsList } from '@/components/payments/contracts-list';
import { OrderTotal } from '@/components/sales/value-now';
import { useCustomerBranches } from '@/lib/customer-branches';
import {
  BranchesCard,
  BranchesCardSkeleton,
  NO_BRANCH,
  type BranchFilter,
} from '@/components/customers/customer-branches';

type AccountTab = 'orders' | 'payments' | 'contracts' | 'statement' | 'branches';

interface SaleOrder {
  id: string;
  orderNo: string;
  status: string;
  total: number | string;
  valueNowEgp?: string;
  outstanding: number | string;
  currency: string;
  createdAt: string;
  orderedAt?: string;
  branchId?: string | null;
  branch?: { id: string; name: string } | null;
}

interface PaymentRecord {
  id: string;
  amount: number | string;
  currency: string;
  method: string;
  status: string;
  receivedOn: string;
  reference?: string | null;
  allocations?: { amount: number | string }[];
}

const num = (v: unknown) => Number(v ?? 0);

const ORDER_STATUS_COLORS: Record<string, string> = {
  DRAFT: 'bg-muted text-muted-foreground',
  CONFIRMED: 'bg-info/12 text-info',
  PARTIALLY_PAID: 'bg-warning/15 text-warning',
  PAID: 'bg-success/12 text-success',
  CANCELLED: 'bg-destructive/12 text-destructive',
  RETURNED: 'bg-stock/14 text-stock',
  SAMPLES: 'bg-warning/15 text-warning',
  SAMPLES_RETURNED: 'bg-muted text-muted-foreground',
  SAMPLES_WRITTEN_OFF: 'bg-destructive/12 text-destructive',
  SAMPLES_BOUGHT: 'bg-muted text-muted-foreground',
};

const ORDER_TOP_RULE: Record<string, string> = {
  DRAFT: 'border-t-border',
  CONFIRMED: 'border-t-chip-info',
  PARTIALLY_PAID: 'border-t-chip-warning',
  PAID: 'border-t-chip-success',
  CANCELLED: 'border-t-chip-destructive',
  RETURNED: 'border-t-chip-stock',
  SAMPLES: 'border-t-chip-stock',
};

const METHOD_COLORS: Record<string, string> = {
  CASH: 'bg-success/10 text-success',
  BANK_TRANSFER: 'bg-info/10 text-info',
  INSTAPAY: 'bg-info/10 text-info',
  MOBILE_WALLET: 'bg-info/10 text-info',
  CHEQUE: 'bg-stock/12 text-stock',
};

const PAYMENT_STATUS_COLORS: Record<string, string> = {
  RECORDED: 'bg-success/12 text-success',
  REVERSED: 'bg-warning/15 text-warning',
};

function customerInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  if (/[\u0600-\u06FF]/.test(trimmed)) {
    const words = trimmed.split(/\s+/).filter((w) => w.length > 1);
    return (words[0] ?? trimmed)[0] ?? '?';
  }
  const words = trimmed.replace(/[—\-–&.]/g, ' ').split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || trimmed[0].toUpperCase();
}

const SECTION_SKELETON_ROWS = 4;

export default function CustomerPage() {
  const t = useTranslations('customers');
  const tp = useTranslations('payments');
  const ts = useTranslations('sales');
  const tk = useTranslations('contracts');
  const tc = useTranslations('common');
  const tb = useTranslations('branches');
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { id, locale } = useParams<{ id: string; locale: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<AccountTab>('orders');
  const [showPay, setShowPay] = useState(false);
  const [branchFilter, setBranchFilter] = useState<BranchFilter>(null);
  const branchData = useCustomerBranches(id);
  const hasBranches = branchData.branches.length > 0;
  const filteredBranch = branchData.branches.find((b) => b.id === branchFilter);

  const { data: customer, isLoading } = useQuery<any>({
    queryKey: ['customer', id],
    queryFn: () => api.get(`/customers/${id}`).then((r) => r.data.data ?? r.data),
  });

  const { items: orders, capped: ordersCapped, isLoading: ordersLoading } = useAllRecords<SaleOrder>(
    ['sales', id],
    '/sales/orders',
    { customerId: id },
  );
  const { items: payments, capped: paymentsCapped, isLoading: paymentsLoading } = useAllRecords<PaymentRecord>(
    ['payments', id],
    '/payments',
    { customerId: id },
  );
  const { items: plans, isLoading: plansLoading } = useAllRecords(['paymentPlans', id], '/payment-plans', {
    customerId: id,
  });

  const allOrders = useMemo(() => (Array.isArray(orders) ? orders : []), [orders]);
  const orderList =
    branchFilter === null
      ? allOrders
      : allOrders.filter((o) => (o.branchId ?? NO_BRANCH) === branchFilter);
  const paymentList = Array.isArray(payments) ? payments : [];
  const planList = Array.isArray(plans) ? plans : [];
  const plan = planList.find((p) => p.status === 'ACTIVE');

  const openOrders = useMemo(() => oldestFirst(allOrders), [allOrders]);
  const totalOwed = openOrders.reduce((s, o) => s + num(o.outstanding), 0);
  const displayedOwed =
    branchFilter === null
      ? totalOwed
      : branchFilter === NO_BRANCH
        ? num(branchData.noBranchOwed)
        : num(filteredBranch?.owed ?? 0);
  const owedSub =
    branchFilter === null
      ? hasBranches
        ? tb('acrossBranches', { count: branchData.branches.length })
        : undefined
      : branchFilter === NO_BRANCH
        ? tb('noBranch')
        : filteredBranch?.name;

  const recordedPayments = paymentList.filter((p) => p.status === 'RECORDED');
  const paid = recordedPayments.reduce((s, p) => s + num(p.amount), 0);

  const outstandingOf = (o: SaleOrder) =>
    o.status === 'DRAFT' ? (
      <span className="text-sm text-muted-foreground" data-testid="outstanding">
        — <span className="text-xs">({ts('notConfirmed')})</span>
      </span>
    ) : (
      <span
        data-testid="outstanding"
        className={`text-sm font-semibold ${num(o.outstanding) > 0 ? 'text-destructive' : 'text-success'}`}
      >
        <Money value={num(o.outstanding)} currency={o.currency} />
      </span>
    );

  const unappliedOf = (p: PaymentRecord) =>
    num(p.amount) - (p.allocations ?? []).reduce((s, a) => s + num(a.amount), 0);
  const totalUnapplied = recordedPayments.reduce((s, p) => s + Math.max(0, unappliedOf(p)), 0);

  const isWalkIn = Boolean(
    (customer ?? cachedListRow<{ id: string; isWalkIn?: boolean }>(queryClient, 'customers', id))?.isWalkIn,
  );

  const tabs: { key: AccountTab; label: string; count?: number }[] = [
    { key: 'orders', label: ts('title'), count: orderList.length },
    { key: 'payments', label: tp('title'), count: paymentList.length },
    { key: 'contracts', label: tk('title'), count: planList.length },
    { key: 'statement', label: t('statement.title') },
    ...(!isWalkIn ? [{ key: 'branches' as const, label: tb('title'), count: branchData.branches.length }] : []),
  ];

  if (!isLoading && !customer) {
    return (
      <div className="rounded-xl border border-border bg-card">
        <EmptyState
          title={t('notFoundTitle')}
          description={t('notFoundHint')}
          action={{ label: t('backToCustomers'), href: '/customers' }}
        />
      </div>
    );
  }

  const avatarTone = customer?.type === 'B2C' ? 'bg-success/12 text-success' : 'bg-info/12 text-info';

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <BackLink onClick={() => router.push(`/${locale}/customers`)} />
      </div>

      {(isLoading || ordersLoading || paymentsLoading || plansLoading) && <LoadingStatus />}

      {/* Option B: Fixed Account Header Card */}
      {isLoading ? (
        <CustomerHeaderSkeleton />
      ) : (
        <section className="rounded-xl border border-border bg-card p-5 print:hidden">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3.5">
              <span
                aria-hidden="true"
                className={`flex size-12 shrink-0 items-center justify-center rounded-xl text-lg font-extrabold ${avatarTone}`}
              >
                {customerInitials(customer.displayName)}
              </span>
              <div className="min-w-0">
                <h1 className="break-words text-xl font-bold text-foreground sm:text-2xl">
                  {customer.displayName}
                </h1>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                  <span>{codeLabel('customerType', customer.type)}</span>
                  {customer.phone && (
                    <>
                      <span>·</span>
                      <LatinText dir="ltr">{customer.phone}</LatinText>
                    </>
                  )}
                  {customer.email && (
                    <>
                      <span>·</span>
                      <LatinText truncate>{customer.email}</LatinText>
                    </>
                  )}
                </p>
                {(hasBranches || plan?.isOverdue) && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {hasBranches && (
                      <span
                        data-testid="owner-tag"
                        className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary"
                      >
                        {tb('ownerTag', { count: branchData.branches.length })}
                      </span>
                    )}
                    {plan?.isOverdue && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-destructive/12 px-2.5 py-0.5 text-xs font-semibold text-destructive">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {tk('overdue')} · <Money value={num(plan.overdueEgp)} />
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowPay(true)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 sm:min-h-0"
              >
                <Wallet className="h-4 w-4" /> {tp('create')}
              </button>
              <button
                type="button"
                onClick={() => router.push(`/${locale}/sales?new=1&customer=${id}`)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted sm:min-h-0"
              >
                <Plus className="h-4 w-4" /> {ts('create')}
              </button>
            </div>
          </div>

          {/* 3 S&F Apex Telemetry Stat Cards */}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {ordersLoading ? (
              <TileSkeleton label={t('balance')} />
            ) : (
              <StatTile
                testId="customer-balance"
                label={t('balance')}
                value={<Money value={displayedOwed} currency={customer.currency ?? 'EGP'} />}
                sub={owedSub}
                icon={HandCoins}
                tone={displayedOwed > 0 ? 'info' : 'success'}
              />
            )}
            {paymentsLoading ? (
              <TileSkeleton label={tp('title')} />
            ) : (
              <StatTile
                label={tp('title')}
                value={<Money value={paid} currency={customer.currency ?? 'EGP'} />}
                sub={String(recordedPayments.length)}
                icon={Wallet}
                tone="success"
              />
            )}
            {ordersLoading ? (
              <TileSkeleton label={ts('title')} />
            ) : (
              <StatTile
                label={ts('title')}
                value={String(orderList.length)}
                sub={
                  branchFilter === null
                    ? undefined
                    : branchFilter === NO_BRANCH
                      ? tb('noBranch')
                      : filteredBranch?.name
                }
                icon={ShoppingCart}
                tone="stock"
              />
            )}
          </div>

          {/* Branch switcher (narrows every tab at once) */}
          {hasBranches && (
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold text-muted-foreground">{tb('column')}</span>
              <BranchSwitcher
                branches={branchData.branches.map((b) => ({ id: b.id, name: b.name }))}
                withNone={allOrders.some((o) => !o.branchId)}
                selected={branchFilter}
                onSelect={setBranchFilter}
                allLabel={tb('allBranches')}
                noneLabel={tb('noBranch')}
              />
            </div>
          )}
        </section>
      )}

      {/* Underline Tab Bar */}
      <div
        role="tablist"
        aria-label={t('title')}
        className="scrollbar-clean flex gap-6 overflow-x-auto border-b border-border print:hidden"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`customer-tab-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 pb-3 pt-1 text-sm transition-colors ${
                active
                  ? 'border-primary font-bold text-foreground'
                  : 'border-transparent font-medium text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                    active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content: Sales */}
      {activeTab === 'orders' && (
        <div className="overflow-hidden rounded-xl border border-border bg-card print:hidden">
          <ListCapNotice capped={ordersCapped} count={allOrders.length} />
          {!ordersLoading && orderList.length === 0 ? (
            <EmptyState
              title={t('noOrders')}
              description={t('noOrdersHint')}
              action={{ label: ts('create'), onClick: () => router.push(`/${locale}/sales?new=1&customer=${id}`) }}
            />
          ) : (
            <>
              <div className="scrollbar-clean hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-3 text-start first:ps-5">{ts('orderNo')}</th>
                      <th className="whitespace-nowrap px-4 py-3 text-start">{ts('date')}</th>
                      {hasBranches && <th className="whitespace-nowrap px-4 py-3 text-start">{tb('column')}</th>}
                      <th className="whitespace-nowrap px-4 py-3 text-start">{tc('status')}</th>
                      <th className="whitespace-nowrap px-4 py-3 text-end">{ts('total')}</th>
                      <th className="whitespace-nowrap px-4 py-3 text-end last:pe-5">{ts('outstanding')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {ordersLoading
                      ? repeat(SECTION_SKELETON_ROWS, (i) => (
                          <tr key={i} data-testid="skeleton-row">
                            <td className="px-4 py-3.5 first:ps-5"><SkeletonText className="w-28" /></td>
                            <td className="px-4 py-3.5"><SkeletonText size="xs" className="w-20" /></td>
                            {hasBranches && (
                              <td className="px-4 py-3.5"><Skeleton className="h-5 w-20 rounded-md" /></td>
                            )}
                            <td className="px-4 py-3.5"><Skeleton className="h-5 w-24 rounded-full" /></td>
                            <td className="px-4 py-3.5"><SkeletonText className="w-24" lineClassName="justify-end" /></td>
                            <td className="px-4 py-3.5 last:pe-5"><SkeletonText className="w-24" lineClassName="justify-end" /></td>
                          </tr>
                        ))
                      : orderList.map((o) => (
                          <tr
                            key={o.id}
                            data-testid="customer-order-row"
                            onClick={() => router.push(`/${locale}/sales?order=${o.id}`)}
                            className="cursor-pointer transition-colors hover:bg-muted/40"
                          >
                            <td className="whitespace-nowrap px-4 py-3.5 first:ps-5">
                              <bdi dir="ltr" className="font-mono text-xs font-semibold text-primary">
                                {o.orderNo}
                              </bdi>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5 text-xs text-muted-foreground tabular-nums">
                              {formatDate(o.orderedAt ?? o.createdAt)}
                            </td>
                            {hasBranches && (
                              <td data-testid="order-branch" className="px-4 py-3.5">
                                {o.branch ? (
                                  <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                                    <LatinText>{o.branch.name}</LatinText>
                                  </span>
                                ) : (
                                  <span className="text-xs text-muted-foreground">{tb('noBranch')}</span>
                                )}
                              </td>
                            )}
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                  ORDER_STATUS_COLORS[o.status] ?? 'bg-muted text-muted-foreground'
                                }`}
                              >
                                {codeLabel('orderStatus', o.status)}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5 text-end font-semibold text-foreground tabular-nums">
                              <OrderTotal total={o.total} valueNow={o.valueNowEgp} currency={o.currency} />
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5 text-end tabular-nums last:pe-5">
                              {outstandingOf(o)}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                  {!ordersLoading && orderList.length > 0 && (
                    <tfoot className="border-t border-border bg-muted/35 font-semibold text-foreground">
                      <tr>
                        <td colSpan={hasBranches ? 5 : 4} className="px-4 py-3 text-xs text-muted-foreground first:ps-5">
                          {ts('title')} ({orderList.length})
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-end tabular-nums last:pe-5">
                          <Money
                            value={displayedOwed}
                            currency={customer?.currency ?? 'EGP'}
                            className={displayedOwed > 0 ? 'text-destructive' : 'text-success'}
                          />
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              <ul className="space-y-2.5 p-3 md:hidden" aria-busy={ordersLoading}>
                {ordersLoading
                  ? repeat(SECTION_SKELETON_ROWS, (i) => <PhoneCardSkeleton key={i} />)
                  : orderList.map((o) => (
                      <PhoneCard
                        key={o.id}
                        testId="customer-order-card"
                        topRule={ORDER_TOP_RULE[o.status] ?? 'border-t-border'}
                        onClick={() => router.push(`/${locale}/sales?order=${o.id}`)}
                        topStart={
                          <bdi dir="ltr" className="font-mono text-xs font-semibold text-primary">
                            {o.orderNo}
                          </bdi>
                        }
                        topEnd={
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              ORDER_STATUS_COLORS[o.status] ?? 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {codeLabel('orderStatus', o.status)}
                          </span>
                        }
                        midStart={
                          <span className="text-xs text-muted-foreground">
                            {formatDate(o.orderedAt ?? o.createdAt)}
                            {o.branch && (
                              <>
                                {' · '}
                                <LatinText>{o.branch.name}</LatinText>
                              </>
                            )}
                          </span>
                        }
                        midEnd={
                          <span className="text-sm font-semibold text-foreground">
                            <OrderTotal total={o.total} valueNow={o.valueNowEgp} currency={o.currency} />
                          </span>
                        }
                        bottomLabel={ts('outstanding')}
                        bottom={outstandingOf(o)}
                      />
                    ))}
              </ul>
            </>
          )}
        </div>
      )}

      {/* Tab Content: Payments */}
      {activeTab === 'payments' && (
        <div className="overflow-hidden rounded-xl border border-border bg-card print:hidden">
          <ListCapNotice capped={paymentsCapped} count={paymentList.length} />
          {!paymentsLoading && paymentList.length === 0 ? (
            <EmptyState
              title={t('noPayments')}
              description={t('noPaymentsHint')}
              action={{ label: tp('create'), onClick: () => setShowPay(true) }}
            />
          ) : (
            <>
              <div className="scrollbar-clean hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="whitespace-nowrap px-4 py-3 text-start first:ps-5">{tp('receivedOn')}</th>
                      <th className="whitespace-nowrap px-4 py-3 text-start">{tp('method')}</th>
                      <th className="whitespace-nowrap px-4 py-3 text-start">{tp('status')}</th>
                      <th className="whitespace-nowrap px-4 py-3 text-end">{tp('amount')}</th>
                      <th className="whitespace-nowrap px-4 py-3 text-end last:pe-5">{t('unappliedColumn')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paymentsLoading
                      ? repeat(SECTION_SKELETON_ROWS, (i) => (
                          <tr key={i} data-testid="skeleton-row">
                            <td className="px-4 py-3.5 first:ps-5"><SkeletonText size="xs" className="w-20" /></td>
                            <td className="px-4 py-3.5"><Skeleton className="h-5 w-28 rounded-md" /></td>
                            <td className="px-4 py-3.5"><Skeleton className="h-5 w-20 rounded-full" /></td>
                            <td className="px-4 py-3.5"><SkeletonText className="w-24" lineClassName="justify-end" /></td>
                            <td className="px-4 py-3.5 last:pe-5"><SkeletonText className="w-20" lineClassName="justify-end" /></td>
                          </tr>
                        ))
                      : paymentList.map((p) => {
                          const credit = unappliedOf(p);
                          return (
                            <tr
                              key={p.id}
                              data-testid="customer-payment-row"
                              className="transition-colors hover:bg-muted/40"
                            >
                              <td className="whitespace-nowrap px-4 py-3.5 text-xs text-muted-foreground tabular-nums first:ps-5">
                                {formatDate(p.receivedOn)}
                              </td>
                              <td className="px-4 py-3.5">
                                <span
                                  className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${
                                    METHOD_COLORS[p.method] ?? 'bg-muted text-foreground'
                                  }`}
                                >
                                  {codeLabel('paymentMethod', p.method)}
                                </span>
                                {p.reference && (
                                  <bdi dir="ltr" className="ms-2 font-mono text-xs text-muted-foreground">
                                    {p.reference}
                                  </bdi>
                                )}
                              </td>
                              <td className="px-4 py-3.5">
                                <span
                                  className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                    PAYMENT_STATUS_COLORS[p.status] ?? 'bg-muted text-muted-foreground'
                                  }`}
                                >
                                  {codeLabel('paymentStatus', p.status)}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-end tabular-nums">
                                <Money
                                  value={num(p.amount)}
                                  currency={p.currency}
                                  className={`font-semibold ${
                                    p.status === 'REVERSED' ? 'text-muted-foreground line-through' : 'text-foreground'
                                  }`}
                                />
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-end tabular-nums last:pe-5">
                                {credit > 0 ? (
                                  <span className="inline-flex items-center rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning">
                                    <Money value={credit} currency={p.currency} />
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                  </tbody>
                  {!paymentsLoading && paymentList.length > 0 && (
                    <tfoot className="border-t border-border bg-muted/35 font-semibold text-foreground">
                      <tr>
                        <td colSpan={3} className="px-4 py-3 text-xs text-muted-foreground first:ps-5">
                          {tp('title')} ({recordedPayments.length})
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-end text-success tabular-nums">
                          <Money value={paid} currency={customer?.currency ?? 'EGP'} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-end tabular-nums last:pe-5">
                          {totalUnapplied > 0 ? (
                            <Money value={totalUnapplied} currency={customer?.currency ?? 'EGP'} className="text-warning" />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              <ul className="space-y-2.5 p-3 md:hidden" aria-busy={paymentsLoading}>
                {paymentsLoading
                  ? repeat(SECTION_SKELETON_ROWS, (i) => <PhoneCardSkeleton key={i} />)
                  : paymentList.map((p) => {
                      const credit = unappliedOf(p);
                      return (
                        <PhoneCard
                          key={p.id}
                          testId="customer-payment-card"
                          topRule={p.status === 'REVERSED' ? 'border-t-chip-warning' : 'border-t-chip-success'}
                          topStart={
                            <span className="text-sm font-semibold text-foreground">
                              {codeLabel('paymentMethod', p.method)}
                            </span>
                          }
                          topEnd={
                            <span
                              className={`text-sm font-semibold ${
                                p.status === 'REVERSED' ? 'text-muted-foreground line-through' : 'text-foreground'
                              }`}
                            >
                              <Money value={num(p.amount)} currency={p.currency} />
                            </span>
                          }
                          midStart={
                            <span className="text-xs text-muted-foreground">{formatDate(p.receivedOn)}</span>
                          }
                          midEnd={
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                PAYMENT_STATUS_COLORS[p.status] ?? 'bg-muted text-muted-foreground'
                              }`}
                            >
                              {codeLabel('paymentStatus', p.status)}
                            </span>
                          }
                          bottomLabel={credit > 0 ? t('unappliedColumn') : undefined}
                          bottom={
                            credit > 0 ? (
                              <span className="text-sm font-semibold text-warning">
                                <Money value={credit} currency={p.currency} />
                              </span>
                            ) : undefined
                          }
                        />
                      );
                    })}
              </ul>
            </>
          )}
        </div>
      )}

      {/* Tab Content: Contracts */}
      {activeTab === 'contracts' && (
        <div data-testid="customer-contracts" className="print:hidden">
          <ContractsList customerId={id} variant="cards" />
        </div>
      )}

      {/* Tab Content: Statement */}
      <div className={activeTab === 'statement' ? 'block' : 'hidden print:block'}>
        <CustomerStatement
          customerId={id}
          customerName={customer?.displayName ?? ''}
          branch={branchFilter}
          branchName={branchFilter === NO_BRANCH ? tb('noBranch') : filteredBranch?.name}
          showBranches={hasBranches && branchFilter === null}
        />
      </div>

      {/* Tab Content: Branches */}
      {activeTab === 'branches' && !isWalkIn && (
        customer && !branchData.isLoading ? (
          <BranchesCard customerId={id} data={branchData} selected={branchFilter} onSelect={setBranchFilter} />
        ) : (
          <BranchesCardSkeleton />
        )
      )}

      {customer && (
        <RecordPaymentDialog
          open={showPay}
          onClose={() => setShowPay(false)}
          customer={{ id, displayName: customer.displayName, currency: customer.currency }}
          branches={hasBranches ? branchData.branches : undefined}
        />
      )}
    </div>
  );
}

// ─── Components & Skeletons ───────────────────────────────────────────

function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  tone,
  testId,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: 'info' | 'success' | 'stock';
  testId?: string;
}) {
  const styles = {
    info: { rule: 'border-t-chip-info', iconBg: 'bg-info/12 text-info', valueText: 'text-info' },
    success: { rule: 'border-t-chip-success', iconBg: 'bg-success/12 text-success', valueText: 'text-success' },
    stock: { rule: 'border-t-chip-stock', iconBg: 'bg-stock/12 text-stock', valueText: 'text-foreground' },
  }[tone];

  return (
    <div
      data-testid={testId}
      className={`relative min-w-0 rounded-xl border border-t-[3px] border-border bg-card p-4 ${styles.rule}`}
    >
      <span
        aria-hidden="true"
        className={`absolute end-3 top-3 inline-flex size-9 items-center justify-center rounded-full ${styles.iconBg}`}
      >
        <Icon className="h-4.5 w-4.5" />
      </span>
      <p className="truncate pe-11 text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className={`mt-2 truncate text-2xl font-extrabold tracking-tight ${styles.valueText}`}>{value}</div>
      {sub && <p className="mt-1 truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function CustomerHeaderSkeleton() {
  return (
    <SkeletonGroup className="rounded-xl border border-border bg-card p-5 print:hidden">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <Skeleton className="size-12 shrink-0 rounded-xl" />
          <div className="space-y-1.5">
            <SkeletonText size="base" lineClassName="sm:h-7" className="w-56" />
            <SkeletonText className="w-44" />
          </div>
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-11 w-36 rounded-lg sm:h-9" />
          <Skeleton className="h-11 w-32 rounded-lg sm:h-9" />
        </div>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {repeat(3, (i) => (
          <div key={i} className="rounded-xl border border-t-[3px] border-border border-t-border bg-card p-4">
            <SkeletonText size="xs" className="w-24" />
            <Skeleton className="mt-2 h-8 w-32 rounded" />
            {i === 1 && <SkeletonText size="xs" className="w-24" lineClassName="mt-1" />}
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

function TileSkeleton({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-t-[3px] border-border border-t-border bg-card p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      <SkeletonGroup>
        <Skeleton className="mt-2 h-7 w-32 rounded" />
      </SkeletonGroup>
    </div>
  );
}

function BranchSwitcher({
  branches,
  withNone,
  selected,
  onSelect,
  allLabel,
  noneLabel,
}: {
  branches: { id: string; name: string }[];
  withNone: boolean;
  selected: BranchFilter;
  onSelect: (filter: BranchFilter) => void;
  allLabel: string;
  noneLabel: string;
}) {
  const chip = (value: BranchFilter, label: string) => (
    <button
      key={value ?? 'all'}
      type="button"
      aria-pressed={selected === value}
      data-testid="branch-chip"
      onClick={() => onSelect(value)}
      className={`min-h-9 cursor-pointer rounded-md px-3 py-1 text-xs transition-colors sm:min-h-0 ${
        selected === value
          ? 'bg-muted font-semibold text-foreground'
          : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      <LatinText>{label}</LatinText>
    </button>
  );
  return (
    <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-background/60 p-1 print:hidden">
      {chip(null, allLabel)}
      {branches.map((b) => chip(b.id, b.name))}
      {withNone && chip(NO_BRANCH, noneLabel)}
    </div>
  );
}

function PhoneCard({
  testId,
  topRule = 'border-t-border',
  onClick,
  topStart,
  topEnd,
  midStart,
  midEnd,
  bottomLabel,
  bottom,
}: {
  testId: string;
  topRule?: string;
  onClick?: () => void;
  topStart: React.ReactNode;
  topEnd: React.ReactNode;
  midStart: React.ReactNode;
  midEnd: React.ReactNode;
  bottomLabel?: string;
  bottom?: React.ReactNode;
}) {
  return (
    <li
      data-testid={testId}
      onClick={onClick}
      className={`rounded-xl border border-t-[3px] border-border bg-card p-3.5 ${topRule} ${
        onClick ? 'cursor-pointer hover:border-primary/45' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate">{topStart}</span>
        <span className="shrink-0">{topEnd}</span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <span className="min-w-0">{midStart}</span>
        <span className="shrink-0 whitespace-nowrap tabular-nums">{midEnd}</span>
      </div>
      {bottomLabel && (
        <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-border pt-2">
          <span className="text-xs text-muted-foreground">{bottomLabel}</span>
          <span className="whitespace-nowrap tabular-nums">{bottom}</span>
        </div>
      )}
    </li>
  );
}

function PhoneCardSkeleton() {
  return (
    <li data-testid="skeleton-row" className="rounded-xl border border-t-[3px] border-border border-t-border bg-card p-3.5">
      <SkeletonGroup>
        <div className="flex justify-between">
          <SkeletonText size="base" className="w-28" />
          <SkeletonText size="base" className="w-16" />
        </div>
        <div className="mt-1.5 flex justify-between">
          <SkeletonText size="base" className="w-20" />
          <SkeletonText size="base" className="w-24" />
        </div>
        <div className="mt-2.5 flex justify-between border-t border-border pt-2">
          <SkeletonText size="base" className="w-16" />
          <SkeletonText size="base" className="w-24" />
        </div>
      </SkeletonGroup>
    </li>
  );
}
