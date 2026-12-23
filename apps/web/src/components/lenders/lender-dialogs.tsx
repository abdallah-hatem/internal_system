'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCurrencyRates } from '@/lib/currency-rates';
import { useToast } from '@/components/ui/toast';
import { Money } from '@/components/ui/money';
import { MoneyInput } from '@/components/ui/money-input';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldLabel, FieldMark, RowAction } from '@/components/ui/fields';
import { ValidatedForm } from '@/components/ui/validated-form';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { Dialog, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { BigAmountField, EffectBar, EffectPanel, EffectRow, FooterTotal, FormWithEffect } from '@/components/ui/form-parts';
import { OutcomeList, type Outcome } from '@/components/ui/outcome-list';
import { exchangeResult } from '@/components/lenders/exchange-result';
// A shop's contract and a friend's plan are split and dated by one rule (§7, §18).
import { addMonths, splitEqually } from '@/components/sales/contract-plan';
import { selectOnFocus } from '@/lib/select-on-focus';
import { businessToday, useDateFormat } from '@/lib/dates';
import { poundsFor, repaymentEffect } from '@/lib/lender-repayment';
import { formatAmount, formatMoney } from '@/lib/numbers';
import { useOneAtATime } from '@/lib/one-at-a-time';
import { cn } from '@/lib/utils';

/**
 * The dialogs a friend's loan needs (BUSINESS_LOGIC §18): record a repayment,
 * reverse one, remove their payment, agree or cancel a plan. Defined once and
 * opened from the lender's page; every one saves through the API, which owns
 * the arithmetic — the screen only shows what it was told.
 */

export interface FinancingView {
  id: string;
  lender: { id: string; name: string };
  /** Null for freight a partner paid himself for a UAE handover (§18, 2026-11-20). */
  purchaseOrder: { id: string; reference: string } | null;
  /** What it paid for: the order's reference, or "Freight handed over on …". */
  reference?: string;
  handover?: { id: string; handedOverOn: string; legId: string } | null;
  cycle: { id: string; code: string; status: string };
  currency: string;
  amount: string;
  fxRateToEgp: string;
  amountEgp: string;
  paidOn: string;
  removedAt: string | null;
  repaid: string;
  owed: string;
  /** How much of it is repaid, a whole percent. */
  repaidPercent: number;
  paidEgp: string;
  exchangeDiffEgp: string;
  repayments: {
    id: string;
    paidOn: string;
    amountEgp: string;
    rateToEgp: string;
    cleared: string;
    clearedAtOrderRateEgp: string;
    exchangeDiffEgp: string;
    reversedAt: string | null;
    reversalReason: string | null;
  }[];
  plan: null | {
    id: string;
    agreedOn: string;
    total: string;
    paid: string;
    remaining: string;
    overdue: string;
    isOverdue: boolean;
    instalments: {
      id: string;
      sequence: number;
      dueOn: string;
      amount: string;
      paid: string;
      outstanding: string;
      state: 'PAID' | 'DUE' | 'OVERDUE' | 'UPCOMING';
    }[];
  };
}

/**
 * What a lender's payment was for, in the reader's language: the order's
 * reference, or — freight a partner paid himself for a UAE handover (§18,
 * 2026-11-20) — "Freight handed over on 18 Nov 2026".
 */
export function useFinancingLabel() {
  const t = useTranslations('lenders');
  const { formatDate } = useDateFormat();
  return (f: Pick<FinancingView, 'purchaseOrder' | 'handover'>) =>
    f.handover ? t('freightHandedOver', { date: formatDate(f.handover.handedOverOn) }) : (f.purchaseOrder?.reference ?? '');
}

/** Every list a lender change touches, refreshed together. */
export function useRefreshLenderData() {
  const qc = useQueryClient();
  return () => {
    for (const key of [['lenders'], ['lender'], ['financing'], ['analytics'], ['landedCost'], ['ledger']]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  };
}

/**
 * Pounds paid to a friend on a day at that day's rate (owner 2026-12-24,
 * picture 16): the figure first, what it clears beside it. The rate starts as
 * the current one from the exchange-rate page and is theirs to change; once
 * typed, a later rates refresh never overwrites it. What pays it all off comes
 * from the server (`/quote`); what any other amount clears is the same
 * arithmetic, copied (`lib/lender-repayment.ts`).
 */
export function RecordRepaymentDialog({
  among,
  onClose,
}: {
  /** The payments of theirs still owed. More than one, and the form asks which: never chosen quietly (§18). */
  among: readonly FinancingView[];
  onClose: () => void;
}) {
  const t = useTranslations('lenders');
  const te = useTranslations('errors');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const locale = useLocale();
  const apiError = useApiError();
  const { addToast } = useToast();
  const refresh = useRefreshLenderData();
  const rates = useCurrencyRates();
  const label = useFinancingLabel();
  const once = useOneAtATime();

  const [chosen, setChosen] = useState(among.length === 1 ? among[0].id : '');
  const financing = among.find((f) => f.id === chosen);
  const currency = financing?.currency ?? '';

  // null until one is typed: until then the field shows the current rate, and
  // once typed, a rates refresh never overwrites it.
  const [typedRate, setTypedRate] = useState<string | null>(null);
  const current = rates[currency];
  const rate = typedRate ?? (current ? String(current) : '');
  const [paidOn, setPaidOn] = useState(businessToday());
  const [pounds, setPounds] = useState('');
  // Typed in their currency instead: the pounds follow it, and the rate.
  const [foreign, setForeign] = useState('');
  const amount = foreign === '' ? pounds : (poundsFor(foreign, rate) ?? '');
  const payPounds = (v: string) => {
    setForeign('');
    setPounds(v);
  };

  const rateNumber = Number(rate);
  const { data: quote } = useQuery<{ owed: string; settlingEgp: string }>({
    queryKey: ['lender', 'quote', chosen, rate],
    queryFn: () =>
      api.get(`/lender-financings/${chosen}/quote`, { params: { rateToEgp: rate } }).then((r) => r.data.data ?? r.data),
    enabled: chosen !== '' && Number.isFinite(rateNumber) && rateNumber > 0,
  });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post(`/lender-financings/${chosen}/repayments`, body),
    onSuccess: () => {
      refresh();
      addToast(t('repaymentRecorded'), 'success');
      onClose();
    },
    onError: (e) => addToast(apiError(e, t('repaymentFailed')), 'error'),
  });

  const effect = financing ? repaymentEffect(financing, amount, rate) : null;
  const settling = financing ? poundsFor(financing.owed, rate) : null;
  const next = financing?.plan?.instalments.find((i) => Number(i.outstanding) > 0);
  const nextPounds =
    financing && next ? poundsFor(Number(next.outstanding) < Number(financing.owed) ? next.outstanding : financing.owed, rate) : null;
  const plain = (v: string | number) => formatAmount(v, locale);

  return (
    <Dialog
      title={t('recordRepayment')}
      subtitle={financing ? t('repaymentFor', { lender: financing.lender.name, reference: label(financing) }) : among[0]?.lender.name}
      size="wide"
      busy={save.isPending}
      onClose={onClose}
      data-testid="record-repayment-dialog"
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={save.isPending} label={tc('cancel')} />
          <DialogPrimary form="record-repayment-form" pending={save.isPending} label={t('recordRepayment')} />
        </>
      }
    >
      <ValidatedForm
        id="record-repayment-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          once(() =>
            save.mutateAsync({ amountEgp: Number(amount), rateToEgp: Number(rate), paidOn: paidOn || undefined }),
          );
        }}
      >
        {among.length > 1 && (
          <ChoiceCards
            name="financing"
            legend={<>{t('whichDebt')}<FieldMark required /></>}
            required
            value={chosen}
            onChange={(id) => {
              // A rate typed for dollars is not one for dirhams.
              if (among.find((f) => f.id === id)?.currency !== currency) setTypedRate(null);
              setForeign('');
              setChosen(id);
            }}
            options={among.map((f) => ({
              value: f.id,
              label: label(f),
              description: t.rich('owedNow', { amount: () => <Money value={f.owed} currency={f.currency} /> }),
            }))}
          />
        )}
        {financing && (
          <FormWithEffect
            effect={
              <EffectPanel title={t('whatItClears')} testId="repayment-effect">
                <EffectBar
                  total={Number(financing.amount)}
                  parts={[
                    { value: Number(financing.repaid), tone: 'good' },
                    { value: effect?.refused === null ? Number(effect.cleared) : 0, tone: 'info' },
                  ]}
                />
                <EffectRow label={t('owedBefore')} value={<Money value={financing.owed} currency={currency} />} />
                {effect?.refused === null && (
                  <>
                    <EffectRow testId="effect-clears" label={t('thisClears')} tone="info" value={<Money value={effect.cleared} currency={currency} />} />
                    <EffectRow testId="effect-after" label={t('owedAfter')} rule value={<Money value={effect.owedAfter} currency={currency} />} />
                    <RateRow diffEgp={effect.exchangeDiffEgp} />
                  </>
                )}
              </EffectPanel>
            }
          >
            <BigAmountField
              id="repayment-amount"
              name="amountEgp"
              label={t('pounds')}
              required
              currency="EGP"
              value={amount}
              onChange={payPounds}
              error={
                effect?.refused &&
                te(effect.refused, {
                  amount: plain(amount),
                  owed: plain(financing.owed),
                  settling: plain(settling ?? 0),
                  rate: String(rateNumber),
                })
              }
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!quote}
                onClick={() => quote && payPounds(quote.settlingEgp)}
                data-testid="pay-all"
                className={CHIP}
              >
                {t('payAll')}
                {quote && (
                  <span data-testid="settling-hint">
                    <Money value={quote.settlingEgp} currency="EGP" />
                  </span>
                )}
              </button>
              {nextPounds && nextPounds !== settling && (
                <button type="button" onClick={() => payPounds(nextPounds)} data-testid="pay-next" className={CHIP}>
                  {t('payNext')}
                  <span>
                    <Money value={nextPounds} currency="EGP" />
                  </span>
                </button>
              )}
            </div>
            {currency !== 'EGP' && (
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
                <label htmlFor="repayment-foreign" className="text-xs text-muted-foreground">
                  {t('orInCurrency', { currency })}
                </label>
                <MoneyInput
                  id="repayment-foreign"
                  value={foreign}
                  onChange={setForeign}
                  placeholder={tph('money')}
                  className={FIELD}
                />
              </div>
            )}
            <div className="field-row grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="repayment-rate" className="mb-1 block text-sm font-medium text-foreground">
                  {t('rateThatDay')}
                  <FieldMark required />
                </label>
                <input
                  id="repayment-rate"
                  name="rateToEgp"
                  inputMode="decimal"
                  required
                  placeholder={tph('fxRate')}
                  value={rate}
                  onChange={(e) => setTypedRate(e.target.value.replace(/[^\d.]/g, ''))}
                  {...selectOnFocus}
                  dir="ltr"
                  className={FIELD}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {typedRate === null && current ? t('rateHint') : t('rateOf', { currency })}
                </p>
              </div>
              <FieldLabel label={t('paidOn')} required>
                <DatePicker name="paidOn" required disableFuture value={paidOn} onChange={setPaidOn} />
              </FieldLabel>
            </div>
          </FormWithEffect>
        )}
      </ValidatedForm>
    </Dialog>
  );
}

