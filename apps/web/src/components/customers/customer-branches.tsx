'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { branchesKey, type CustomerBranch, type CustomerBranches } from '@/lib/customer-branches';
import { Money } from '@/components/ui/money';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { LatinText } from '@/components/ui/latin-text';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { SwitchField } from '@/components/ui/popup-fields';
import { useDialogSend } from '@/lib/use-dialog-send';
import { InputField } from '@/components/ui/fields';
import { useToast } from '@/components/ui/toast';
import { Plus, Store } from '@/components/ui/icons';
import { SkeletonGroup, SkeletonText } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';

/** What the orders and the statement are narrowed to: a branch id, `none`, or all. */
export type BranchFilter = string | null;
export const NO_BRANCH = 'none';

/**
 * The Branches card on a customer's page (BUSINESS_LOGIC §7, owner
 * 2026-10-25, from the sample he picked): each branch with what it owes, the
 * orders on no branch, and a total that is the page's "Owes us". Picking a row
 * narrows the orders and the statement below to it.
 *
 * Every figure is the server's (`GET /customers/:id/branches`) — the total is
 * not summed here, so it cannot disagree with the balance tile.
 */
/**
 * The Branches card before the customer and its branches arrive, traced from
 * its usual state — a shop with no branches: the real title, the Add link's
 * place, and the empty note's two lines. Without it the card landed above the
 * orders once the customer loaded and pushed every row down (e2e TC-SKEL-08,
 * 2026-10-28). A shop with branches still grows by its table when they land.
 */
export function BranchesCardSkeleton() {
  const t = useTranslations('branches');
  const canEdit = useCan('customer.editBranches');
  return (
    <div data-testid="customer-branches-loading" className="rounded-xl border border-border bg-card p-4 sm:p-5 print:hidden">
      <div className="flex min-h-11 items-center justify-between gap-2 sm:min-h-10">
        <h2 className="text-sm font-bold text-foreground">{t('title')}</h2>
        {canEdit && (
          <span aria-hidden="true">
            <SkeletonText size="xs" className="w-12" />
          </span>
        )}
      </div>
      <SkeletonGroup className="flex flex-col items-center gap-2 py-12">
        <SkeletonText size="sm" className="w-40" />
        <SkeletonText size="xs" className="w-72 max-w-full" />
      </SkeletonGroup>
    </div>
  );
}

