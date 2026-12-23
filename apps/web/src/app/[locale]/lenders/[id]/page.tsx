'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EntityDialog } from '@/components/entities/entity-dialog';
import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { ExchangeAmount, exchangeResult, useExchangeWords } from '@/components/lenders/exchange-result';
import {
  PlanDialog,
  ReasonDialog,
  RecordRepaymentDialog,
  useFinancingLabel,
  type FinancingView,
} from '@/components/lenders/lender-dialogs';
import {
  Amounts,
  FIGURES,
  FigureCard,
  FigureCardSkeleton,
  InPounds,
  Pill,
  type LenderStanding,
} from '@/components/lenders/lender-standing';
import { BackLink } from '@/components/ui/back-link';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { EffectBar } from '@/components/ui/form-parts';
import { Banknote, CalendarClock, Edit, HandCoins, RotateCcw, Trash2 } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import type { Outcome } from '@/components/ui/outcome-list';
import { Skeleton, SkeletonRegion, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { useDateFormat } from '@/lib/dates';
import { formatMoney, formatNumber } from '@/lib/numbers';

/**
 * One friend who paid suppliers for us (BUSINESS_LOGIC §18): everything they
 * paid for, each repayment with the day's rate and what it cleared, the plan,
 * and what is still owed — in their currency, which is what the debt is.
 */
interface LenderDetail extends LenderStanding {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  financings: FinancingView[];
}

type Repayment = FinancingView['repayments'][number];

type Dialog =
  | { kind: 'repay'; among: FinancingView[] }
  | { kind: 'plan'; financing: FinancingView }
  | { kind: 'reverse'; financing: FinancingView; repayment: Repayment }
  | { kind: 'remove'; financing: FinancingView }
  | { kind: 'cancelPlan'; financing: FinancingView; plan: NonNullable<FinancingView['plan']> }
  | { kind: 'edit' }
  | { kind: 'delete' };

const CARD = 'overflow-hidden rounded-xl border border-border bg-card';
const TWO_COLUMNS = 'grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]';
const HEADER_BUTTON =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors sm:min-h-10';

export default function LenderPage() {
  const t = useTranslations('lenders');
  const { id, locale } = useParams<{ id: string; locale: string }>();
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // A removed payment is history, not a debt: hidden until asked for, so it
  // does not read as a second payment beside the one that replaced it
  // (owner, 2026-10-16).
  const [showRemoved, setShowRemoved] = useState(false);
  const close = () => setDialog(null);
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const apiError = useApiError();
  const mayEdit = useCan('lender.edit');
  const mayDelete = useCan('lender.delete');
  const mayRepay = useCan('lender.repay');

  // Correcting their name or phone (owner, 2026-10-18); the money is untouched.
  const updateMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put(`/lenders/${id}`, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lender', id] });
      void queryClient.invalidateQueries({ queryKey: ['lenders'] });
      close();
      addToast(t('updateSuccess'), 'success');
    },
    onError: (e) => addToast(apiError(e, t('updateFailed')), 'error'),
  });

  // Only while nothing they paid still stands; the API says so if it does.
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/lenders/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lenders'] });
      queryClient.removeQueries({ queryKey: ['lender', id] });
      addToast(t('deleteSuccess'), 'success');
      router.push(`/${locale}/lenders`);
    },
    onError: (e) => addToast(apiError(e, t('deleteFailed')), 'error'),
  });

  const { data, isLoading, isError } = useQuery<LenderDetail>({
    queryKey: ['lender', id],
    queryFn: () => api.get(`/lenders/${id}`).then((r) => r.data.data ?? r.data),
    retry: false,
  });

  const back = <BackLink onClick={() => router.push(`/${locale}/lenders`)} label={t('back')} />;

  if (isLoading) return <LenderDetailSkeleton back={back} />;
  if (isError || !data) {
    return (
      <div className="rounded-xl border border-border bg-card">
        <EmptyState
          title={t('notFoundTitle')}
          description={t('notFoundHint')}
          action={{ label: t('back'), href: '/lenders' }}
        />
      </div>
    );
  }

  const standing = data.financings.filter((f) => !f.removedAt);
  const removedOnes = data.financings.filter((f) => f.removedAt);
  const open = standing.filter((f) => Number(f.owed) > 0);
  const planned = standing.filter((f) => f.plan || Number(f.owed) > 0);

  return (
    <div className="space-y-6">
      <PhoneCluster className="space-y-4">
        {/* On its own row: first in the cluster, the name would share a phone's width with three buttons. */}
        <div>{back}</div>
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold text-foreground">
              <LatinText>{data.name}</LatinText>
            </h1>
            {(data.phone || data.notes) && (
              <p className="text-sm text-muted-foreground">
                {data.phone && <span dir="ltr">{data.phone}</span>}
                {data.phone && data.notes && ' · '}
                {/* Typed in either language: isolated, so an English note's full
                    stop stays at its end on the Arabic page (UI audit 2026-11, M5). */}
                {data.notes && <LatinText>{data.notes}</LatinText>}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mayDelete && (
              <button
                type="button"
                data-testid="delete-action"
                onClick={() => setDialog({ kind: 'delete' })}
                title={tc('delete')}
                aria-label={tc('delete')}
                className="inline-flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive sm:size-10"
              >
                <Trash2 className="size-4.5" />
              </button>
            )}
            {mayEdit && (
              <button
                type="button"
                data-testid="edit-action"
                onClick={() => setDialog({ kind: 'edit' })}
                className={`${HEADER_BUTTON} border border-border bg-card text-foreground hover:bg-muted`}
              >
                <Edit className="size-4" /> {tc('edit')}
              </button>
            )}
            {mayRepay && open.length > 0 && (
              <button
                type="button"
                data-testid="record-repayment"
                onClick={() => setDialog({ kind: 'repay', among: open })}
                className="main-button inline-flex cursor-pointer items-center justify-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Banknote className="size-4.5" /> {t('recordRepayment')}
              </button>
            )}
          </div>
        </div>
      </PhoneCluster>

      <PhoneSheet>
        {standing.length > 0 && <Figures of={data} standing={standing} />}

        <div className={planned.length > 0 ? TWO_COLUMNS : 'space-y-4'}>
          <div className="min-w-0 space-y-4">
            {standing.length === 0 ? (
              <div className={CARD}>
                <EmptyState icon={HandCoins} title={t('noFinancings')} description={t('noFinancingsHint')} />
              </div>
            ) : (
              standing.map((f) => <FinancingCard key={f.id} f={f} locale={locale} onOpen={setDialog} />)
            )}

            {removedOnes.length > 0 && (
              <div className="space-y-3">
                <button
                  type="button"
                  data-testid="toggle-removed"
                  aria-expanded={showRemoved}
                  onClick={() => setShowRemoved((v) => !v)}
                  className="min-h-11 cursor-pointer text-sm font-semibold text-primary hover:underline sm:min-h-0"
                >
                  {showRemoved ? t('hideRemoved') : t('showRemoved', { count: removedOnes.length })}
                </button>
                {showRemoved &&
                  removedOnes.map((f) => <FinancingCard key={f.id} f={f} locale={locale} onOpen={setDialog} />)}
              </div>
            )}
          </div>
          {planned.length > 0 && (
            <div className="min-w-0 space-y-4">
              {planned.map((f) => (
                <PlanCard key={f.id} f={f} named={standing.length > 1} onOpen={setDialog} />
              ))}
            </div>
          )}
        </div>
      </PhoneSheet>

      <Dialogs dialog={dialog} close={close} lender={data.name} />

      {dialog?.kind === 'edit' && (
        <EntityDialog
          entity="lender"
          formId="lender-edit-form"
          title={t('edit')}
          submitLabel={tc('save')}
          record={data}
          busy={updateMutation.isPending}
          onClose={close}
          onSave={(payload) => updateMutation.mutateAsync(payload)}
        />
      )}

      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title={t('delete')}
          name={<LatinText>{data.name}</LatinText>}
          outcomes={[
            { kind: 'goes', what: t('deleteGoes') },
            { kind: 'stays', what: t('deleteStays') },
          ]}
          blocked={standing.length > 0 ? t('deleteBlocked', { count: standing.length }) : null}
          confirmLabel={tc('delete')}
          pending={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutateAsync()}
          onClose={close}
        />
      )}
    </div>
  );
}