const CHIP =
  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8';
const FIELD =
  'w-full min-w-0 rounded-lg border border-border bg-card px-3 py-2 text-start text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40';

/** "Lost to the rate" in red, "Gained on the rate" in green; nothing when it came to nothing. */
function RateRow({ diffEgp }: { diffEgp: string }) {
  const t = useTranslations('lenders');
  const result = exchangeResult(diffEgp);
  if (result === 'none') return null;
  return (
    <EffectRow
      testId="effect-rate"
      label={result === 'loss' ? t('lostToRate') : t('gainedOnRate')}
      tone={result === 'loss' ? 'bad' : 'good'}
      value={<Money value={diffEgp.replace('-', '')} currency="EGP" />}
    />
  );
}

/** A reason, then one call: reverse a repayment, remove their payment, cancel a plan. */
export function ReasonDialog({
  title,
  name,
  outcomes,
  note,
  submitLabel,
  endpoint,
  successMessage,
  onClose,
  testId,
}: {
  /** The question: "Cancel this plan?". */
  title: string;
  /** Which one. */
  name: string;
  outcomes: Outcome[];
  /** What else to know before pressing it. */
  note?: string;
  submitLabel: string;
  endpoint: string;
  successMessage: string;
  onClose: () => void;
  testId?: string;
}) {
  const t = useTranslations('lenders');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const { addToast } = useToast();
  const refresh = useRefreshLenderData();
  const once = useOneAtATime();
  const [reason, setReason] = useState('');
  const run = useMutation({
    mutationFn: () => api.post(endpoint, { reason: reason.trim() }),
    onSuccess: () => {
      refresh();
      addToast(successMessage, 'success');
      onClose();
    },
    onError: (e) => addToast(apiError(e, tc('operationFailed')), 'error'),
  });
  return (
    <Dialog
      title={title}
      subtitle={name}
      size="sm"
      busy={run.isPending}
      onClose={onClose}
      data-testid={testId}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={run.isPending} label={tc('cancel')} />
          <DialogPrimary form="lender-confirm-form" destructive pending={run.isPending} label={submitLabel} />
        </>
      }
    >
      <ValidatedForm
        id="lender-confirm-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          once(() => run.mutateAsync());
        }}
      >
        <OutcomeList items={outcomes} />
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        <div>
          <label htmlFor="lender-reason" className="mb-1 block text-sm font-medium text-foreground">
            {t('reason')}
            <FieldMark required />
          </label>
          <textarea
            id="lender-reason"
            name="reason"
            required
            minLength={3}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('reasonPlaceholder')}
            className={FIELD}
          />
        </div>
      </ValidatedForm>
    </Dialog>
  );
}

