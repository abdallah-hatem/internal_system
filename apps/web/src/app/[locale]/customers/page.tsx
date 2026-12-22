'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { NoMatch } from '@/components/ui/no-match';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { Select } from '@/components/ui/select';
import { useTranslations, useLocale } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { useOpenFromQuery } from '@/lib/open-from-query';
import { Suspense, useState } from 'react';
import { Pagination } from '@/components/ui/pagination';
import { useServerList } from '@/lib/server-list';
import {
  Plus, Edit, Loader2, ChevronRight, Phone, Mail, ShoppingCart, Wallet, X,
} from '@/components/ui/icons';
import { useApiError } from '@/lib/api-error';
import { ENTITY_FORMS } from '@/components/entities/entity-forms';
import { InputField } from '@/components/ui/fields';
import { ValidatedForm } from '@/components/ui/validated-form';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { Dialog } from '@/components/ui/dialog';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { CustomersSummary } from '@/components/summary/tab-summaries';
import { RecordPaymentDialog } from '@/components/payments/RecordPaymentDialog';

const CUSTOMER_TYPES = ['B2B', 'B2C'] as const;
const CUSTOMERS_PAGE_SIZE = 9;

// ─── Types ────────────────────────────────────────────────────────────
interface Customer {
  id: string;
  displayName: string;
  type: string;
  phone?: string;
  email?: string;
  outstandingBalance: number | string;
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

function customerInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  if (/[\u0600-\u06FF]/.test(trimmed)) {
    const words = trimmed.split(/\s+/).filter((w) => w.length > 1);
    return (words[0] ?? trimmed)[0] ?? '?';
  }
  const words = trimmed.replace(/[—\-–&.]/g, ' ').split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const second = words[1]?.[0] ?? '';
  return (first + second).toUpperCase() || trimmed[0].toUpperCase();
}

function balanceTone(balance: number) {
  if (balance > 0) {
    return {
      rule: 'border-s-chip-info',
      text: 'text-info',
      labelKey: 'balance' as const,
    };
  }
  if (balance < 0) {
    return {
      rule: 'border-s-chip-destructive',
      text: 'text-destructive',
      labelKey: 'weOweThem' as const,
    };
  }
  return {
    rule: 'border-s-chip-success',
    text: 'text-success',
    labelKey: 'settled' as const,
  };
}

