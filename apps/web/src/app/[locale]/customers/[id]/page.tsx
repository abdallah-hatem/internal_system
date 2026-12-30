'use client';

import { initials } from '@/lib/initials';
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
import { Wallet, AlertTriangle, HandCoins, Plus } from '@/components/ui/icons';
import { FigureStrip, type StripFigure } from '@/components/ui/figure-strip';
import { CustomerMoney } from '@/components/customers/customer-balance';
import { DownPaymentDialog } from '@/components/customers/down-payment-dialog';
import { toCents, useCustomerBalance, useMoneyText } from '@/lib/customer-balance';
import { EffectBar } from '@/components/ui/form-parts';
import { cn } from '@/lib/utils';
import { oneOf, useListAddress } from '@/lib/list-address';
import { useNumberFormat } from '@/lib/numbers';
import { paidShare } from '@/components/customers/paid-share';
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

const ACCOUNT_TABS = ['orders', 'payments', 'contracts', 'statement', 'branches'] as const;
type AccountTab = (typeof ACCOUNT_TABS)[number];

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
  /** Still his balance out of this payment, the server's figure (§7c). */
  left?: string;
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

const SECTION_SKELETON_ROWS = 4;

const PANEL = 'overflow-hidden rounded-xl border border-border bg-card print:hidden';
const TABLE_HEAD = 'border-b border-border text-[13px] font-semibold text-muted-foreground';
const TABLE_FOOT = 'border-t-2 border-foreground font-bold text-foreground';
const PHONE_ROWS = 'divide-y divide-border px-4 md:hidden';

