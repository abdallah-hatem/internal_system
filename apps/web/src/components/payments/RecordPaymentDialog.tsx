'use client';
import { useAllRecords } from '@/lib/list-all';

import { useMemo, useRef, useState } from 'react';
import { Dialog, DialogCancel } from '@/components/ui/dialog';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Banknote, Check, CheckCheck, Landmark, Loader2, Route, Smartphone, Store } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCodeLabel } from '@/lib/labels';
import { businessToday, useDateFormat } from '@/lib/dates';
import { formatAmount, formatMoney } from '@/lib/numbers';
import { splitOldestFirst } from '@/lib/payment-split';
import { toCents, useMoneyText, useRefreshMoney } from '@/lib/customer-balance';
import { newIdempotencyKey } from '@/lib/idempotency-key';
import { cn } from '@/lib/utils';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { FieldMark } from '@/components/ui/fields';
import { owesEnd } from '@/components/ui/option-list';
import { Select } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import { MoneyInput } from '@/components/ui/money-input';
import { SwitchField } from '@/components/ui/popup-fields';
import { Money } from '@/components/ui/money';
import { useToast } from '@/components/ui/toast';
import { PaymentGoes, type GoesOrder } from '@/components/payments/payment-goes';

/** The order a payment is recorded from, as the sales list and detail carry it. */
export interface PaymentOrder {
  id: string;
  orderNo: string;
  customerId: string;
  customer?: { displayName: string } | null;
  status: string;
  outstanding: number | string;
  currency: string;
  createdAt?: string;
  /** The day it was sold (§4): money received before it cannot pay it. */
  orderedAt?: string;
  branch?: { id: string; name: string } | null;
}

export interface PaymentCustomer {
  id: string;
  displayName: string;
  currency?: string | null;
  /** What it owes, on the Customers list's answer. */
  outstandingBalance?: number | string | null;
  /** The shared walk-in record: it can hold no balance (§7c). */
  isWalkIn?: boolean;
}

/** A branch the owner's payment can go to (§7, 2026-10-25). */
export interface PaymentBranch {
  id: string;
  name: string;
  /** What it owes, from the server. */
  owed: string;
}

interface OrderRow {
  id: string;
  orderNo?: string;
  branch?: { id: string; name: string } | null;
  status: string;
  outstanding: number | string;
  createdAt: string;
  /** The day it was sold (§4, 2026-10-16) — earlier than createdAt when back-dated. */
  orderedAt?: string;
}

/**
 * The methods offered, as the API stores them. Labels come from
 * `codes.paymentMethod`, the one translation every screen reads, so a payment
 * reads "Cash" on the list, the customer page and the order alike.
 */
export const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_WALLET'] as const;

/** Only a confirmed order owes anything (BUSINESS_LOGIC §4, §7a). */
const OWING = ['CONFIRMED', 'PARTIALLY_PAID'];

const num = (v: unknown) => Number(v ?? 0);

/** Whether an order can be paid on: confirmed and still owing. */
export function canTakePayment(order: { status: string; outstanding: number | string }) {
  return OWING.includes(order.status) && num(order.outstanding) > 0;
}

/**
 * Oldest unpaid orders first — what a shop paying down its balance expects,
 * and the rule the instalment logic already follows (§7). Oldest means sold
 * first, then written first: the server's order (`applyOldestFirst`), so a
 * back-dated sale is paid before one typed in earlier for a later day.
 */
export function oldestFirst<T extends OrderRow>(orders: T[]): T[] {
  const soldAt = (o: OrderRow) => Date.parse(o.orderedAt ?? o.createdAt);
  return orders
    .filter(canTakePayment)
    .sort(
      (a, b) =>
        soldAt(a) - soldAt(b) ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
        (a.id < b.id ? -1 : 1),
    );
}

