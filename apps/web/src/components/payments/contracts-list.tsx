'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, FileSignature, Wallet } from '@/components/ui/icons';

import { Link, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useAllRecords } from '@/lib/list-all';
import { useDateFormat } from '@/lib/dates';
import { ListCapNotice } from '@/components/ui/list-cap-notice';
import { useToast } from '@/components/ui/toast';
import { CustomerLink } from '@/components/ui/entity-link';
import { Dialog } from '@/components/ui/dialog';
import { FormActions } from '@/components/ui/fields';
import { ValidatedForm } from '@/components/ui/validated-form';
import { Money } from '@/components/ui/money';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { CellBadge } from '@/components/ui/data-table';
import { RecordPaymentDialog } from './RecordPaymentDialog';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';

type InstalmentState = 'PAID' | 'DUE' | 'OVERDUE' | 'UPCOMING';

/** One plan as `GET /payment-plans` returns it, with its standing worked out by the API. */
export interface Plan {
  id: string;
  reference: string;
  status: string;
  agreedOn: string;
  customer: { id: string; displayName: string; phone?: string | null };
  /** The sale the contract was signed for (§7, 2026-10-16); null for an older plan. */
  saleOrder?: { id: string; orderNo: string; status?: string; outstanding?: number | string } | null;
  instalments: { id: string; dueOn: string; state: InstalmentState }[];
  totalEgp: number | string;
  paidEgp: number | string;
  remainingEgp: number | string;
  overdueEgp: number | string;
  isOverdue: boolean;
  nextDueOn: string | null;
  nextDueEgp: number | string | null;
}

/** Where a contract stands, from the figures the API already worked out. */
export type ContractStanding = 'overdue' | 'paid' | 'open';

export function contractStanding(p: Pick<Plan, 'isOverdue' | 'remainingEgp'>): ContractStanding {
  if (p.isOverdue) return 'overdue';
  return Number(p.remainingEgp) <= 0 ? 'paid' : 'open';
}

/** Rows shown while loading — a shop rarely has more than a handful. */
const SKELETON_ROWS = 4;

/**
 * Contracts, one card each (owner, 2026-10-17: "replace payment plans with
 * contracts, where I can see the contract for this shop"). A contract is a sale
 * with its instalment plan (§7); the card opens its page, where it is printed,
 * downloaded and shared.
 *
 * In two places: every shop's on Payments' Contracts tab, as progress cards
 * with a mark for each instalment (owner 2026-12-22, Payments B), and one
 * shop's on that shop's page (`customerId`), a wide row each. A plan agreed before contracts
 * existed has no sale and so no contract page: it is still listed — it is money
 * owed — and says it has no contract (§7, 2026-10-17).
 */