/** The pop-ups about their money; which one is open is the page's to keep. */
function Dialogs({ dialog, close, lender }: { dialog: Dialog | null; close: () => void; lender: string }) {
  const t = useTranslations('lenders');
  const locale = useLocale();
  const { formatDate } = useDateFormat();
  const label = useFinancingLabel();
  const money = (v: string, currency: string) => <Money value={v} currency={currency} />;

  switch (dialog?.kind) {
    case 'repay':
      return <RecordRepaymentDialog among={dialog.among} onClose={close} />;
    case 'plan':
      return <PlanDialog financing={dialog.financing} onClose={close} />;
    case 'reverse': {
      const { repayment: r, financing: f } = dialog;
      return (
        <ReasonDialog
          title={t('reverseTitle')}
          name={`${lender} · ${formatDate(r.paidOn)}`}
          outcomes={[
            { kind: 'goes', what: t.rich('reverseGoes', { amount: () => money(r.amountEgp, 'EGP') }) },
            { kind: 'returns', what: t.rich('reverseReturns', { amount: () => money(r.cleared, f.currency) }) },
            { kind: 'stays', what: t('reverseStays') },
          ]}
          note={t('reverseNote')}
          submitLabel={t('reverse')}
          endpoint={`/lender-repayments/${r.id}/reverse`}
          successMessage={t('reverseDone')}
          onClose={close}
          testId="reverse-repayment-dialog"
        />
      );
    }
    case 'remove': {
      const f = dialog.financing;
      const outcomes: Outcome[] = [
        { kind: 'goes', what: t.rich('removeGoes', { amount: () => money(f.amount, f.currency) }) },
        ...(f.plan ? [{ kind: 'stops', what: t('removeStops') } as const] : []),
        { kind: 'stays', what: t('removeStays') },
      ];
      return (
        <ReasonDialog
          title={t('removeTitle')}
          name={`${lender} · ${label(f)}`}
          outcomes={outcomes}
          submitLabel={t('remove')}
          endpoint={`/lender-financings/${f.id}/remove`}
          successMessage={t('removeDone')}
          onClose={close}
          testId="remove-payment-dialog"
        />
      );
    }
    case 'cancelPlan': {
      const { financing: f, plan } = dialog;
      const toCome = plan.instalments.filter((i) => Number(i.outstanding) > 0).length;
      const outcomes: Outcome[] = [
        { kind: 'stops', what: t('cancelPlanStops', { count: toCome }) },
        {
          kind: 'stays',
          what: t('cancelPlanStaysOwed', { amount: formatMoney(f.owed, { locale, currency: f.currency }) }),
        },
        ...(f.repayments.some((r) => !r.reversedAt) ? [{ kind: 'stays', what: t('cancelPlanStaysPaid') } as const] : []),
      ];
      return (
        <ReasonDialog
          title={t('cancelPlanTitle')}
          name={`${lender} · ${label(f)}`}
          outcomes={outcomes}
          submitLabel={t('cancelPlan')}
          endpoint={`/lender-plans/${plan.id}/cancel`}
          successMessage={t('planCancelled')}
          onClose={close}
          testId="cancel-plan-dialog"
        />
      );
    }
    default:
      return null;
  }
}