/** An order as the split reads it: what it owes and the Cairo day it was sold. */
function toGoes(o: { id: string; orderNo?: string; outstanding: number | string; orderedAt?: string; createdAt?: string; branch?: { name: string } | null }): GoesOrder {
  const soldAt = o.orderedAt ?? o.createdAt;
  return {
    id: o.id,
    orderNo: o.orderNo,
    outstanding: num(o.outstanding),
    soldAt,
    // Not said (an older caller): nothing to refuse here; the server still checks.
    soldOn: soldAt ? businessToday(new Date(soldAt)) : '',
    branch: o.branch?.name ?? null,
  };
}

export const METHOD_ICONS = { CASH: Banknote, BANK_TRANSFER: Landmark, CHEQUE: CheckCheck, MOBILE_WALLET: Smartphone } as const;

/**
 * Record a payment — the one form for it (UX #3, rule 11).
 *
 * Three places open it: the customer page, the Payments page, and a confirmed
 * order with something owed.
 *
 * - **From an order** (`order`): shows what that order owes, defaults the
 *   amount to it, and posts with `orderId`, so the server records and applies
 *   it to that order in one transaction (§7, 2026-10-10).
 * - **From a customer** (`customer`), or **with neither** (a customer picker):
 *   shows what the customer owes in all and applies the money to the oldest
 *   unpaid orders first, as the customer page always did.
 *
 * As the amount is typed, "Where it goes" (owner 2026-12-22, option B) fills
 * each unpaid order by the server's own rule (`lib/payment-split.ts`, pinned to
 * the API's file by a test). It is a preview: the server still decides.
 *
 * **More than is owed** (§7c, owner 2026-12-30) is still refused as the typing
 * mistake it usually is, unless the question under the amount is answered: keep
 * the extra as his balance, or — paying one order or branch of several — let it
 * pay his other orders. The answer is for that figure only: typing another
 * amount asks again.
 *
 * The date defaults to today in Cairo and refuses later days, as the server
 * does. A refusal is shown translated inside the dialog, which stays open
 * with everything as typed.
 */
export function RecordPaymentDialog({
  open,
  onClose,
  customer,
  order,
  onRecorded,
  branches,
}: {
  open: boolean;
  onClose: () => void;
  customer?: PaymentCustomer | null;
  order?: PaymentOrder | null;
  onRecorded?: () => void;
  /** The customer's branches: offers paying one of them (§7, 2026-10-25). */
  branches?: PaymentBranch[];
}) {
  if (!open) return null;
  // Mounted fresh on every open, so nothing typed last time survives a close.
  return (
    <RecordPaymentForm customer={customer} order={order} onClose={onClose} onRecorded={onRecorded} branches={branches} />
  );
}