const PARTS = ['2', '3', '4'] as const;
const OWN = 'own';

/**
 * Instalments in their currency (§7, §18). Two, three or four equal parts a
 * month apart, or the reader's own; every day and amount can be changed.
 */
export function PlanDialog({ financing, onClose }: { financing: FinancingView; onClose: () => void }) {
  const t = useTranslations('lenders');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const locale = useLocale();
  const apiError = useApiError();
  const { addToast } = useToast();
  const refresh = useRefreshLenderData();
  const once = useOneAtATime();
  const { currency, owed } = financing;

  const equalParts = (count: number) =>
    splitEqually(owed, count).map((amount, i) => ({ key: i, dueOn: addMonths(businessToday(), i + 1), amount }));
  const [split, setSplit] = useState<string>(PARTS[0]);
  const [rows, setRows] = useState<{ key: number; dueOn: string; amount: string }[]>(() => equalParts(2));
  const change = (key: number, to: Partial<{ dueOn: string; amount: string }>) =>
    setRows((xs) => xs.map((x) => (x.key === key ? { ...x, ...to } : x)));

  const cents = (v: string) => Math.round((Number(v) || 0) * 100);
  const total = rows.reduce((s, r) => s + cents(r.amount), 0);
  const left = cents(owed) - total;

  const save = useMutation({
    mutationFn: () =>
      api.post(`/lender-financings/${financing.id}/plan`, {
        instalments: rows.map((r) => ({ dueOn: r.dueOn, amount: Number(r.amount) })),
      }),
    onSuccess: () => {
      refresh();
      addToast(t('planSaved'), 'success');
      onClose();
    },
    onError: (e) => addToast(apiError(e, tc('operationFailed')), 'error'),
  });

  return (
    <Dialog
      title={t('setPlan')}
      subtitle={t('owes', { lender: financing.lender.name, amount: formatMoney(owed, { locale, currency }) })}
      size="md"
      busy={save.isPending}
      onClose={onClose}
      data-testid="plan-dialog"
      footerStart={
        <FooterTotal
          testId="plan-total"
          value={<Money value={total / 100} currency={currency} />}
          hint={
            left === 0 ? (
              <span className="text-success">{t('allPlanned')}</span>
            ) : left > 0 ? (
              t.rich('leftToPlan', { amount: () => <Money value={left / 100} currency={currency} /> })
            ) : (
              <span className="text-destructive">
                {t.rich('overPlanned', { amount: () => <Money value={-left / 100} currency={currency} /> })}
              </span>
            )
          }
        />
      }
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={save.isPending} label={tc('cancel')} />
          <DialogPrimary form="lender-plan-form" pending={save.isPending} label={t('savePlan')} />
        </>
      }
    >
      <ValidatedForm
        id="lender-plan-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          once(() => save.mutateAsync());
        }}
      >
        <ChoiceCards
          name="split"
          legend={t('splitInto')}
          compact
          columns="grid-cols-2 sm:grid-cols-4"
          value={split}
          onChange={(v) => {
            setSplit(v);
            // "My own" starts from what is there, so nothing typed is lost.
            if (v !== OWN) setRows(equalParts(Number(v)));
          }}
          options={[
            ...PARTS.map((n) => ({ value: n as string, label: t('parts', { count: Number(n) }) })),
            { value: OWN, label: t('myOwn') },
          ]}
        />
        {rows.map((r, i) => (
          <div
            key={r.key}
            data-testid="plan-part"
            className={cn(
              'field-row grid gap-3',
              split === OWN && rows.length > 1 ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]' : 'grid-cols-2',
            )}
          >
            <FieldLabel label={t('partDue', { n: i + 1 })} required>
              <DatePicker name={`dueOn-${i}`} required value={r.dueOn} onChange={(dueOn) => change(r.key, { dueOn })} />
            </FieldLabel>
            <FieldLabel label={t('amount')} required>
              <div className="relative">
                <MoneyInput
                  name={`amount-${i}`}
                  required
                  value={r.amount}
                  onChange={(amount) => change(r.key, { amount })}
                  placeholder={tph('money')}
                  aria-label={`${t('amount')} ${i + 1}`}
                  className={cn(FIELD, 'pe-14')}
                />
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-semibold text-muted-foreground">
                  {currency}
                </span>
              </div>
            </FieldLabel>
            {split === OWN && rows.length > 1 && (
              <RowAction>
                <button
                  type="button"
                  aria-label={t('removePart', { n: i + 1 })}
                  onClick={() => setRows((xs) => xs.filter((x) => x.key !== r.key))}
                  className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:size-9"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </RowAction>
            )}
          </div>
        ))}
        {split === OWN && (
          <button
            type="button"
            onClick={() => setRows((xs) => [...xs, { key: Math.max(...xs.map((x) => x.key)) + 1, dueOn: '', amount: '' }])}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary hover:underline sm:min-h-9"
          >
            <Plus className="h-4 w-4" /> {t('addInstalment')}
          </button>
        )}
        <EffectBar total={Math.max(cents(owed), total)} parts={[{ value: total, tone: left < 0 ? 'bad' : 'info' }]} />
      </ValidatedForm>
    </Dialog>
  );
}