// ─── Skeletons ────────────────────────────────────────────────────────
function CustomerCardSkeleton() {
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

// ─── Main Page ────────────────────────────────────────────────────────
/**
 * Reads `?sort=balance` (the dashboard's Receivables tile) to put whoever owes
 * the most first. `useSearchParams` cannot be prerendered, so Next requires a
 * Suspense boundary or `next build` fails on this page.
 */
export default function CustomersPage() {
  return (
    <Suspense fallback={null}>
      <CustomersPageContent />
    </Suspense>
  );
}

function CustomersPageContent() {
  const apiError = useApiError();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('customers');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [showCreateModal, setShowCreateModal] = useState(false);
  // `?new=1` — the phone's add button — opens the same form the button does.
  useOpenFromQuery(() => setShowCreateModal(true));
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null);

  // ── Queries ───────────────────────────────────────────────────────
  const list = useServerList<Customer>({
    queryKey: 'customers',
    path: '/customers',
    pageSize: CUSTOMERS_PAGE_SIZE,
  });
  const { rows: customers, isLoading, reloading } = list;
  const byBalance = list.sort === 'balance';
  // "Owes most" is what brings Clear all up on its own, so it goes too
  // (owner 2026-12-22: the button did nothing).
  const clearAll = () => list.clearWith(['sort']);
  const hasActiveFilter = Boolean(list.search || byBalance);

  // ── Mutations ─────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => api.post('/customers', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      setShowCreateModal(false);
      toast(t('createSuccess'), 'success');
    },
    onError: (error: unknown) => {
      toast(apiError(error, t('createFailed')), 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, ...data }: { id: string } & Record<string, unknown>) => api.put(`/customers/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer'] });
      setEditingCustomer(null);
      toast(t('updateSuccess'), 'success');
    },
    onError: (error: unknown) => {
      toast(apiError(error, t('updateFailed')), 'error');
    },
  });

  // ── Derived ───────────────────────────────────────────────────────
  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={{ label: t('create'), onClick: () => setShowCreateModal(true) }}
      />
    ) : (
      <NoMatch filtered={byBalance} onClear={clearAll} />
    );

  // ── Handlers ──────────────────────────────────────────────────────
  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    createMutation.mutate(ENTITY_FORMS.customer.toPayload(fd));
  };

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingCustomer) return;
    const fd = new FormData(e.currentTarget);
    updateMutation.mutate({
      id: editingCustomer.id,
      displayName: fd.get('displayName'),
      type: fd.get('type'),
      phone: fd.get('phone') || undefined,
      email: fd.get('email') || undefined,
    });
  };

  const openOnKey = (customerId: string) => (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      router.push(`/${locale}/customers/${customerId}`);
    }
  };

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          {t('create')}
        </button>
      </div>

      {/* How many customers, and who has paid the most */}
      <CustomersSummary />
      </PhoneCluster>
      <PhoneSheet>
      {/* Search + Sort toggle + Clear all */}
      <ListToolbar search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}>
        <div
          role="group"
          aria-label={t('title')}
          className="inline-flex items-center rounded-lg border border-border bg-card p-1"
        >
          <button
            type="button"
            onClick={() => list.setSort(null)}
            aria-pressed={!byBalance}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs transition-colors ${
              !byBalance
                ? 'bg-muted font-semibold text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('sortNewest')}
          </button>
          <button
            type="button"
            onClick={() => list.setSort('balance')}
            data-testid="balance-sort"
              aria-pressed={byBalance}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs transition-colors ${
              byBalance
                ? 'bg-muted font-semibold text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('sortOwesMost')}
          </button>
        </div>
        {hasActiveFilter && (
          <button
            type="button"
            data-testid="customers-clear-all"
            onClick={clearAll}
            className="self-start sm:self-auto inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            {t('clearAll')}
          </button>
        )}
      </ListToolbar>

      {/* Loading: Option B Account card skeletons */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {repeat(CUSTOMERS_PAGE_SIZE, (i) => (
              <CustomerCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* Option B: Unified 3-column Account Cards Grid */}
      {!isLoading && (
        customers.length === 0 ? (
          <div className="rounded-xl border border-border bg-card">{emptyList}</div>
        ) : (
          <div
            data-testid="customers-grid"
            aria-busy={reloading}
            className="grid grid-cols-1 gap-4  md:grid-cols-2 xl:grid-cols-3"
          >
            {customers.map((customer) => {
              const bal = Number(customer.outstandingBalance ?? 0);
              const tone = balanceTone(bal);
              const branchCount = customer._count?.branches ?? 0;
              const pillColor = TYPE_PILL_COLORS[customer.type] ?? 'bg-muted text-muted-foreground';

              return (
                <article
                  key={customer.id}
                  role="button"
                  tabIndex={0}
                  data-testid="customer-card"
                  onClick={() => router.push(`/${locale}/customers/${customer.id}`)}
                  onKeyDown={openOnKey(customer.id)}
                  className="flex cursor-pointer flex-col overflow-hidden rounded-xl border border-border bg-card transition-all hover:border-primary/45 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex-1 p-4">
                    {/* Identity */}
                    <div className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={`flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${pillColor}`}
                      >
                        {customerInitials(customer.displayName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/${locale}/customers/${customer.id}`}
                          onClick={(event) => event.stopPropagation()}
                          title={customer.displayName}
                          className="line-clamp-2 break-words text-sm font-bold leading-snug text-foreground"
                        >
                          {customer.displayName}
                        </Link>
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
                      <p className="text-xs font-semibold text-muted-foreground">{t(tone.labelKey)}</p>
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

                  {/* Footer actions */}
                  <div className="flex items-center gap-1.5 border-t border-border bg-muted/30 px-3 py-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPayingCustomer(customer);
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
                        setEditingCustomer(customer);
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
            })}
          </div>
        )
      )}

      {/* Pagination */}
      {!isLoading && list.total > 0 && (
        <Pagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.setPage}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}

      {/* ─── Create Modal ──────────────────────────────────────────── */}
      {showCreateModal && (
        <Dialog
          title={t('create')}
          onClose={() => setShowCreateModal(false)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-muted"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                form="customers-1-form"
                disabled={createMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {tc('create')}
              </button>
            </>
          }
        >
          <ValidatedForm id="customers-1-form" onSubmit={handleCreate} className="space-y-4">
            <ENTITY_FORMS.customer.Fields />
          </ValidatedForm>
        </Dialog>
      )}

      {/* ─── Edit Modal ────────────────────────────────────────────── */}
      {editingCustomer && (
        <Dialog
          title={t('edit')}
          onClose={() => setEditingCustomer(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="rounded-lg border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-muted"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                form="customers-3-form"
                disabled={updateMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {updateMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {tc('save')}
              </button>
            </>
          }
        >
          <ValidatedForm id="customers-3-form" onSubmit={handleUpdate} className="space-y-4">
            <InputField
              label={t('name')}
              name="displayName"
              defaultValue={editingCustomer.displayName}
              required
              placeholder={tph('customerName')}
            />
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('type')}
                <span className="ms-1 text-destructive">*</span>
              </label>
              <Select
                name="type"
                required
                defaultValue={editingCustomer.type}
                placeholder={tph('chooseCustomerType')}
                options={CUSTOMER_TYPES.map((v) => ({ value: v, label: t(v.toLowerCase()) }))}
              />
            </div>
            <InputField
              label={t('phone')}
              name="phone"
              type="tel"
              defaultValue={editingCustomer.phone}
              placeholder={tph('phone')}
            />
            <InputField
              label={t('email')}
              name="email"
              type="email"
              defaultValue={editingCustomer.email}
              placeholder={tph('email')}
            />
          </ValidatedForm>
        </Dialog>
      )}

      {/* ─── Record Payment Modal ──────────────────────────────────── */}
      <RecordPaymentDialog
        open={!!payingCustomer}
        onClose={() => setPayingCustomer(null)}
        customer={
          payingCustomer
            ? {
                id: payingCustomer.id,
                displayName: payingCustomer.displayName,
                currency: payingCustomer.currency,
              }
            : undefined
        }
      />
      </PhoneSheet>
    </div>
  );
}
