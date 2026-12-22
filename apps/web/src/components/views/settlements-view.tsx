'use client';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { useAllRecords } from '@/lib/list-all';
import { cycleChoices, useRemainderLabel, type CycleListRow } from '@/lib/cycle-options';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { ListCapNotice } from '@/components/ui/list-cap-notice';
import { Select } from '@/components/ui/select';

import { ProfitSplit, SettlementWaterfall } from '@/components/settlements/settlement-charts';
import { cn } from '@/lib/utils';
import type { AxiosError } from 'axios';
import { useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { Money } from '@/components/ui/money';
import { useNumberFormat } from '@/lib/numbers';
import { Scale, Loader2, CheckCircle2, Wallet, RotateCcw, Calculator } from '@/components/ui/icons';
import { EmptyState } from '@/components/ui/empty-state';

import { useApiError } from '@/lib/api-error';
import { useCodeLabel } from '@/lib/labels';
import { useCan } from '@/lib/can';
import { ValidatedForm } from '@/components/ui/validated-form';
import { SettlementWarnings, type SettlementWarning } from '@/components/settlements/settlement-warnings';
import {
  SettlementParticipants,
  participantRows,
  type SettlementLine,
} from '@/components/settlements/settlement-participants';
import { PayoutBreakdownSkeleton, PayoutBreakdownView, type PayoutBreakdown } from '@/components/settlements/payout-breakdown';
import { LenderDebtNotice } from '@/components/settlements/lender-debt-notice';
import { UnsoldStockPrompt } from '@/components/settlements/unsold-stock-prompt';
import { LeaveInDialog } from '@/components/settlements/leave-in-dialog';
import { Dialog } from '@/components/ui/dialog';
// ─── Types ────────────────────────────────────────────────────────────
interface Settlement {
  id: string;
  status: string;
  cycle?: { id: string; code: string; status: string };
  revenueEgp?: string | null;
  cogsEgp?: string | null;
  expensesEgp?: string | null;
  grossProfitEgp?: string | null;
  unsoldValueEgp?: string | null;
  unitsSold?: string | null;
  unitsRemaining?: string | null;
  calculatedAt?: string | null;
  lines: SettlementLine[];
  /** The payout line by line, from the settlement's own figures (§8, L7). */
  breakdown?: PayoutBreakdown;
}

const STATUS_STYLE: Record<string, string> = {
  DRAFT: 'bg-warning/10 text-warning',
  APPROVED: 'bg-info/10 text-info',
  PAID: 'bg-success/10 text-success',
  REVERSED: 'bg-destructive/10 text-destructive',
};

type SettlementPermissions = { calculate: boolean; approve: boolean; pay: boolean; reverse: boolean };

// ─── Page ─────────────────────────────────────────────────────────────
export default function SettlementsPage() {
  const codeLabel = useCodeLabel();
  const apiError = useApiError();
  const t = useTranslations('settlementsPage');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  // The cycle to calculate lives in the address (`?view=settlements&cycle=<id>`), so the
  // Settlement button on a cycle's page lands here with that cycle already chosen
  // (owner 2026-10-19). A cycle picked here stays picked when the address names none.
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlCycle = searchParams.get('cycle') ?? '';
  const [pickedCycle, setPickedCycle] = useState('');
  const selectedCycle = urlCycle || pickedCycle;
  const setSelectedCycle = (next: string) => {
    setPickedCycle(next);
    const q = new URLSearchParams(searchParams.toString());
    if (next) q.set('cycle', next);
    else q.delete('cycle');
    const query = q.toString();
    // Only the address changes, so there is no server to wait for (owner 2026-12-23).
    window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
  };
  const [focusedId, setFocusedId] = useState('');
  const [warnings, setWarnings] = useState<SettlementWarning[]>([]);
  // An investor reads their cycles' settlements and their own line; every
  // write here is a partner's (R1b). Each flag mirrors its endpoint's @Roles.
  const may: SettlementPermissions = {
    calculate: useCan('settlement.calculate'),
    approve: useCan('settlement.approve'),
    pay: useCan('settlement.pay'),
    reverse: useCan('settlement.reverse'),
  };

  const { items: settlements, capped, isLoading } = useAllRecords(['settlements'], '/settlements');

  // The default page size hid older cycles, which are exactly the ones ready
  // to settle. Every cycle, the same list the cycles page reads.
  const { items: cycles } = useAllRecords(['cycles'], '/cycles', undefined, {
    enabled: may.calculate,
  });
  const remainderLabel = useRemainderLabel();

  // Settlements is a tab of Partners (2026-10-18), so the Partners tab's
  // figures — payouts, profit earned, running costs taken — are usually in
  // the cache already, and they change with every approve, pay and reverse.
  // Refreshing the settlements alone left that tab showing "Nothing paid out
  // yet" for a minute after a payout.
  //
  // Those queries are cancelled first. Opening this tab starts a participation
  // request, slow once there are hundreds of cycles (2.4 s on CI), so it can
  // still be in flight when Mark paid lands — with the server's pre-payout
  // answer. TanStack never cancels a query's first fetch to refetch it (it only
  // does so once the query holds data); invalidating, even with refetchType
  // 'all', joins that request and stores its answer as fresh. The Partners tab
  // then showed no payout for the office's minute of staleTime (TC-RC-01, CI
  // runs 41416019717 and 41436878046). refetchType 'all' because that tab is
  // usually unmounted here, and an inactive query would only be marked.
  const refetchNow = async (queryKey: string[]) => {
    await queryClient.cancelQueries({ queryKey });
    await queryClient.invalidateQueries({ queryKey, refetchType: 'all' });
  };
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['settlements'] }),
      queryClient.invalidateQueries({ queryKey: ['partner-accounts'] }),
      refetchNow(['users', 'participation']),
      refetchNow(['running-costs']),
      queryClient.invalidateQueries({ queryKey: ['cycles'] }),
      // The cycle's own page, usually unmounted here and fresh for a minute:
      // its status, its settlement (the "Main part settled" pill), and its
      // remainder — funded by Mark paid, "to come" again on a reversal (§8,
      // 2026-12-01; e2e TC-REM-01 found the page showing Selling after the pay).
      refetchNow(['cycle']),
      refetchNow(['cycle-remainder']),
      // A payout takes what was taken off it (§8): the cycle's Take money card says so.
      queryClient.invalidateQueries({ queryKey: ['take-money'] }),
    ]);

  const onError = (e: unknown) => addToast(apiError(e, tc('operationFailed')), 'error');

  const calcMutation = useMutation({
    mutationFn: (cycleId: string) => api.post(`/settlements/calculate/${cycleId}`).then((r) => r.data),
    onSuccess: async (data: { data?: { id: string }; warnings?: SettlementWarning[] }) => {
      setFocusedId(data?.data?.id ?? '');
      setWarnings(data?.warnings ?? []);
      await refresh();
      addToast(t('calculated'), 'success');
    },
    onError,
  });

  // Reversing needs a reason from the person doing it; paying sometimes needs
  // an explicit decision about stock still on the shelf. Both are held here
  // while the dialog is open.
  const [reversing, setReversing] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  // `attempt` keys the prompt, so a second refusal after moving only some of
  // the leftovers opens it fresh rather than still saying "moved, try again".
  const [stockPrompt, setStockPrompt] = useState<{
    id: string;
    message: string;
    cycleId?: string;
    cycleCode?: string;
    remainder?: boolean;
    attempt: number;
    /** Partners leaving their payout in their account (§8, 2026-10-25), kept for the retry. */
    leaveIn?: string[];
  } | null>(null);
  // Mark paid with some payouts left in partners' accounts (§8, 2026-10-25).
  const [leaveInFor, setLeaveInFor] = useState<string | null>(null);

  const actionMutation = useMutation({
    // Each endpoint takes its OWN body, and the API rejects anything else
    // outright (`property reason should not exist`). Sending one shape to all
    // three made Mark paid fail every time it was pressed.
    mutationFn: ({ id, action, body }: { id: string; action: string; body?: unknown }) =>
      api.post(`/settlements/${id}/${action}`, body ?? {}),
    onSuccess: async () => {
      await refresh();
      setReversing(null);
      setReverseReason('');
      setStockPrompt(null);
      addToast(t('updated'), 'success');
    },
    onError,
  });

  const payMutation = useMutation({
    mutationFn: ({
      id,
      acceptRemainingStock,
      leaveIn,
    }: {
      id: string;
      acceptRemainingStock?: boolean;
      leaveIn?: string[];
    }) =>
      api.post(`/settlements/${id}/pay`, {
        ...(acceptRemainingStock ? { acceptRemainingStock } : {}),
        ...(leaveIn && leaveIn.length > 0 ? { leaveInPartnerUserIds: leaveIn } : {}),
      }),
    onSuccess: async () => {
      await refresh();
      setStockPrompt(null);
      setLeaveInFor(null);
      addToast(t('paid'), 'success');
    },
    onError: (e: AxiosError<{ error?: { code?: string; params?: Record<string, unknown> } }>, variables) => {
      // Closing a cycle that still holds stock writes that cost off, so the API
      // refuses until it is asked for deliberately. Ask, rather than showing a
      // refusal the person cannot act on.
      //
      // Matched on the error code, not on the message. This used to test the
      // message against /still holds|remaining/, which stops matching the
      // moment the message is read in Arabic — and the prompt this opens is
      // the only way to complete the close, so the reader would have been
      // stuck with a refusal and no way past it.
      const code = e?.response?.data?.error?.code;
      if (!variables.acceptRemainingStock && code === 'CYCLE_HAS_UNSOLD_STOCK') {
        // The cycle, so the prompt can offer to move its leftovers instead (L5).
        const params = e?.response?.data?.error?.params ?? {};
        const settlement = list.find((x) => x.id === variables.id);
        setStockPrompt((prev) => ({
          id: variables.id,
          message: apiError(e, tc('error')),
          cycleId: typeof params.cycleId === 'string' ? params.cycleId : settlement?.cycle?.id,
          cycleCode: typeof params.cycle === 'string' ? params.cycle : settlement?.cycle?.code,
          remainder: params.remainder === 1,
          attempt: (prev?.attempt ?? 0) + 1,
          leaveIn: variables.leaveIn,
        }));
        setLeaveInFor(null);
        return;
      }
      onError(e);
    },
  });

  const onAction = (id: string, action: string) => {
    if (action === 'pay') return payMutation.mutate({ id });
    if (action === 'payLeaveIn') return setLeaveInFor(id);
    if (action === 'reverse') {
      setReverseReason('');
      setReversing(id);
      return;
    }
    actionMutation.mutate({ id, action });
  };

  const list: Settlement[] = Array.isArray(settlements) ? settlements : [];
  // A cycle's open remainder is settled like any cycle (§8, 2026-12-01): its
  // own option, so "Settle the remainder" lands here with it chosen.
  const cycleList = cycleChoices(Array.isArray(cycles) ? (cycles as CycleListRow[]) : [], remainderLabel);
  // An address naming a cycle that is not in the list (deleted, mistyped) picks nothing,
  // rather than a blank picker whose Calculate would answer "not found".
  const chosenCycle = cycleList.some((c) => c.id === selectedCycle) ? selectedCycle : '';

  const busy = calcMutation.isPending || actionMutation.isPending || payMutation.isPending;
  const current =
    list.find((s) => s.id === focusedId && (!selectedCycle || s.cycle?.id === selectedCycle)) ??
    list.find((s) => s.cycle?.id === selectedCycle) ??
    (chosenCycle ? undefined : list[0]);
  const choose = (cycle: string, id = '') => {
    setFocusedId(id);
    setWarnings([]);
    setSelectedCycle(cycle);
  };
  return (
    <div className="space-y-5">
      <PhoneCluster className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Scale className="h-6 w-6 text-primary" /> {t('title')}
        </h1>

        {may.calculate && (
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            <label htmlFor="cycle-select" className="sr-only">
              {t('selectCycle')}
            </label>
            <Select
              id="cycle-select"
              className="min-w-0 flex-1 sm:w-64 sm:flex-none"
              value={chosenCycle}
              disabled={busy}
              onChange={(next) => choose(next)}
              placeholder={t('selectCycle')}
              searchPlaceholder={tph('searchCycles')}
              options={cycleList.map((c) => ({
                value: c.id,
                label: c.label,
                hint: [
                  c.originType && codeLabel('originType', c.originType),
                  c.status && codeLabel('cycleStatus', c.status),
                ]
                  .filter(Boolean)
                  .join(' · '),
              }))}
            />
            <button
              type="button"
              onClick={() => calcMutation.mutate(chosenCycle)}
              disabled={!chosenCycle || busy}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap px-4 py-2 rounded-lg text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {calcMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Calculator className="h-4 w-4" />
              )}
              {t('calculate')}
            </button>
          </div>
        )}
      </div>

      <SettlementWarnings warnings={warnings} />

      <ListCapNotice capped={capped} count={settlements.length} />
      </PhoneCluster>
      <PhoneSheet className="space-y-5">
      {isLoading ? (
        <SettlementsSkeleton showSplit={may.calculate} />
      ) : !list.length ? (
        <div className="bg-card rounded-xl border border-border">
          <EmptyState icon={Scale} title={t('empty')} description={t('emptyHint')} />
        </div>
      ) : (
        <div className={settlementLayout}>
          <div className={settlementRail}>
            {list.map((s) => {
              const active = current?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid="settlement-choice"
                  data-cycle={s.cycle?.code}
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => choose(s.cycle?.id ?? '', s.id)}
                  className={cn(
                    'block w-full cursor-pointer border-s-[3px] p-4 text-start focus-visible:outline-offset-[-3px]',
                    active ? 'border-s-primary bg-primary/5' : 'border-s-transparent hover:bg-muted',
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <bdi dir="ltr" className="font-mono text-sm font-bold">
                      {s.cycle?.code ?? '—'}
                    </bdi>
                    <span className={cn('rounded-full px-2 py-1 text-xs font-semibold', STATUS_STYLE[s.status])}>
                      {codeLabel('settlementStatus', s.status)}
                    </span>
                  </span>
                  <span className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                    {t('profit')}
                    <span
                      className={cn(
                        'text-sm font-bold tabular-nums',
                        Number(s.grossProfitEgp) < 0 ? 'text-destructive' : 'text-foreground',
                      )}
                    >
                      {s.grossProfitEgp == null ? '—' : <Money value={s.grossProfitEgp} />}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {current ? (
            <SettlementCard
              key={current.id}
              settlement={current}
              t={t}
              may={may}
              onAction={(action) => onAction(current.id, action)}
              busy={busy}
            />
          ) : (
            <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              {t('chooseFirst')}
            </div>
          )}
        </div>
      )}

      {/* Reversing writes balancing ledger entries; the reason travels with them
          and into the audit log, so it has to come from the person reversing. */}
      {reversing && (
        <Dialog
          title={t('reverse')}
          onClose={() => setReversing(null)}
          footer={
            <>
              <button data-dialog-cancel=""
                type="button"
                onClick={() => setReversing(null)}
                className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg"
              >
                {tc('cancel')}
              </button>
              <button
                type="submit"
                form="settlements-1-form"
                disabled={actionMutation.isPending}
                className="px-4 py-2 text-sm bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive/90 disabled:opacity-50 inline-flex items-center gap-2"
              >
                {actionMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {t('reverse')}
              </button>
            </>
          }
        >
          <ValidatedForm
            id="settlements-1-form"
            onSubmit={(e) => {
              e.preventDefault();
              actionMutation.mutate({
                id: reversing,
                action: 'reverse',
                body: { reason: reverseReason.trim() },
              });
            }}
            className="space-y-4"
          >
            <div>
              <label htmlFor="reverse-reason" className="block text-sm font-medium text-foreground mb-1">
                {t('reverseReason')}
                <span className="text-destructive ms-1">*</span>
              </label>
              <textarea
                id="reverse-reason"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                required
                minLength={3}
                rows={3}
                placeholder={t('reverseReasonHint')}
                className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
          </ValidatedForm>
        </Dialog>
      )}

      {leaveInFor &&
        (() => {
          const s = list.find((x) => x.id === leaveInFor);
          return s ? (
            <LeaveInDialog
              cycleCode={s.cycle?.code ?? ''}
              lines={s.lines}
              paying={payMutation.isPending}
              onPay={(leaveIn) => payMutation.mutate({ id: s.id, leaveIn })}
              onClose={() => setLeaveInFor(null)}
            />
          ) : null;
        })()}

      {/* Unsold stock keeps its cost with the cycle, so closing writes it off —
          or its leftovers move to another cycle at their cost (L5). */}
      {stockPrompt && (
        <UnsoldStockPrompt
          key={stockPrompt.attempt}
          message={stockPrompt.message}
          cycleId={stockPrompt.cycleId}
          cycleCode={stockPrompt.cycleCode}
          remainder={stockPrompt.remainder}
          paying={payMutation.isPending}
          onPay={(accept) =>
            payMutation.mutate({
              id: stockPrompt.id,
              acceptRemainingStock: accept || undefined,
              leaveIn: stockPrompt.leaveIn,
            })
          }
          onClose={() => setStockPrompt(null)}
        />
      )}
      </PhoneSheet>
    </div>
  );
}

// ─── Card ─────────────────────────────────────────────────────────────
/** Cards the list shows while it loads: each is tall, so two fill the screen. */
const settlementLayout = 'grid min-w-0 items-start gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[17.5rem_minmax(0,1fr)]';

const settlementRail = 'scrollbar-clean max-h-60 overflow-y-auto rounded-xl border border-border bg-card divide-y divide-border lg:max-h-[70vh]';

function SettlementsSkeleton({ showSplit }: { showSplit: boolean }) {
  return (
    <SkeletonRegion className={settlementLayout} testId="settlements-skeleton">
      <div className={settlementRail}>
        {repeat(5, (i) => (
          <div key={i} className="space-y-2 p-4">
            <div className="flex justify-between"><SkeletonText className="w-16" /><Skeleton className="h-6 w-20 rounded-full" /></div>
            <div className="flex justify-between"><SkeletonText size="xs" className="w-12" /><SkeletonText className="w-20" /></div>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border p-4 sm:px-5">
          <SkeletonText className="w-36" /><Skeleton className="h-9 w-24" />
        </div>
        <div className="@container space-y-3 p-4 sm:p-5">
          <SkeletonText className="w-32" lineClassName="mb-4" />
          {repeat(4, (i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 @lg:grid-cols-[9rem_minmax(0,1fr)_10rem]">
              <SkeletonText className="w-24" />
              <Skeleton className="col-span-2 row-start-2 h-3 @lg:col-span-1 @lg:col-start-2 @lg:row-start-1 @lg:h-5" />
              <SkeletonText className="w-20" lineClassName="justify-end" />
            </div>
          ))}
        </div>
        <div className="bg-muted/40 px-5 py-3"><SkeletonText size="xs" className="w-44" /></div>
        {showSplit && (
          <div className="space-y-3 border-y border-border p-4 sm:p-5">
            <SkeletonText className="w-28" /><Skeleton className="h-5" /><SkeletonText size="xs" className="w-2/3" />
          </div>
        )}
        <div className="divide-y divide-border">
          {repeat(3, (i) => (
            <div key={i} className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-5">
              <SkeletonText className="w-24" lineClassName="col-span-2 md:col-span-1" />
              {repeat(4, (j) => (
                <div key={j}>
                  <SkeletonText size="xs" className="w-14" lineClassName="md:hidden" />
                  <SkeletonText className="w-16" />
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="border-t border-border"><PayoutBreakdownSkeleton /></div>
      </div>
    </SkeletonRegion>
  );
}

function SettlementCard({
  settlement: s,
  may,
  onAction,
  busy,
  t,
}: {
  settlement: Settlement;
  may: SettlementPermissions;
  onAction: (action: string) => void;
  busy: boolean;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
}) {
  const codeLabel = useCodeLabel();
  const tAccounts = useTranslations('accounts');
  const { formatNumber } = useNumberFormat();

  const remaining = Number(s.unitsRemaining ?? 0);

  return (
    <div
      data-testid="settlement-card"
      data-cycle={s.cycle?.code}
      className="bg-card rounded-xl border border-border overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-border">
        <div className="flex min-w-0 items-center gap-3">
          <span dir="ltr" className="font-mono text-sm text-foreground whitespace-nowrap">
            {s.cycle?.code ?? '—'}
          </span>
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
              STATUS_STYLE[s.status] ?? 'bg-muted text-muted-foreground'
            }`}
          >
            {codeLabel('settlementStatus', s.status)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {may.approve && s.status === 'DRAFT' && (
            <ActionButton onClick={() => onAction('approve')} busy={busy} icon={CheckCircle2}>
              {t('approve')}
            </ActionButton>
          )}
          {may.pay && s.status === 'APPROVED' && (
            <ActionButton onClick={() => onAction('pay')} busy={busy} icon={Wallet}>
              {t('markPaid')}
            </ActionButton>
          )}
          {may.pay && s.status === 'APPROVED' && (
            <ActionButton onClick={() => onAction('payLeaveIn')} busy={busy} icon={Wallet}>
              {tAccounts('payLeaveIn')}
            </ActionButton>
          )}
          {may.reverse && s.status !== 'REVERSED' && (
            <ActionButton onClick={() => onAction('reverse')} busy={busy} icon={RotateCcw} tone="danger">
              {t('reverse')}
            </ActionButton>
          )}
        </div>
      </div>

      {s.cycle && s.status === 'DRAFT' && <LenderDebtNotice cycleId={s.cycle.id} />}
      <SettlementWaterfall figures={s} />
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs',
          remaining > 0 ? 'bg-warning/10 text-warning' : 'bg-muted/40 text-muted-foreground',
        )}
      >
        <span className="flex items-center gap-2">
          {t('unsoldStock')} {s.unsoldValueEgp == null ? '—' : <Money value={s.unsoldValueEgp} className="font-bold" />}
        </span>
        {remaining > 0 && <span>{t('unsoldWarning', { units: formatNumber(remaining) })}</span>}
      </div>
      {may.calculate && <ProfitSplit rows={participantRows(s.lines ?? [])} />}

      {/* Participants */}
      <SettlementParticipants
        lines={s.lines ?? []}
        cycleCode={s.cycle?.code}
        projectedRunningCosts={
          s.status === 'DRAFT' || s.status === 'APPROVED'
            ? Object.fromEntries(
                (s.breakdown?.participants ?? []).map((p) => [p.participantId, Number(p.runningCostsEgp)]),
              )
            : undefined
        }
      />

      {/* Line by line, before approving, approved and paid (§8, L7). */}
      {s.breakdown && (
        <div className="border-t border-border">
          <PayoutBreakdownView
            breakdown={s.breakdown}
            status={s.status}
            names={Object.fromEntries(participantRows(s.lines ?? []).map((r) => [r.key, r.name ?? '']))}
          />
        </div>
      )}

      <p className="px-5 py-2 text-[11px] text-muted-foreground border-t border-border">{t('footnote')}</p>
    </div>
  );
}

function ActionButton({
  onClick,
  busy,
  icon: Icon,
  children,
  tone,
}: {
  onClick: () => void;
  busy: boolean;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  tone?: 'danger';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
        tone === 'danger'
          ? 'border border-destructive/30 text-destructive hover:bg-destructive/10'
          : 'bg-primary text-primary-foreground hover:bg-primary/90'
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      {children}
    </button>
  );
}