/** Still owed, repaid, and what the rate did to it. */
function Figures({ of, standing }: { of: LenderDetail; standing: FinancingView[] }) {
  const t = useTranslations('lenders');
  const exchange = useExchangeWords(of.exchangeDiffEgp);
  const result = exchangeResult(of.exchangeDiffEgp);
  // The two rates are the whole story only of one repayment on one payment;
  // of several, an average would be a figure nobody entered.
  const repayments = standing.flatMap((f) => f.repayments.filter((r) => !r.reversedAt));
  const rates =
    standing.length === 1 && repayments.length === 1
      ? t.rich('ratesCompared', {
          paid: () => <Rate value={repayments[0].rateToEgp} />,
          lent: () => <Rate value={standing[0].fxRateToEgp} />,
        })
      : exchange.hint;
  return (
    <div className={FIGURES}>
      <FigureCard testId="lender-owed" label={t('owed')} hint={<InPounds of={of} />} tone={of.owed.length > 0 ? 'plain' : 'quiet'}>
        {of.owed.length === 0
          ? t('nothingOwed')
          : of.owed.map((o) => <Money key={o.currency} value={o.owed} currency={o.currency} />)}
      </FigureCard>
      <FigureCard
        testId="lender-repaid"
        label={t('repaid')}
        tone={of.repaid.length > 0 ? 'plain' : 'quiet'}
        hint={of.repaid.length > 0 && t.rich('forPounds', { amount: () => <Money value={of.repaidEgp} currency="EGP" /> })}
      >
        {of.repaid.length > 0 ? <Amounts of={of.repaid} /> : t('nothingRepaid')}
      </FigureCard>
      <FigureCard
        testId="lender-rate-result"
        label={result === 'gain' ? t('gainedOnRate') : t('lostToRate')}
        tone={{ loss: 'bad', gain: 'good', none: 'quiet' }[result] as 'bad' | 'good' | 'quiet'}
        hint={result !== 'none' && rates}
      >
        {result === 'none' ? t('nothingLost') : <Money value={of.exchangeDiffEgp.replace('-', '')} currency="EGP" />}
      </FigureCard>
    </div>
  );
}

