'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CompanyCard, type CompanyReach } from '@/components/companies/company-card';
import { CompanyPage } from '@/components/companies/company-page';
import { EntityDialog } from '@/components/entities/entity-dialog';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useCountryLabel } from '@/lib/countries';
import { useDateFormat } from '@/lib/dates';
import { useServerList } from '@/lib/server-list';

interface Supplier {
  id: string;
  name: string;
  country: string;
  /** Free-form on the server; these are the keys the app writes. */
  contactJson?: CompanyReach | null;
  notes?: string;
  _count?: { purchaseOrders?: number };
  /** Placed orders only, added up by the API (§15, 2026-12-24). */
  bought?: {
    totals: { currency: string; amount: string }[];
    orders: number;
    lastOrderedOn: string | null;
  };
}

/** Whole rows of three cards, or of two. */
const PER_PAGE = 12;

export default function SuppliersPage() {
  const apiError = useApiError();
  const t = useTranslations('suppliers');
  const tc = useTranslations('common');
  const countryLabel = useCountryLabel();
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  // Reading suppliers is everyone's; changing them is a partner's (R1c).
  const may = {
    create: useCan('supplier.create'),
    edit: useCan('supplier.edit'),
    delete: useCan('supplier.delete'),
  };

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [deleting, setDeleting] = useState<Supplier | null>(null);

  // One page, searched (name, country in either language, phone, email) and
  // paged by the API (owner 2026-10-25).
  const list = useServerList<Supplier>({ queryKey: 'suppliers', path: '/suppliers', pageSize: PER_PAGE });

  const saved = (message: string, close: () => void) => {
    void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    close();
    addToast(message, 'success');
  };
  const createMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => api.post('/suppliers', data),
    onSuccess: () => saved(t('createSuccess'), () => setCreating(false)),
    onError: (e) => addToast(apiError(e, t('createFailed')), 'error'),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, ...data }: Record<string, unknown>) => api.put(`/suppliers/${id}`, data),
    onSuccess: () => saved(t('updateSuccess'), () => setEditing(null)),
    onError: (e) => addToast(apiError(e, t('updateFailed')), 'error'),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/suppliers/${id}`),
    onSuccess: () => saved(t('deleteSuccess'), () => setDeleting(null)),
    onError: (e) => addToast(apiError(e, t('deleteFailed')), 'error'),
  });

  return (
    <>
      <CompanyPage
        list={list}
        title={t('title')}
        subtitle={t('subtitle')}
        search={t('search')}
        createLabel={t('create')}
        onCreate={may.create ? () => setCreating(true) : undefined}
        emptyTitle={t('emptyTitle')}
        emptyHint={t('emptyHint')}
        actions={(may.edit ? 1 : 0) + (may.delete ? 1 : 0)}
        card={(supplier) => {
          const { totals = [], orders = 0, lastOrderedOn = null } = supplier.bought ?? {};
          return (
            <CompanyCard
              key={supplier.id}
              testId="supplier-card"
              company={{
                name: supplier.name,
                line: supplier.country && countryLabel(supplier.country),
                reach: supplier.contactJson ?? {},
              }}
              figure={{
                label: t('boughtSoFar'),
                amounts: totals,
                none: orders > 0 ? t('noAmount') : t('nothingBought'),
                history: lastOrderedOn
                  ? t('history', { count: orders, date: formatDate(lastOrderedOn) })
                  : t('noOrders'),
              }}
              onEdit={may.edit ? () => setEditing(supplier) : undefined}
              onDelete={may.delete ? () => setDeleting(supplier) : undefined}
            />
          );
        }}
        deletion={
          deleting && {
            title: t('delete'),
            name: deleting.name,
            outcomes: [
              { kind: 'goes', what: t('deleteGoes') },
              { kind: 'stays', what: t('deleteStays') },
            ],
            confirmLabel: tc('delete'),
            // Said here, and refused by the server: the stock's cost traces back to them.
            blocked: orderCount(deleting) > 0 ? t('deleteBlocked') : null,
            pending: deleteMutation.isPending,
            onConfirm: () => deleteMutation.mutateAsync(deleting.id),
            onClose: () => setDeleting(null),
          }
        }
      />

      {creating && (
        <EntityDialog
          entity="supplier"
          formId="supplier-create-form"
          title={t('create')}
          submitLabel={t('add')}
          busy={createMutation.isPending}
          onClose={() => setCreating(false)}
          onSave={(payload) => createMutation.mutateAsync(payload)}
        />
      )}

      {editing && (
        <EntityDialog
          entity="supplier"
          formId="supplier-edit-form"
          title={t('edit')}
          submitLabel={tc('save')}
          record={editing}
          busy={updateMutation.isPending}
          onClose={() => setEditing(null)}
          // The shared payload always carries `contactJson`, blank keys included.
          // Omitting it would leave the stored contact in place, so clearing a phone
          // number in the form would never stick.
          onSave={(payload) => updateMutation.mutateAsync({ id: editing.id, ...payload })}
        />
      )}
    </>
  );
}

/** Every order that points at it, drafts included: any one of them keeps it from being deleted. */
function orderCount(s: Supplier): number {
  return s._count?.purchaseOrders ?? 0;
}