export function ContractsList({ customerId }: { customerId?: string }) {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const { formatDate } = useDateFormat();
  const apiError = useApiError();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const [cancelling, setCancelling] = useState<Plan | null>(null);
  const [paying, setPaying] = useState<Plan | null>(null);
  const scoped = !!customerId;

  const { items, capped, isLoading, isError, error } = useAllRecords<Plan>(
    scoped ? ['paymentPlans', customerId] : ['paymentPlans'],
    '/payment-plans',
    scoped ? { customerId } : undefined,
  );

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post(`/payment-plans/${id}/cancel`, { reason }),
    onSuccess: () => {
      setCancelling(null);
      addToast(t('cancelled'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['paymentPlans'] });
      void queryClient.invalidateQueries({ queryKey: ['sale'] });
    },
    onError: (e: unknown) => addToast(apiError(e, t('cancelFailed')), 'error'),
  });

  // The API filters by shop; this makes sure a row of another shop's can never
  // be shown on this one's page, whatever reached the cache.
  const list = (Array.isArray(items) ? items : []).filter((p) => !scoped || p.customer?.id === customerId);
  // Whoever is behind comes first — this is a collections list.
  const rows = [...list].sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue));

  const contractHref = (p: Plan) => (p.saleOrder ? `/sales/${p.saleOrder.id}/contract` : null);
  const open = (p: Plan) => {
    const href = contractHref(p);
    if (href) router.push(href);
  };
  const stop = (e: MouseEvent) => e.stopPropagation();

  /** The order number, opening the contract; or that there is none. */
  const contractCell = (p: Plan) =>
    p.saleOrder ? (
      <Link
        href={`/sales/${p.saleOrder.id}/contract`}
        onClick={stop}
        data-testid="contract-open"
        className="inline-flex items-center gap-1.5 text-primary-600 hover:underline"
      >
        <FileSignature aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <bdi dir="ltr" className="font-mono text-xs">{p.saleOrder.orderNo}</bdi>
      </Link>
    ) : (
      <span className="text-xs text-muted-foreground" data-testid="contract-none">{t('noContract')}</span>
    );

  /** Next due date and amount, or the contract's state when there is nothing ahead to show. */
  const nextCell = (p: Plan): ReactNode => {
    const standing = contractStanding(p);
    if (standing === 'paid') {
      return <CellBadge className="bg-success/10 text-success">{t('allPaid')}</CellBadge>;
    }
    if (standing === 'overdue') {
      return (
        <span className="inline-flex flex-col items-end gap-0.5">
          <CellBadge className="bg-destructive/10 text-destructive">{t('overdue')}</CellBadge>
          <Money value={p.overdueEgp} className="text-xs font-medium text-destructive" />
        </span>
      );
    }
    return (
      <span className="inline-flex flex-col items-end">
        <span className="text-sm text-foreground">{p.nextDueOn ? formatDate(p.nextDueOn) : '—'}</span>
        {p.nextDueEgp != null && <Money value={p.nextDueEgp} className="text-xs text-muted-foreground" />}
      </span>
    );
  };

  const actionsCell = (p: Plan) =>
    p.status === 'ACTIVE' ? (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setCancelling(p);
        }}
        disabled={cancelMutation.isPending}
        title={t('cancelPlan')}
        aria-label={t('cancelPlan')}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-destructive hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Ban className="h-3.5 w-3.5" />
      </button>
    ) : null;

  if (isError) {
    return (
      <p role="alert" data-testid="contracts-error" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        {apiError(error, t('loadFailed'))}
      </p>
    );
  }

  const empty = (
    <EmptyState
      size={scoped ? 'compact' : 'default'}
      icon={FileSignature}
      title={scoped ? t('noneForShop') : t('none')}
      description={t('emptyHint')}
      action={scoped ? undefined : { label: t('goToSales'), href: '/sales' }}
    />
  );

  return (
    <div className="space-y-4" data-testid="contracts">
      <ListCapNotice capped={capped} count={items.length} />

      {!isLoading && rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card" data-testid="contracts-empty">
          {empty}
        </div>
      ) : scoped ? (
        isLoading ? (
          <SkeletonRegion className="space-y-3">
            {repeat(SKELETON_ROWS, (i) => (
              <div key={i} data-testid="skeleton-row" className="rounded-xl border border-s-[3px] border-border border-s-border bg-card p-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-1.5">
                    <SkeletonText className="w-32" />
                    <SkeletonText size="xs" className="w-40" />
                  </div>
                  <div className="w-full max-w-xs space-y-1.5">
                    <SkeletonText size="xs" className="w-44" />
                    <Skeleton className="h-2 w-full rounded-full" />
                  </div>
                  <SkeletonText className="w-24" />
                </div>
              </div>
            ))}
          </SkeletonRegion>
        ) : (
          <ul className="space-y-3">
            {rows.map((p) => {
              const standing = contractStanding(p);
              const total = Number(p.totalEgp);
              const paidVal = Number(p.paidEgp);
              const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((paidVal / total) * 100))) : 0;
              const sideRule =
                standing === 'overdue'
                  ? 'border-s-chip-destructive'
                  : standing === 'paid'
                    ? 'border-s-chip-success'
                    : 'border-s-chip-info';
              return (
                <li
                  key={p.id}
                  data-testid="contract-card"
                  data-standing={standing}
                  onClick={() => open(p)}
                  className={`rounded-xl border border-s-[3px] border-border bg-card p-4 transition-all ${sideRule} ${
                    p.saleOrder ? 'cursor-pointer hover:border-primary/45 hover:shadow-sm' : ''
                  }`}
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <bdi dir="ltr" className="font-mono text-sm font-bold text-foreground">
                          {p.reference}
                        </bdi>
                        <span className="text-muted-foreground">·</span>
                        {contractCell(p)}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {t('total')}: <Money value={p.totalEgp} className="font-semibold text-foreground" />
                      </p>
                    </div>

                    <div className="w-full lg:max-w-xs">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          {t('paid')} <Money value={p.paidEgp} className="font-semibold text-foreground" /> {t('of')}{' '}
                          <Money value={p.totalEgp} className="font-semibold text-foreground" />
                        </span>
                        <span className="font-semibold tabular-nums text-foreground">{pct}%</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className={`h-full rounded-full transition-all ${
                            standing === 'overdue' ? 'bg-destructive' : standing === 'paid' ? 'bg-success' : 'bg-info'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 lg:justify-end">
                      <div className="text-end">{nextCell(p)}</div>
                      {actionsCell(p)}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : (
        isLoading ? (
          <SkeletonRegion className={GRID}>
            {repeat(SKELETON_ROWS, (i) => <ProgressCardSkeleton key={i} />)}
          </SkeletonRegion>
        ) : (
          <ul className={GRID}>
            {rows.map((p) => (
              <ProgressCard
                key={p.id}
                plan={p}
                contract={contractCell(p)}
                next={nextCell(p)}
                onOpen={() => open(p)}
                onPay={() => setPaying(p)}
                onCancel={() => setCancelling(p)}
              />
            ))}
          </ul>
        )
      )}
      {paying && (
        // On the contract's own sale: what is paid toward a contract is what
        // that sale stops owing. An older plan covers the shop's whole balance.
        <RecordPaymentDialog
          open
          onClose={() => setPaying(null)}
          {...(paying.saleOrder?.status
            ? {
                order: {
                  id: paying.saleOrder.id,
                  orderNo: paying.saleOrder.orderNo,
                  status: paying.saleOrder.status,
                  outstanding: paying.saleOrder.outstanding ?? paying.remainingEgp,
                  customerId: paying.customer.id,
                  customer: paying.customer,
                  currency: 'EGP',
                },
              }
            : { customer: paying.customer })}
        />
      )}
      {cancelling && (
        <CancelPlanDialog
          plan={cancelling}
          busy={cancelMutation.isPending}
          onClose={() => setCancelling(null)}
          onConfirm={(reason) => cancelMutation.mutate({ id: cancelling.id, reason })}
        />
      )}
    </div>
  );
}

/** Why a plan is being cancelled: asked in the app's own dialog, which stays open when the API refuses. */
function CancelPlanDialog({
  plan,
  busy,
  onClose,
  onConfirm,
}: {
  plan: Plan;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const t = useTranslations('contracts');
  const tc = useTranslations('common');
  const [reason, setReason] = useState('');
  return (
    <Dialog
      title={t('cancelPlan')}
      onClose={onClose}
      data-testid="cancel-plan-dialog"
      footer={<FormActions form="cancel-plan-form" onCancel={onClose} cancelLabel={tc('cancel')} submitLabel={t('cancelPlan')} busy={busy} />}
    >
      <ValidatedForm
        id="cancel-plan-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(reason.trim());
        }}
      >
        <p className="text-sm text-muted-foreground">
          <bdi>{plan.customer.displayName}</bdi>
          {plan.saleOrder && <> · <bdi dir="ltr" className="font-mono">{plan.saleOrder.orderNo}</bdi></>}
        </p>
        <div>
          <label htmlFor="cancel-plan-reason" className="mb-1 block text-sm font-medium text-foreground">
            {t('cancelReason')}
            <span className="ms-1 text-destructive">*</span>
          </label>
          <textarea
            id="cancel-plan-reason"
            name="reason"
            required
            minLength={3}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
      </ValidatedForm>
    </Dialog>
  );
}

const GRID = 'grid gap-4 md:grid-cols-2';

const TOP_RULE: Record<ContractStanding, string> = {
  overdue: 'border-t-chip-destructive',
  paid: 'border-t-chip-success',
  open: 'border-t-chip-info',
};
const MARK: Record<InstalmentState, string> = {
  PAID: 'bg-success',
  OVERDUE: 'bg-destructive',
  DUE: 'bg-warning',
  UPCOMING: 'border border-border bg-muted',
};

/** How much of a contract is paid, as a whole percent from 0 to 100. Never 100 while anything is left. */
export function paidPercent(p: Pick<Plan, 'totalEgp' | 'paidEgp' | 'remainingEgp'>): number {
  const total = Number(p.totalEgp);
  if (!(total > 0)) return 0;
  const pct = Math.min(100, Math.max(0, Math.round((Number(p.paidEgp) / total) * 100)));
  return pct === 100 && Number(p.remainingEgp) > 0 ? 99 : pct;
}

/** A contract and how far along it is: a mark for each instalment, in its state. */
function ProgressCard({
  plan: p,
  contract,
  next,
  onOpen,
  onPay,
  onCancel,
}: {
  plan: Plan;
  contract: ReactNode;
  next: ReactNode;
  onOpen: () => void;
  onPay: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('contracts');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const standing = contractStanding(p);
  const paidCount = p.instalments.filter((i) => i.state === 'PAID').length;
  const act = (run: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    run();
  };
  return (
    <li
      data-testid="contract-card"
      data-standing={standing}
      onClick={onOpen}
      className={cn(
        'flex flex-col overflow-hidden rounded-xl border border-t-[3px] border-border bg-card transition-all',
        TOP_RULE[standing],
        p.saleOrder && 'cursor-pointer hover:shadow-md',
      )}
    >
      <div className="flex-1 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex min-w-0 text-sm font-bold text-foreground">
              <span className="flex min-w-0" onClick={(e) => e.stopPropagation()}>
                <CustomerLink id={p.customer.id} name={p.customer.displayName} truncate />
              </span>
            </p>
            <div className="mt-1">{contract}</div>
          </div>
          <div className="shrink-0 text-end">{next}</div>
        </div>
        <div className="mt-4 flex items-baseline justify-between gap-3 text-sm">
          <span className="text-muted-foreground">
            {t('paid')} <Money value={p.paidEgp} className="font-bold text-foreground" /> {t('of')} <Money value={p.totalEgp} />
          </span>
          <bdi dir="ltr" className="font-bold tabular-nums text-foreground">{formatNumber(paidPercent(p))}%</bdi>
        </div>
        <div
          role="img"
          data-testid="contract-marks"
          aria-label={t('instalmentsPaid', { paid: formatNumber(paidCount), total: formatNumber(p.instalments.length) })}
          className="mt-2 flex gap-1"
        >
          {p.instalments.map((i) => (
            <span key={i.id} data-state={i.state} title={formatDate(i.dueOn)} className={cn('h-2 min-w-0 flex-1 rounded-sm', MARK[i.state])} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground">
          <span>{t('instalmentCount', { count: p.instalments.length, n: formatNumber(p.instalments.length) })}</span>
          <span>{t('agreedOn', { date: formatDate(p.agreedOn) })}</span>
        </div>
      </div>
      {(standing !== 'paid' || p.status === 'ACTIVE') && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-3 py-2">
          {standing !== 'paid' && (
            <button
              type="button"
              onClick={act(onPay)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted max-[359px]:px-2 max-[359px]:text-xs sm:min-h-9"
            >
              <Wallet className="size-4" />
              {t('recordPayment')}
            </button>
          )}
          {p.status === 'ACTIVE' && (
            <button
              type="button"
              onClick={act(onCancel)}
              aria-label={t('cancelPlan')}
              className="ms-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 max-[359px]:px-2 max-[359px]:text-xs sm:min-h-9"
            >
              <Ban className="size-4" />
              {t('cancelShort')}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Traced from the card above: change one, change the other. */
function ProgressCardSkeleton() {
  return (
    <div data-testid="skeleton-row" className="rounded-xl border border-t-[3px] border-border bg-card">
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <SkeletonText className="w-2/3" />
            <SkeletonText size="xs" className="mt-1 w-1/3" />
          </div>
          <SkeletonText lineClassName="justify-end" className="w-20" />
        </div>
        <SkeletonText lineClassName="mt-4" className="w-3/5" />
        <Skeleton className="mt-2 h-2 w-full rounded-sm" />
        <SkeletonText size="xs" lineClassName="mt-2" className="w-24" />
      </div>
      <div className="border-t border-border bg-muted/40 px-3 py-2">
        <Skeleton className="h-11 w-36 rounded-lg sm:h-9" />
      </div>
    </div>
  );
}