/** "50.40", and "12.5555" where the rate was that fine. */
function Rate({ value }: { value: string }) {
  const locale = useLocale();
  return <span dir="ltr">{formatNumber(value, { locale, minimumFractionDigits: 2, maximumFractionDigits: 4 })}</span>;
}

/** One thing they paid for: how much, how far it is repaid, and every repayment. */
function FinancingCard({ f, locale, onOpen }: { f: FinancingView; locale: string; onOpen: (d: Dialog) => void }) {
  const t = useTranslations('lenders');
  const { formatDate } = useDateFormat();
  const financingLabel = useFinancingLabel();
  // The financing's exchange result in words: a loss or a gain, and why.
  const exchange = useExchangeWords(f.exchangeDiffEgp);
  const mayRemove = useCan('lender.removeFinancing');
  const removed = Boolean(f.removedAt);
  const standing = f.repayments.filter((r) => !r.reversedAt);

  return (
    <section data-testid="financing-card" className={`${CARD} ${removed ? 'opacity-70' : ''}`}>
      <div className="space-y-2.5 p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
            <span className="font-semibold text-foreground">{t('paidFor')}</span>
            <span className="font-mono text-foreground" dir="ltr">{financingLabel(f)}</span>
            <span className="text-muted-foreground">·</span>
            <Link
              href={`/${locale}/cycles/${f.cycle.id}/details`}
              className="font-mono text-muted-foreground underline-offset-2 hover:text-primary hover:underline"
              dir="ltr"
            >
              {f.cycle.code}
            </Link>
            {removed && <Pill tone="plain">{t('removed')}</Pill>}
          </p>
          <p className="shrink-0 text-sm font-bold text-foreground">
            <Money value={f.amount} currency={f.currency} />
          </p>
        </div>
        {!removed && <EffectBar parts={[{ value: f.repaidPercent, tone: 'good' }]} total={100} />}
        <p className="text-sm text-muted-foreground">
          {!removed && <>{t('percentRepaid', { percent: f.repaidPercent })} · </>}
          {formatDate(f.paidOn)} ·{' '}
          {t.rich('poundsAtRate', {
            amount: () => <Money value={f.amountEgp} currency="EGP" />,
            rate: () => <Rate value={f.fxRateToEgp} />,
          })}
        </p>
        {!removed && (
          <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
            <span>
              {t('owed')}{' '}
              <span data-testid="financing-owed" className="font-semibold text-foreground">
                <Money value={f.owed} currency={f.currency} />
              </span>
            </span>
            {standing.length > 0 && (
              <>
                <span>
                  {t('pounds')} <Money value={f.paidEgp} currency="EGP" className="font-semibold text-foreground" />
                </span>
                <span data-testid="financing-exchange-diff" title={exchange.hint ?? undefined}>
                  {exchange.label} <ExchangeAmount diffEgp={f.exchangeDiffEgp} className="font-semibold" />
                </span>
              </>
            )}
          </p>
        )}
      </div>

      <div className="border-t border-border">
        {f.repayments.length === 0 ? (
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2">
            <p className="text-sm text-muted-foreground">{t('noRepayments')}</p>
            {!removed && mayRemove && <RemoveButton onClick={() => onOpen({ kind: 'remove', financing: f })} />}
          </div>
        ) : (
          <ul className="divide-y divide-border" aria-label={t('repayments')}>
            {f.repayments.map((r) => (
              <RepaymentRow
                key={r.id}
                r={r}
                currency={f.currency}
                onReverse={() => onOpen({ kind: 'reverse', financing: f, repayment: r })}
              />
            ))}
            {!removed && mayRemove && standing.length === 0 && (
              <li className="flex justify-end px-4 py-2">
                <RemoveButton onClick={() => onOpen({ kind: 'remove', financing: f })} />
              </li>
            )}
          </ul>
        )}
      </div>
    </section>
  );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
  const t = useTranslations('lenders');
  return (
    <button
      type="button"
      data-testid="remove-payment"
      onClick={onClick}
      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-destructive/10 sm:min-h-9"
    >
      <Trash2 className="h-4 w-4" /> {t('remove')}
    </button>
  );
}

