'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { NoMatch } from '@/components/ui/no-match';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { useOpenFromQuery } from '@/lib/open-from-query';
import { Suspense, useState } from 'react';
import { Pagination } from '@/components/ui/pagination';
import { useServerList } from '@/lib/server-list';
import {
  Plus, Loader2, X,
} from '@/components/ui/icons';
import { useApiError } from '@/lib/api-error';
import { CustomerCard, CustomerCardSkeleton, type CustomerCardData } from '@/components/customers/customer-card';
import { ENTITY_FORMS } from '@/components/entities/entity-forms';
import { ValidatedForm } from '@/components/ui/validated-form';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingStatus, SkeletonGroup, repeat } from '@/components/ui/skeleton';
import { Dialog } from '@/components/ui/dialog';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { CustomersSummary } from '@/components/summary/tab-summaries';
import { RecordPaymentDialog } from '@/components/payments/RecordPaymentDialog';

const CUSTOMERS_PAGE_SIZE = 9;

// ─── Types ────────────────────────────────────────────────────────────
interface Customer extends CustomerCardData {
  id: string;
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
  const t = useTranslations('customers');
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
      ...ENTITY_FORMS.customer.toPayload(fd),
      // Emptied means taken away. Left out, the server keeps the old one, and
      // the card beside the form had just shown it gone.
      phone: fd.get('phone') || null,
      email: fd.get('email') || null,
    });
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
            {customers.map((customer) => (
              <CustomerCard
                key={customer.id}
                customer={customer}
                onPay={() => setPayingCustomer(customer)}
                onEdit={() => setEditingCustomer(customer)}
              />
            ))}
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
          size={ENTITY_FORMS.customer.dialogSize}
          title={t('create')}
          onClose={() => setShowCreateModal(false)}
          footer={
            <>
              <button data-dialog-cancel=""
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
          size={ENTITY_FORMS.customer.dialogSize}
          title={t('edit')}
          onClose={() => setEditingCustomer(null)}
          footer={
            <>
              <button data-dialog-cancel=""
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
            <ENTITY_FORMS.customer.Fields record={editingCustomer} />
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
