'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CompanyCard } from '@/components/companies/company-card';
import { CompanyPage } from '@/components/companies/company-page';
import { EntityDialog } from '@/components/entities/entity-dialog';
import { providerReach } from '@/components/entities/entity-forms';
import { ArrowRight } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useDateFormat } from '@/lib/dates';
import { useServerList } from '@/lib/server-list';

interface Provider {
  id: string;
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  _count?: { shippingLegs?: number };
  /** Legs that left, added up by the API (§2, 2026-12-24). */
  carried?: {
    amountEgp: string;
    legs: number;
    lastDepartedOn: string | null;
    lastRoute: { origin: string; destination: string } | null;
  };
}

/** Whole rows of three cards, or of two. */
const PER_PAGE = 12;

export default function ProvidersPage() {
  const apiError = useApiError();
  const t = useTranslations('providers');
  const tc = useTranslations('common');
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const may = {
    create: useCan('provider.create'),
    edit: useCan('provider.edit'),
    delete: useCan('provider.delete'),
  };

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Provider | null>(null);
  const [deleting, setDeleting] = useState<Provider | null>(null);

  // One page, searched (name, contact person, phone, email) and paged by the
  // API (owner 2026-10-25).
  const list = useServerList<Provider>({ queryKey: 'providers', path: '/providers', pageSize: PER_PAGE });

  const saved = (message: string, close: () => void) => {
    void queryClient.invalidateQueries({ queryKey: ['providers'] });
    close();
    addToast(message, 'success');
  };
  const createMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => api.post('/providers', data),
    onSuccess: () => saved(t('createSuccess'), () => setCreating(false)),
    onError: (e) => addToast(apiError(e, t('createFailed')), 'error'),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, ...data }: Record<string, unknown>) => api.put(`/providers/${id}`, data),
    onSuccess: () => saved(t('updateSuccess'), () => setEditing(null)),
    onError: (e) => addToast(apiError(e, t('updateFailed')), 'error'),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/providers/${id}`),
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
        createLabel={t('new')}
        onCreate={may.create ? () => setCreating(true) : undefined}
        emptyTitle={t('emptyTitle')}
        emptyHint={t('emptyHint')}
        actions={(may.edit ? 1 : 0) + (may.delete ? 1 : 0)}
        card={(provider) => {
          const { amountEgp = '0', legs = 0, lastDepartedOn = null, lastRoute = null } = provider.carried ?? {};
          return (
            <CompanyCard
              key={provider.id}
              testId="provider-card"
              company={{
                name: provider.name,
                line: (provider.contactPerson || lastRoute) && <Line person={provider.contactPerson} route={lastRoute} />,
                reach: providerReach(provider),
              }}
              figure={{
                label: t('shippingCost'),
                amounts: Number(amountEgp) > 0 ? [{ currency: 'EGP', amount: amountEgp }] : [],
                none: legs > 0 ? t('noCost') : t('nothingCarried'),
                history: lastDepartedOn
                  ? t('history', { count: legs, date: formatDate(lastDepartedOn) })
                  : t('noLegs'),
              }}
              onEdit={may.edit ? () => setEditing(provider) : undefined}
              onDelete={may.delete ? () => setDeleting(provider) : undefined}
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
            // Said here, and refused by the server.
            blocked: (deleting._count?.shippingLegs ?? 0) > 0 ? t('deleteBlocked') : null,
            pending: deleteMutation.isPending,
            onConfirm: () => deleteMutation.mutateAsync(deleting.id),
            onClose: () => setDeleting(null),
          }
        }
      />

      {creating && (
        <EntityDialog
          entity="provider"
          formId="providers-1-form"
          title={t('create')}
          submitLabel={t('add')}
          busy={createMutation.isPending}
          onClose={() => setCreating(false)}
          onSave={(payload) => createMutation.mutateAsync(payload)}
        />
      )}

      {editing && (
        <EntityDialog
          entity="provider"
          formId="providers-2-form"
          title={t('edit')}
          submitLabel={tc('save')}
          record={editing}
          busy={updateMutation.isPending}
          onClose={() => setEditing(null)}
          onSave={(payload) => updateMutation.mutateAsync({ id: editing.id, ...payload })}
        />
      )}
    </>
  );
}

/** "Leo Chen · Guangzhou → Dubai": who to ask for, and where their last trip went. */
function Line({ person, route }: { person?: string | null; route: { origin: string; destination: string } | null }) {
  return (
    <>
      {person && <LatinText>{person}</LatinText>}
      {person && route && ' · '}
      {route && (
        <span className="inline-flex items-center gap-1">
          <LatinText>{route.origin}</LatinText>
          <ArrowRight aria-hidden="true" className="size-3 rtl:rotate-180" />
          <LatinText>{route.destination}</LatinText>
        </span>
      )}
    </>
  );
}