function RecordPaymentForm({
  customer,
  order,
  onClose,
  onRecorded,
  branches,
}: {
  customer?: PaymentCustomer | null;
  order?: PaymentOrder | null;
  onClose: () => void;
  onRecorded?: () => void;
  branches?: PaymentBranch[];
}) {
  const t = useTranslations('payments');
  const tg = useTranslations('payments.goes');
  const tb = useTranslations('branches');
  const tph = useTranslations('placeholders');
  const tc = useTranslations('common');
  const te = useTranslations('errors');
  const apiError = useApiError();
  const codeLabel = useCodeLabel();
  const refreshMoney = useRefreshMoney();
  const tk = useTranslations('customerBalance');
  const moneyText = useMoneyText();
  const toast = useToast();
  const { formatDate } = useDateFormat();

  const fixedCustomerId = order?.customerId ?? customer?.id ?? '';
  const [customerId, setCustomerId] = useState(fixedCustomerId);
  const [amount, setAmount] = useState(() =>
    order && canTakePayment(order) ? num(order.outstanding).toFixed(2) : '',
  );
  const [receivedOn, setReceivedOn] = useState(() => businessToday());
  const [method, setMethod] = useState<string>('CASH');
  const [reference, setReference] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  /** All branches (''), or the one branch the money is for. */
  const [branchId, setBranchId] = useState('');
  const [idempotencyKey] = useState(newIdempotencyKey);
  /** The extra that was agreed to, as asked; another amount or another customer is another question. */
  const [agreed, setAgreed] = useState<string | null>(null);
  /** A phone folds where the money goes to one line until it is asked for. */
  const [splitOpen, setSplitOpen] = useState(false);
  const payingBranch = !order ? branches?.find((b) => b.id === branchId) : undefined;

  // Set synchronously on submit: `pending` only disables the button after a
  // re-render, and two clicks inside one frame both get through that.
  const submitting = useRef(false);

  // Escape closes the form — not while the method or date picker is open
  // (that Escape is the picker's; it used to close the whole form and lose it),
  // and not mid-save. The shared definition (lib/use-escape-to-close).

  // A picker only when nobody said whose payment this is.
  const { items: customers } = useAllRecords<PaymentCustomer>(['customers'], '/customers', undefined, {
    enabled: !fixedCustomerId,
  });

  // The customer's orders, for what they owe and where the money goes. The same
  // key the customer page reads, so both share one cache entry.
  const { items: orders, isFetching: ordersLoading, isError: ordersFailed } = useAllRecords<OrderRow>(
    ['sales', customerId],
    '/sales/orders',
    { customerId },
    { enabled: !!customerId },
  );

  const openOrders = useMemo(() => oldestFirst(Array.isArray(orders) ? orders : []), [orders]);
  const owed = order
    ? num(order.outstanding)
    : payingBranch
      ? num(payingBranch.owed)
      : openOrders.reduce((s, o) => s + num(o.outstanding), 0);
  const currency = order?.currency ?? customer?.currency ?? 'EGP';
  const chosenCustomer = customer ?? (Array.isArray(customers) ? customers : []).find((c) => c.id === customerId);
  const customerName =
    order?.customer?.displayName ??
    chosenCustomer?.displayName ??
    '';

  // Where it goes: the orders this payment can reach, and the server's split over them.
  const typed = Number(amount) || 0;
  const loadingOwed = ordersLoading && !order;
  const over = !!customerId && !loadingOwed && !ordersFailed && toCents(typed) > toCents(owed);
  // Every unpaid order the customer has, whichever of them this pays. From an
  // order, its own figure is the one on screen; the rest come from the list.
  const owedInAll =
    openOrders.filter((o) => o.id !== order?.id).reduce((s, o) => s + num(o.outstanding), 0) +
    (order ? num(order.outstanding) : 0);

  // More than was chosen to pay (§7c): some of it may be owed on his other
  // orders; the rest can only be kept as his balance. Asked once every order
  // he owes on is known, and only in pounds — a balance is kept in pounds.
  const extraCents = Math.max(0, toCents(typed) - toCents(owed));
  const keptCents = Math.max(0, toCents(typed) - toCents(owedInAll));
  const asksExtra = over && !ordersLoading && currency === 'EGP' && !chosenCustomer?.isWalkIn;
  const question = `${customerId}:${branchId}:${extraCents}:${keptCents}`;
  const keepExtra = asksExtra && agreed === question;
  /** The orders chosen to pay, and all this payment reaches. */
  const { reachable, goesTo } = useMemo(() => {
    const chosen = order
      ? [toGoes(order)]
      : openOrders.filter((o) => !payingBranch || o.branch?.id === payingBranch.id).map(toGoes);
    if (!keepExtra) return { reachable: chosen, goesTo: chosen };
    // The server's order: what was chosen first, then the rest, oldest first.
    const first = new Set(chosen.map((o) => o.id));
    return { reachable: chosen, goesTo: [...chosen, ...openOrders.filter((o) => !first.has(o.id)).map(toGoes)] };
  }, [order, openOrders, payingBranch, keepExtra]);
  const split = useMemo(
    // Kept as his balance, it may pay a sale made after it came in; only a plain payment may not.
    () => splitOldestFirst(goesTo, typed, keepExtra ? '9999-12-31' : receivedOn),
    [goesTo, typed, receivedOn, keepExtra],
  );
  const applied = split.parts.reduce((s, p) => s + p.cents, 0) / 100;
  const stillOwes = ordersLoading || ordersFailed || !customerId ? undefined : owedInAll - applied;
  const paysOff = split.parts.filter((p) => p.cents >= Math.round(p.order.outstanding * 100)).length;
  const partOf = split.parts.length - paysOff;
  const fills =
    !customerId || loadingOwed || owed <= 0
      ? []
      : order
        ? [{ key: 'order', label: tg('allOfOrder'), value: owed }]
        : [
            { key: 'all', label: tg('everythingOwed'), value: owed },
            ...(reachable.length > 1 ? [{ key: 'oldest', label: tg('oldestOnly'), value: reachable[0].outstanding }] : []),
          ];
  const how = order ? t('appliedToOrder') : payingBranch ? tb('payBranchHint') : t('appliedOldestFirst');

  /** The form's own check, in the server's words (rule 3). */
  const problem = (): string | null => {
    const value = Number(amount);
    if (!(value > 0)) return te('AMOUNT_NOT_POSITIVE');
    if (keepExtra) return null;
    const tooMuch = toCents(value) > toCents(owed);
    if (order && tooMuch) {
      return te('PAYMENT_EXCEEDS_ORDER', {
        order: order.orderNo,
        owed: owed.toFixed(2),
        asked: value.toFixed(2),
      });
    }
    if (payingBranch && tooMuch) {
      return te('PAYMENT_EXCEEDS_BRANCH_OWED', {
        branch: payingBranch.name,
        owed: owed.toFixed(2),
        amount: value.toFixed(2),
      });
    }
    return null;
  };

  const finish = (message: string) => {
    refreshMoney();
    toast.success(message);
    onRecorded?.();
    onClose();
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    const invalid = problem();
    if (invalid) {
      setRefusal(invalid);
      return;
    }
    submitting.current = true;
    setPending(true);
    setRefusal(null);

    const value = Number(amount);
    let kept = 0;
    try {
      // On a chosen order, or — from a shop or the Payments page — on the
      // oldest unpaid orders first. Either way the server records and applies
      // the money in one transaction (§7): the same `applyOldestFirst` the
      // assistant's record_payment asks for, so "oldest first" is defined once
      // and a payment can never be left recorded but applied to nothing.
      const res = await api.post(
        '/payments',
        {
          customerId,
          amount: value,
          currency,
          method,
          receivedOn,
          reference: reference.trim() || undefined,
          ...(order ? { orderId: order.id } : { applyOldestFirst: true }),
          // One branch's orders only, oldest first (§7, 2026-10-25).
          ...(payingBranch ? { branchId: payingBranch.id } : {}),
          // Agreed to above (§7c): what he owes first, the rest is his balance.
          ...(keepExtra ? { keepExtra: true } : {}),
        },
        // With the extra kept nothing caps the amount, so a retry must not record it twice.
        { headers: { 'Idempotency-Key': idempotencyKey } },
      );
      kept = toCents(res?.data?.data?.kept);
    } catch (err) {
      setRefusal(apiError(err, t('recordFailed')));
      submitting.current = false;
      setPending(false);
      return;
    }
    submitting.current = false;
    finish(kept > 0 ? tk('paymentKept', { amount: moneyText(kept) }) : t('recordedToast'));
  };

  const customerOptions = (Array.isArray(customers) ? customers : []).map((c) => ({
    value: c.id,
    label: c.displayName,
    ...(num(c.outstandingBalance ?? 0) > 0
      ? owesEnd(num(c.outstandingBalance ?? 0), tb('owesAmount', { amount: formatAmount(num(c.outstandingBalance ?? 0)) }))
      : {}),
  }));

  return (
    <Dialog
      data-record-payment-dialog
      size="wide"
      sheet="full"
      title={order ? t('recordFor', { order: order.orderNo }) : t('create')}
      onClose={onClose}
      busy={() => submitting.current}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <button
            type="submit"
            disabled={pending || !customerId}
            className="main-button inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 bg-primary text-base text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 max-sm:flex-1 sm:min-h-10 sm:text-sm"
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {tg('savePayment')}
          </button>
        </>
      }
    >
      {/* One panel in one place in the DOM: under the amount on a phone, the
          second column from sm up. */}
      <div className="grid grid-cols-1 gap-x-7 gap-y-5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] sm:grid-rows-[auto_1fr]">
        <div className="space-y-5">
          {!fixedCustomerId && (
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {t('customer')}
                <FieldMark required />
              </label>
              <Select
                kind="customer"
                name="customerId"
                required
                value={customerId}
                onChange={(id) => {
                  setCustomerId(id);
                  setRefusal(null);
                }}
                placeholder={t('selectCustomer')}
                searchPlaceholder={tph('searchCustomers')}
                options={customerOptions}
              />
            </div>
          )}

          {!order && branches && branches.length > 0 && (
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{tb('payTo')}</label>
              <Select
                kind="branch"
                name="branchId"
                value={branchId}
                placeholder={tph('chooseBranch')}
                onChange={(v) => {
                  setBranchId(v);
                  setRefusal(null);
                }}
                options={[
                  { value: '', label: tb('payAll'), icon: Store },
                  ...branches.map((b) => ({ value: b.id, label: b.name, ...owesEnd(num(b.owed), tb('owesAmount', { amount: formatAmount(num(b.owed)) })) })),
                ]}
              />
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <label htmlFor="payment-amount" className="text-sm font-medium text-foreground">
                {tg('amountReceived')}
                <FieldMark required />
              </label>
              {customerId && (
                <p data-testid="payment-owed" className="text-xs text-muted-foreground">
                  {order ? t('orderOwes', { order: order.orderNo }) : t('owedNow')}{' '}
                  {loadingOwed ? (
                    // The figure, before the orders it is summed from arrive.
                    <Skeleton data-testid="payment-owed-skeleton" className="inline-block h-3.5 w-20 rounded align-middle" />
                  ) : (
                    <Money value={owed} currency={currency} className="font-semibold whitespace-nowrap text-foreground" />
                  )}
                </p>
              )}
            </div>
            <div
              className={cn(
                'mt-1 flex items-baseline gap-2 border-b-[3px] pb-1 transition-colors focus-within:border-ring',
                over && !keepExtra ? 'border-destructive focus-within:border-destructive' : 'border-foreground',
              )}
            >
              <MoneyInput
                id="payment-amount"
                name="amount"
                required
                autoComplete="off"
                value={amount}
                aria-invalid={(over && !keepExtra) || undefined}
                aria-describedby={over && !keepExtra ? 'payment-amount-over' : undefined}
                onChange={(raw) => {
                  setAmount(raw);
                  setRefusal(null);
                }}
                placeholder={formatAmount(0)}
                // `!`: globals.css sizes every field 16px on a touch screen,
                // unlayered, so Safari never zooms. This one is already larger.
                className={cn(
                  'min-w-0 flex-1 bg-transparent font-display leading-tight font-extrabold tabular-nums text-foreground outline-none! placeholder:text-muted-foreground/50',
                  amount.length > 9 ? 'text-[2rem]!' : 'text-[2.875rem]!',
                )}
              />
              <span className="shrink-0 text-sm font-semibold text-muted-foreground">{currency}</span>
            </div>
            {over && !keepExtra && (
              <p id="payment-amount-over" data-testid="payment-over" className="mt-1 text-xs text-destructive">
                {tg('moreThanOwed', { owed: `\u2066${formatMoney(owed, { currency })}\u2069` })}
              </p>
            )}
            {asksExtra && (
              <div data-testid="payment-keep-extra" className="mt-3 rounded-lg border border-border bg-card p-3">
                <SwitchField
                  label={keptCents > 0 ? tk('keepExtra', { amount: moneyText(keptCents) }) : tk('payOthers', { amount: moneyText(extraCents) })}
                  hint={keptCents > 0 ? tk('keepExtraHint') : tk('payOthersHint')}
                  checked={keepExtra}
                  disabled={pending}
                  onChange={(e) => {
                    setAgreed(e.target.checked ? question : null);
                    setRefusal(null);
                  }}
                  data-testid="payment-keep-extra-switch"
                />
              </div>
            )}
            {fills.length > 0 && (
              <div className={cn('mt-2.5 grid gap-2', fills.length > 1 && 'grid-cols-2')}>
                {fills.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    data-testid={`payment-fill-${f.key}`}
                    onClick={() => {
                      // Safari leaves the caret in the field when a button is
                      // tapped, and a field being typed in keeps its own text.
                      document.getElementById('payment-amount')?.blur();
                      setAmount(f.value.toFixed(2));
                      setRefusal(null);
                    }}
                    className="min-h-11 min-w-0 cursor-pointer rounded-lg border border-border bg-card px-3 py-2 text-start hover:border-primary/40 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="block text-xs text-muted-foreground">{f.label}</span>
                    <Money value={f.value} currency={currency} className="text-sm font-semibold whitespace-nowrap text-foreground" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0 sm:col-start-2 sm:row-span-2 sm:row-start-1">
          {customerId && (
            <button
              type="button"
              data-testid="payment-goes-toggle"
              aria-expanded={splitOpen}
              onClick={() => setSplitOpen((v) => !v)}
              className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-start hover:bg-muted sm:hidden"
            >
              <Route className="size-4.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  {paysOff || partOf
                    ? [paysOff ? tg('paysOff', { count: paysOff }) : null, partOf ? tg('partOf', { count: partOf }) : null]
                        .filter(Boolean)
                        .join(' · ')
                    : tg('title')}
                </span>
                {stillOwes !== undefined && (
                  <span className="block text-xs text-muted-foreground">
                    {tg('stillOwe')} <Money value={stillOwes} currency={currency} className="whitespace-nowrap" />
                  </span>
                )}
              </span>
              <span className="shrink-0 text-sm font-semibold text-info">{splitOpen ? tg('hide') : tg('show')}</span>
            </button>
          )}
          <PaymentGoes
            how={how}
            who={fixedCustomerId ? customerName : undefined}
            orders={customerId ? goesTo : []}
            kept={keepExtra ? keptCents / 100 : 0}
            split={split}
            receivedOn={receivedOn}
            stillOwes={stillOwes}
            currency={currency}
            loading={loadingOwed && !!customerId}
            empty={customerId ? tg('nothingOwed') : tg('chooseCustomer')}
            className={cn('sm:min-h-full', splitOpen ? 'max-sm:mt-2' : 'max-sm:hidden')}
          />
        </div>

        <div className="space-y-5 sm:col-start-1">
          <ChoiceCards
            compact
            name="method"
            legend={tg('howPaid')}
            columns="grid-cols-2"
            value={method}
            onChange={setMethod}
            options={PAYMENT_METHODS.map((m) => ({ value: m, label: codeLabel('paymentMethod', m), icon: METHOD_ICONS[m] }))}
          />

          <div className="field-row grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                {tg('receivedOn')}
                <FieldMark required />
              </label>
              <DatePicker
                className="max-sm:[&_button]:min-h-11"
                name="receivedOn"
                required
                disableFuture
                value={receivedOn}
                onChange={(v) => {
                  setReceivedOn(v || businessToday());
                  // A refusal about another day no longer applies.
                  setRefusal(null);
                }}
              />
            </div>
            <div>
              <label htmlFor="payment-reference" className="mb-1 block text-sm font-medium text-foreground">
                {t('reference')}
                <FieldMark optional />
              </label>
              <input
                id="payment-reference"
                name="reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder={t('referencePlaceholder')}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-base max-sm:min-h-11 focus:ring-2 focus:ring-ring focus:outline-none md:text-sm"
              />
            </div>
          </div>

          {refusal ? (
            <p
              role="alert"
              data-testid="payment-refusal"
              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0">{refusal}</span>
            </p>
          ) : (
            // Before it is sent: the server refuses the whole of it (§7a).
            split.blockedBy &&
            !loadingOwed && (
              <p
                role="status"
                data-testid="payment-blocked"
                className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span className="min-w-0">
                  {te('PAYMENT_BEFORE_ORDER', {
                    order: `\u2068${split.blockedBy.orderNo ?? ''}\u2069`,
                    orderedOn: formatDate(split.blockedBy.soldAt),
                    receivedOn: formatDate(receivedOn),
                  })}
                </span>
              </p>
            )
          )}
        </div>
      </div>
    </Dialog>
  );
}