/** What it cleared, the day and the pounds at that day's rate, and what the rate cost. One reversed keeps its place, struck out. */
function RepaymentRow({ r, currency, onReverse }: { r: Repayment; currency: string; onReverse: () => void }) {
  const t = useTranslations('lenders');
  const { formatDate } = useDateFormat();
  const mayReverse = useCan('lender.reverseRepayment');
  const struck = r.reversedAt ? 'line-through' : '';
  return (
    <li data-testid="repayment-row" className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <p className={`text-sm font-semibold ${r.reversedAt ? 'text-muted-foreground' : 'text-foreground'} ${struck}`}>
          {t.rich('clearedAmount', { amount: () => <Money value={r.cleared} currency={currency} /> })}
        </p>
        <p className={`text-sm text-muted-foreground ${struck}`}>
          {formatDate(r.paidOn)} ·{' '}
          {t.rich('poundsAtRate', {
            amount: () => <Money value={r.amountEgp} currency="EGP" />,
            rate: () => <Rate value={r.rateToEgp} />,
          })}
        </p>
        {r.reversedAt && (
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {r.reversalReason ? t('reversedBecause', { reason: r.reversalReason }) : t('reversed')}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3">
        {exchangeResult(r.exchangeDiffEgp) !== 'none' && (
          <ExchangeAmount diffEgp={r.exchangeDiffEgp} className={`text-sm font-semibold ${struck}`} />
        )}
        {!r.reversedAt && mayReverse && (
          <button
            type="button"
            onClick={onReverse}
            data-testid="reverse-repayment"
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:min-h-9"
          >
            <RotateCcw className="size-4" /> {t('reverse')}
          </button>
        )}
      </div>
    </li>
  );
}

/** When it is to be repaid; or that nothing was agreed, and the way to agree it. */
function PlanCard({ f, named, onOpen }: { f: FinancingView; /** They paid for more than one thing: say which this is. */ named: boolean; onOpen: (d: Dialog) => void }) {
  const t = useTranslations('lenders');
  const { formatDate } = useDateFormat();
  const label = useFinancingLabel();
  const mayPlan = useCan('lender.plan');
  const mayCancel = useCan('lender.cancelPlan');
  const plan = f.plan;
  const nextId = plan?.instalments.find((i) => i.state === 'DUE' || i.state === 'UPCOMING')?.id;
  return (
    <section data-testid={plan ? 'lender-plan' : 'no-plan'} className={CARD}>
      <div className="flex min-h-15 items-center justify-between gap-3 px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{t('plan')}</h2>
          {named && <p className="font-mono text-xs text-muted-foreground" dir="ltr">{label(f)}</p>}
        </div>
        {plan && mayCancel && (
          <button
            type="button"
            onClick={() => onOpen({ kind: 'cancelPlan', financing: f, plan })}
            className="min-h-11 shrink-0 cursor-pointer rounded-lg px-2 text-sm font-semibold text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:min-h-9"
          >
            {t('cancelPlan')}
          </button>
        )}
        {!plan && mayPlan && (
          <button
            type="button"
            onClick={() => onOpen({ kind: 'plan', financing: f })}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted sm:min-h-9"
          >
            <CalendarClock className="h-4 w-4" /> {t('setPlan')}
          </button>
        )}
      </div>
      {plan ? (
        <ul className="divide-y divide-border border-t border-border">
          {plan.instalments.map((i) => (
            <li key={i.id} data-testid="plan-instalment" className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  <Money value={i.amount} currency={f.currency} />
                </p>
                <p className="text-sm text-muted-foreground">
                  {t('dueOnDate', { date: formatDate(i.dueOn) })}
                  {i.state !== 'PAID' && Number(i.paid) > 0 && (
                    <>
                      {' · '}
                      {t.rich('leftOfIt', { amount: () => <Money value={i.outstanding} currency={f.currency} /> })}
                    </>
                  )}
                </p>
              </div>
              <Pill tone={STATE_TONE[i.state] ?? (i.id === nextId ? 'next' : 'plain')}>
                {i.state === 'UPCOMING' && i.id === nextId ? t('next') : t(`state.${i.state}`)}
              </Pill>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">{t('noPlan')}</p>
      )}
    </section>
  );
}

const STATE_TONE = { PAID: 'good', OVERDUE: 'bad', DUE: 'next', UPCOMING: undefined } as const;

/** The page, traced: the name and buttons, the three figures, one payment with a repayment, and its plan. Change the page, change this. */
function LenderDetailSkeleton({ back }: { back: ReactNode }) {
  return (
    <div className="space-y-6">
      {/* The way back works while the rest is on its way. */}
      <PhoneCluster className="space-y-4">
        {/* On its own row: first in the cluster, the name would share a phone's width with three buttons. */}
        <div>{back}</div>
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="min-w-0 flex-1">
            <SkeletonText size="2xl" className="w-48" />
            <SkeletonText className="w-32" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="size-11 rounded-lg sm:size-10" />
            <Skeleton className="h-11 w-20 rounded-lg sm:h-10" />
            <Skeleton className="h-11 w-44 rounded-lg sm:h-10" />
          </div>
        </div>
      </PhoneCluster>
      <PhoneSheet>
        <SkeletonRegion className="space-y-6">
        <div className={FIGURES}>
          {repeat(3, (i) => (
            <FigureCardSkeleton key={i} hint />
          ))}
        </div>
        <div className={TWO_COLUMNS}>
          <section data-testid="skeleton-row" className={CARD}>
            <div className="space-y-2.5 p-4">
              <div className="flex items-start justify-between gap-3">
                <SkeletonText className="w-56 max-w-full" />
                <SkeletonText className="w-24" />
              </div>
              <Skeleton className="h-1.5 w-full rounded-full" />
              <SkeletonText className="w-64 max-w-full" />
              <SkeletonText className="w-72 max-w-full" />
            </div>
            <div className="min-h-14 border-t border-border px-4 py-2.5">
              <SkeletonText className="w-32" />
              <SkeletonText className="w-48" />
            </div>
          </section>
          <section className={CARD}>
            <div className="flex min-h-15 items-center px-4 py-2.5">
              <SkeletonText className="w-28" />
            </div>
            {repeat(2, (i) => (
              <div key={i} className="border-t border-border px-4 py-2.5">
                <SkeletonText className="w-24" />
                <SkeletonText className="w-32" />
              </div>
            ))}
          </section>
        </div>
        </SkeletonRegion>
      </PhoneSheet>
    </div>
  );
}