export default function CustomerPage() {
  const t = useTranslations('customers');
  const tp = useTranslations('payments');
  const ts = useTranslations('sales');
  const tk = useTranslations('contracts');
  const tc = useTranslations('common');
  const tb = useTranslations('branches');
  const tm = useTranslations('customerBalance');
  const moneyText = useMoneyText();
  const codeLabel = useCodeLabel();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const { id, locale } = useParams<{ id: string; locale: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();

  // The open tab and the branch are in the address (owner 2026-12-30), as a cycle's tabs are.
  const address = useListAddress({
    filters: { tab: oneOf('tab', ACCOUNT_TABS), branch: 'branch' },
    defaults: { tab: 'orders' },
  });
  const [showPay, setShowPay] = useState(false);
  const [showDownPayment, setShowDownPayment] = useState(false);
  const branchData = useCustomerBranches(id);
  const hasBranches = branchData.branches.length > 0;
  const askedBranch = address.get('branch');
  const filteredBranch = branchData.branches.find((b) => b.id === askedBranch);
  // One this customer does not have (another's, removed since) narrows nothing: there would be no way to clear it.
  const knownBranch = branchData.isLoading || filteredBranch || (askedBranch === NO_BRANCH && hasBranches);
  const branchFilter: BranchFilter = (knownBranch && askedBranch) || null;
  const setBranchFilter = (branch: BranchFilter) => address.set('branch', branch);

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

  // Of every branch together: a payment is the customer's, not a branch's.
  const share = branchFilter === null && !ordersLoading && !ordersCapped ? paidShare(allOrders) : null;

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

  /** What a payment still has with us: what went on no order and was not given back. */
  const unappliedOf = (p: PaymentRecord) =>
    p.left !== undefined ? num(p.left) : num(p.amount) - (p.allocations ?? []).reduce((s, a) => s + num(a.amount), 0);
  const totalUnapplied = recordedPayments.reduce((s, p) => s + Math.max(0, unappliedOf(p)), 0);

  const isWalkIn = Boolean(
    (customer ?? cachedListRow<{ id: string; isWalkIn?: boolean }>(queryClient, 'customers', id))?.isWalkIn,
  );

  // His money with us (§7c, owner 2026-12-30). Everybody who walks in shares
  // one record, so it has none. It is the customer's, whatever branch is
  // chosen above the tabs.
  const hisMoney = useCustomerBalance(id, !!customer && !isWalkIn);
  const withUs = hisMoney.balance?.balance ?? customer?.creditBalance;
  const samplesUnits = num(hisMoney.balance?.samples?.units);
  const samplesCost = toCents(hisMoney.balance?.samples?.costEgp);
  const samplesOverBalance = samplesUnits > 0 && samplesCost > toCents(withUs);

  const owesFigure: StripFigure = {
    key: 'owes',
    testId: 'customer-balance',
    label: t('balance'),
    value: displayedOwed,
    currency: customer?.currency ?? 'EGP',
    tone: displayedOwed > 0 ? 'info' : 'good',
    sub: owedSub,
    // A branch asked for in the address has no figure until the branches are read.
    loading: ordersLoading || (branchFilter !== null && branchData.isLoading),
  };
  const figures: readonly [StripFigure, StripFigure, StripFigure] = isWalkIn
    ? [
        owesFigure,
        {
          key: 'paid',
          label: t('paid'),
          value: paid,
          currency: customer?.currency ?? 'EGP',
          tone: 'good',
          loading: paymentsLoading,
        },
        {
          key: 'orders',
          label: t('orders'),
          value: orderList.length,
          count: true,
          sub: branchFilter === null ? undefined : owedSub,
          loading: ordersLoading,
        },
      ]
    : [
        {
          key: 'withUs',
          testId: 'customer-credit',
          label: tm('withUs'),
          value: withUs,
          tone: toCents(withUs) > 0 ? 'good' : 'plain',
          loading: hisMoney.isLoading && withUs === undefined,
        },
        owesFigure,
        {
          // Left with him as samples: no price is agreed, so he owes nothing for them yet.
          key: 'samples',
          testId: 'customer-samples',
          label: tm('noPriceYet'),
          value: hisMoney.balance ? samplesUnits : null,
          count: true,
          unit: tm('pieces', { count: samplesUnits }),
          tone: samplesOverBalance ? 'warn' : 'plain',
          sub:
            samplesUnits > 0
              ? tm(samplesOverBalance ? 'costMore' : 'costUs', { amount: moneyText(samplesCost) })
              : undefined,
          loading: hisMoney.isLoading,
        },
      ];

  const tabs: { key: AccountTab; label: string; count?: number }[] = [
    { key: 'orders', label: t('orders'), count: orderList.length },
    { key: 'payments', label: tp('title'), count: paymentList.length },
    { key: 'contracts', label: tk('title'), count: planList.length },
    { key: 'statement', label: t('statement.title') },
    ...(!isWalkIn ? [{ key: 'branches' as const, label: tb('title'), count: branchData.branches.length }] : []),
  ];
  // Everybody who walks in shares one record, with no Branches tab to open.
  const askedTab = address.get('tab') as AccountTab;
  const activeTab = tabs.some((tab) => tab.key === askedTab) ? askedTab : 'orders';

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

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <BackLink onClick={() => router.push(`/${locale}/customers`)} />
      </div>

      {(isLoading || ordersLoading || paymentsLoading || plansLoading) && <LoadingStatus />}

      {isLoading ? (
        <CustomerHeaderSkeleton />
      ) : (
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 print:hidden">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3.5">
              <span
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 font-display text-xl font-extrabold text-primary"
              >
                {initials(customer.displayName)}
              </span>
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-foreground [overflow-wrap:anywhere] sm:text-2xl">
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

            <div className="flex flex-wrap gap-2 max-sm:w-full">
              <button
                type="button"
                onClick={() => router.push(`/${locale}/sales?new=1&customer=${id}`)}
                className={cn(HEADER_BUTTON, 'cursor-pointer border border-border bg-card text-foreground hover:bg-muted')}
              >
                <Plus className="h-4 w-4" /> {ts('create')}
              </button>
              {!isWalkIn && (
                <button
                  type="button"
                  data-testid="add-down-payment"
                  onClick={() => setShowDownPayment(true)}
                  className={cn(HEADER_BUTTON, 'cursor-pointer border border-border bg-card text-foreground hover:bg-muted')}
                >
                  <HandCoins className="h-4 w-4" /> {tm('add')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPay(true)}
                className={cn(HEADER_BUTTON, 'cursor-pointer bg-primary text-primary-foreground hover:bg-primary/90')}
              >
                <Wallet className="h-4 w-4" /> {tp('create')}
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <FigureStrip figures={figures} />
            {!isWalkIn && (
              <CustomerMoney
                customer={{ id, displayName: customer.displayName }}
                balance={hisMoney.balance}
                loading={hisMoney.isLoading && toCents(customer.creditBalance) > 0}
                failed={hisMoney.isError}
                onRetry={() => void hisMoney.refetch()}
              />
            )}
            {share !== null && (
              <div data-testid="customer-paid-share" className="space-y-2 [&>div]:h-3">
                <EffectBar parts={[{ value: share, tone: 'good' }]} total={100} />
                <p className="text-[13px] text-muted-foreground">
                  {t('paidShare', { pct: formatNumber(share, { maximumFractionDigits: 1 }) })}
                </p>
              </div>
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

      <div
        role="tablist"
        aria-label={t('title')}
        className="scrollbar-clean flex gap-1 overflow-x-auto border-b border-border print:hidden"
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
              onClick={() => address.set('tab', tab.key)}
              className={cn(
                'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 border-b-[3px] px-3 text-sm font-semibold whitespace-nowrap',
                active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
              {tab.count !== undefined && <span className="tabular-nums">{tab.count}</span>}
            </button>
          );
        })}
      </div>

      {/* Tab Content: Sales */}
      {activeTab === 'orders' && (
        <div className={PANEL}>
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
                  <thead className={TABLE_HEAD}>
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
                              <bdi dir="ltr" className="text-sm font-bold text-foreground">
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
                    <tfoot className={TABLE_FOOT}>
                      <tr>
                        <td colSpan={hasBranches ? 5 : 4} className="px-4 py-3 text-xs text-muted-foreground first:ps-5">
                          {t('orders')} ({orderList.length})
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
              <ul className={PHONE_ROWS} aria-busy={ordersLoading}>
                {ordersLoading
                  ? repeat(SECTION_SKELETON_ROWS, (i) => <PhoneCardSkeleton key={i} />)
                  : orderList.map((o) => (
                      <PhoneCard
                        key={o.id}
                        testId="customer-order-card"
                        onClick={() => router.push(`/${locale}/sales?order=${o.id}`)}
                        topStart={
                          <bdi dir="ltr" className="text-sm font-bold text-foreground">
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
        <div className={PANEL}>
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
                  <thead className={TABLE_HEAD}>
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
                    <tfoot className={TABLE_FOOT}>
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
              <ul className={PHONE_ROWS} aria-busy={paymentsLoading}>
                {paymentsLoading
                  ? repeat(SECTION_SKELETON_ROWS, (i) => <PhoneCardSkeleton key={i} />)
                  : paymentList.map((p) => {
                      const credit = unappliedOf(p);
                      return (
                        <PhoneCard
                          key={p.id}
                          testId="customer-payment-card"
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
          <ContractsList customerId={id} />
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
          customer={{ id, displayName: customer.displayName, currency: customer.currency, isWalkIn }}
          branches={hasBranches ? branchData.branches : undefined}
        />
      )}
      {customer && showDownPayment && (
        <DownPaymentDialog
          customer={{ id, displayName: customer.displayName }}
          owes={hisMoney.balance?.owes ?? totalOwed}
          balance={withUs ?? 0}
          onClose={() => setShowDownPayment(false)}
        />
      )}
    </div>
  );
}

// ─── Components & Skeletons ───────────────────────────────────────────

/**
 * The header's three buttons. On a phone two share a line and the third has its
 * own; under 375px the words need the icons' room to keep to that. A label
 * never breaks in two.
 */
const HEADER_BUTTON =
  'main-button inline-flex items-center justify-center gap-2 whitespace-nowrap max-sm:flex-1 max-sm:px-2 max-[374px]:[&>svg]:hidden';

/** Each outlined with its own words, unseen, so the outline goes onto new lines exactly where the buttons do. */
function HeaderButtonsSkeleton() {
  const ts = useTranslations('sales');
  const tm = useTranslations('customerBalance');
  const tp = useTranslations('payments');
  return (
    <div data-testid="header-buttons-skeleton" className="flex flex-wrap gap-2 max-sm:w-full">
      <Skeleton className={cn(HEADER_BUTTON, 'rounded-lg border border-transparent text-transparent select-none')}>
        <Plus className="h-4 w-4" /> {ts('create')}
      </Skeleton>
      <Skeleton className={cn(HEADER_BUTTON, 'rounded-lg border border-transparent text-transparent select-none')}>
        <HandCoins className="h-4 w-4" /> {tm('add')}
      </Skeleton>
      <Skeleton className={cn(HEADER_BUTTON, 'rounded-lg text-transparent select-none')}>
        <Wallet className="h-4 w-4" /> {tp('create')}
      </Skeleton>
    </div>
  );
}

function CustomerHeaderSkeleton() {
  return (
    <SkeletonGroup className="rounded-xl border border-border bg-card p-4 sm:p-5 print:hidden">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <Skeleton className="size-11 shrink-0 rounded-lg" />
          <div className="space-y-1.5">
            <SkeletonText size="base" lineClassName="sm:h-7" className="w-56" />
            <SkeletonText className="w-44" />
          </div>
        </div>
        <HeaderButtonsSkeleton />
      </div>
      {/* The figure strip's own height: two lines of figures on a phone, one from sm up. */}
      <Skeleton className="mt-4 h-[163px] rounded-xl sm:h-[82px]" />
      <Skeleton className="mt-3 h-3 rounded-full" />
      <SkeletonText className="w-52" lineClassName="mt-2" />
    </SkeletonGroup>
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
          ? 'bg-primary/10 font-semibold text-primary'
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
  onClick,
  topStart,
  topEnd,
  midStart,
  midEnd,
  bottomLabel,
  bottom,
}: {
  testId: string;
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
      className={cn('py-3.5', onClick && 'cursor-pointer')}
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
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">{bottomLabel}</span>
          <span className="whitespace-nowrap tabular-nums">{bottom}</span>
        </div>
      )}
    </li>
  );
}

function PhoneCardSkeleton() {
  return (
    <li data-testid="skeleton-row" className="py-3.5">
      <SkeletonGroup>
        <div className="flex justify-between">
          <SkeletonText size="base" className="w-28" />
          <SkeletonText size="base" className="w-16" />
        </div>
        <div className="mt-1.5 flex justify-between">
          <SkeletonText size="base" className="w-20" />
          <SkeletonText size="base" className="w-24" />
        </div>
        <div className="mt-1.5 flex justify-between">
          <SkeletonText size="base" className="w-16" />
          <SkeletonText size="base" className="w-24" />
        </div>
      </SkeletonGroup>
    </li>
  );
}