export function BranchesCard({
  customerId,
  data,
  selected,
  onSelect,
}: {
  customerId: string;
  data: CustomerBranches;
  selected: BranchFilter;
  onSelect: (filter: BranchFilter) => void;
}) {
  const t = useTranslations('branches');
  const tc = useTranslations('common');
  const canEdit = useCan('customer.editBranches');
  const apiError = useApiError();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  /** The branch being edited; `new` for one being added. */
  const [editing, setEditing] = useState<CustomerBranch | 'new' | null>(null);
  const [archiving, setArchiving] = useState<CustomerBranch | null>(null);

  // A branch's balance moves the customer's; refresh everything that reads them.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: branchesKey(customerId) }),
      queryClient.invalidateQueries({ queryKey: ['customer', customerId] }),
    ]);

  const action = useMutation({
    mutationFn: ({ branch, verb }: { branch: CustomerBranch; verb: 'restore' | 'default' }) =>
      verb === 'default'
        ? api.put(`/customers/${customerId}/branches/${branch.id}`, {
            isDefault: true,
          })
        : api.post(`/customers/${customerId}/branches/${branch.id}/${verb}`),
    onSuccess: async (_r, { verb }) => {
      await refresh();
      toast(verb === 'restore' ? t('restored') : t('saved'), 'success');
    },
    onError: (err) => toast(apiError(err, t('saveFailed')), 'error'),
  });

  const hasNoBranchOrders = Number(data.noBranchOwed) !== 0 || data.branches.length === 0;
  const pick = (filter: string) => onSelect(selected === filter ? null : filter);
  const rowClass = (filter: BranchFilter) =>
    cn('cursor-pointer px-4 py-3.5 sm:px-5', selected === filter ? 'bg-primary/6' : 'hover:bg-muted/50');
  const nameClass = 'min-w-0 cursor-pointer text-start text-sm font-bold text-foreground [overflow-wrap:anywhere]';
  const owedClass = 'shrink-0 font-display text-xl leading-6 font-extrabold whitespace-nowrap tabular-nums';
  const actionClass =
    'min-h-11 cursor-pointer text-[13px] font-semibold text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8';

  return (
    <div data-testid="customer-branches" className="rounded-xl border border-border bg-card print:hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <h2 className="text-sm font-bold text-foreground">{t('title')}</h2>
        {canEdit && (
          <button
            type="button"
            data-testid="branch-add"
            onClick={() => setEditing('new')}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted sm:min-h-10"
          >
            <Plus className="h-4 w-4" /> {t('add')}
          </button>
        )}
      </div>

      {data.branches.length === 0 ? (
        <EmptyState icon={Store} title={t('emptyTitle')} description={t('emptyHint')} className="border-t border-border" />
      ) : (
        <>
          <ul className="divide-y divide-border border-t border-border">
            {data.branches.map((b) => (
              <li key={b.id} data-testid="branch-row" className={rowClass(b.id)} onClick={() => pick(b.id)}>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    {/* The row takes the click; the name takes the keyboard. */}
                    <button type="button" aria-pressed={selected === b.id} className={nameClass}>
                      <LatinText>{b.name}</LatinText>
                    </button>
                    {b.isDefault && (
                      <span
                        data-testid="branch-default"
                        className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary"
                      >
                        {t('defaultTag')}
                      </span>
                    )}
                    {b.archivedAt && (
                      <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">
                        {t('archivedTag')}
                      </span>
                    )}
                  </span>
                  <span data-testid="branch-owed" className={cn(owedClass, Number(b.owed) > 0 ? 'text-info' : 'text-success')}>
                    <Money value={b.owed} currencyClassName={STAT_CURRENCY} />
                  </span>
                </div>
                <p className="mt-0.5 flex flex-wrap gap-x-1.5 text-[13px] text-muted-foreground">
                  {b.address && (
                    <span className="after:ms-1.5 after:content-['·']">
                      <bdi className="[overflow-wrap:anywhere]">{b.address}</bdi>
                    </span>
                  )}
                  {b.phone && (
                    <span className="after:ms-1.5 after:content-['·']">
                      <LatinText dir="ltr">{b.phone}</LatinText>
                    </span>
                  )}
                  <span>
                    {t('orders')} <bdi dir="ltr">{b.orderCount}</bdi>
                  </span>
                </p>
                {canEdit && (
                  <div className="mt-1 flex w-fit flex-wrap gap-x-4" onClick={(e) => e.stopPropagation()}>
                    {!b.isDefault && !b.archivedAt && (
                      <button
                        type="button"
                        data-testid="branch-make-default"
                        disabled={action.isPending}
                        onClick={() => action.mutate({ branch: b, verb: 'default' })}
                        className={cn(actionClass, 'text-primary hover:text-primary')}
                      >
                        {t('makeDefault')}
                      </button>
                    )}
                    <button type="button" onClick={() => setEditing(b)} className={actionClass}>
                      {tc('edit')}
                    </button>
                    {b.archivedAt ? (
                      <button
                        type="button"
                        disabled={action.isPending}
                        onClick={() => action.mutate({ branch: b, verb: 'restore' })}
                        className={actionClass}
                      >
                        {t('restore')}
                      </button>
                    ) : (
                      <button type="button" onClick={() => setArchiving(b)} className={actionClass}>
                        {t('archive')}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
            {hasNoBranchOrders && (
              <li data-testid="branch-row-none" className={rowClass(NO_BRANCH)} onClick={() => pick(NO_BRANCH)}>
                <div className="flex items-start justify-between gap-3">
                  <button type="button" aria-pressed={selected === NO_BRANCH} className={cn(nameClass, 'text-muted-foreground')}>
                    {t('noBranch')}
                  </button>
                  <span className={cn(owedClass, Number(data.noBranchOwed) > 0 ? 'text-info' : 'text-success')}>
                    <Money value={data.noBranchOwed} currencyClassName={STAT_CURRENCY} />
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] text-muted-foreground">{t('noBranchHint')}</p>
              </li>
            )}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-x-3 border-t-2 border-foreground px-4 py-3.5 text-sm font-bold text-foreground sm:px-5">
            {t('total')}
            <span data-testid="branches-total" className={cn(owedClass, 'ms-auto text-info')}>
              <Money value={data.totalOwed} currencyClassName={STAT_CURRENCY} />
            </span>
          </div>
          <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-5">{t('hint')}</p>
        </>
      )}

      {editing && (
        <BranchDialog
          customerId={customerId}
          branch={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() =>
            refresh().then(() => {
              setEditing(null);
              toast(t('saved'), 'success');
            })
          }
        />
      )}

      {archiving && (
        <ConfirmDialog
          title={t('archiveTitle', { name: archiving.name })}
          cardProps={{ 'data-testid': 'branch-archive-dialog' }}
          outcomes={[
            { kind: 'stops', what: t('archiveStops') },
            { kind: 'stays', what: t('archiveStays') },
          ]}
          confirmLabel={t('archive')}
          failed={t('saveFailed')}
          refusalTestId="branch-archive-refusal"
          onConfirm={async () => {
            await api.post(`/customers/${customerId}/branches/${archiving.id}/archive`);
            await refresh();
            setArchiving(null);
            toast(t('archived'), 'success');
          }}
          onClose={() => setArchiving(null)}
        />
      )}
    </div>
  );
}

/** Add a branch, or change one: name, address, phone, and whether it is the default. */
function BranchDialog({
  customerId,
  branch,
  onClose,
  onSaved,
}: {
  customerId: string;
  branch: CustomerBranch | null;
  onClose: () => void;
  /** Reads the branches again and closes this. */
  onSaved: () => Promise<unknown>;
}) {
  const t = useTranslations('branches');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const { pending, refusal, send } = useDialogSend(t('saveFailed'));
  const [isDefault, setIsDefault] = useState(branch?.isDefault ?? false);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const body = {
      name: String(fd.get('name') ?? ''),
      address: String(fd.get('address') ?? ''),
      phone: String(fd.get('phone') ?? ''),
      // Switching the default off only says so when it was the default.
      ...(isDefault ? { isDefault: true } : branch?.isDefault ? { isDefault: false } : {}),
    };
    void send(async () => {
      if (branch) await api.put(`/customers/${customerId}/branches/${branch.id}`, body);
      else await api.post(`/customers/${customerId}/branches`, body);
      await onSaved();
    });
  };

  return (
    <Dialog
      title={branch ? t('edit') : t('add')}
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      cardProps={{ 'data-testid': 'branch-dialog' }}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} />
        </>
      }
    >
      <div className="space-y-4">
        <InputField
          label={t('name')}
          name="name"
          required
          maxLength={80}
          defaultValue={branch?.name}
          placeholder={tph('branchName')}
        />
        <InputField
          label={t('address')}
          name="address"
          maxLength={200}
          defaultValue={branch?.address ?? ''}
          placeholder={tph('branchAddress')}
        />
        <InputField
          label={t('phone')}
          name="phone"
          type="tel"
          dir="ltr"
          maxLength={200}
          defaultValue={branch?.phone ?? ''}
          placeholder={tph('phone')}
        />
        {!branch?.archivedAt && (
          // Never on for you: which branch is the default is the owner's call (§7).
          <SwitchField
            label={t('isDefault')}
            hint={t('defaultHint')}
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            data-testid="branch-default-switch"
            className="rounded-xl border border-border bg-card px-3.5 py-3"
          />
        )}
        <DialogAlert message={refusal} testId="branch-refusal" />
      </div>
    </Dialog>
  );
}
