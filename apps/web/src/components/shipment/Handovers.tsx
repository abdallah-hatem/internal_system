'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CheckCheck, Clock, PackageOpen, Plus, Trash2, Undo2, Building2, Wallet } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { useCurrencyRates } from '@/lib/currency-rates';
import { cn } from '@/lib/utils';
import { Money } from '@/components/ui/money';
import { MoneyInput } from '@/components/ui/money-input';
import { DatePicker } from '@/components/ui/date-picker';
import { Select } from '@/components/ui/select';
import { LatinText } from '@/components/ui/latin-text';
import { FieldWithQuickCreate } from '@/components/ui/quick-create';
import { CurrentRateHint } from '@/components/ui/currency-rate-fields';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { BigAmountField, FooterTotal } from '@/components/ui/form-parts';
import { STAT_CURRENCY } from '@/components/ui/stat-head';
import { MAIN_BUTTON, QUIET_BUTTON } from '@/components/cycles/money-person-card';
import { CardFold, LEG_BOX, LEG_CARD, LEG_TITLE, SplitBar, SplitLabels, StatusPill, type BarPart } from './leg-parts';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { ProductCounts } from './ProductCounts';
import { ACCOUNTS, PayFromAccounts, useAccountsChoice } from './pay-from-accounts';
import { qtyInputClass, useRefreshShipment } from './ShipmentDialog';
import { useAnnounceStatusMove } from './status-move';
import { useToast } from '@/components/ui/toast';
import {
  fieldValue,
  parseQty,
  type FreightPayer,
  type FreightPayment,
  type Handover,
  type ShipmentLeg,
} from './shipment-model';

/**
 * A UAE leg in handovers (BUSINESS_LOGIC §1, §2, §18 — owner 2026-11-20,
 * redrawn 2026-12-27 from a mockup): the leg's card, one card per lot handed to
 * the forwarder with its arrivals under it, and the dialogs that record them. Every figure is the
 * server's (`legHandovers`): the freight a piece, whether it is final, what
 * each lot still has to bring, what of its freight is paid and what is still
 * to pay (§2, 2026-11-20, mockup approved). Nothing is worked out here.
 */

/** Which handover dialog is open — one value, so every close clears it. */
type Open =
  | { kind: 'handOver' }
  | { kind: 'arrival'; handoverId?: string }
  | { kind: 'allArrived'; handoverId: string }
  | { kind: 'undoAllArrived'; handoverId: string }
  | { kind: 'undoHandover'; handoverId: string }
  | { kind: 'undoArrival'; arrivalId: string }
  | { kind: 'payment'; handoverId: string }
  | { kind: 'undoPayment'; paymentId: string }
  | null;

const quiet =
  'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:min-h-10 sm:min-w-10';

export function HandoverSection({
  cycleId,
  leg,
  productNames,
  frozen,
  payers = [],
  heading,
  actions,
  details,
}: {
  cycleId: string;
  leg: ShipmentLeg;
  productNames: Record<string, string>;
  frozen: boolean;
  /** Who a freight payment can name besides the business — the server's `freightPayers`. */
  payers?: FreightPayer[];
  /** The leg's number, route and status. */
  heading?: ReactNode;
  /** Edit leg, beside Hand over goods. */
  actions?: ReactNode;
  /** Every product on the leg, folded under its card. */
  details?: ReactNode;
}) {
  const t = useTranslations('handovers');
  const ts = useTranslations('shipment');
  const { formatNumber } = useNumberFormat();
  const may = useCan('shipment.handover') && !frozen;
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const s = leg.handovers;
  const handovers = s?.handovers ?? [];
  const waiting = s ? s.stillInUae : (leg.atOrigin ?? 0);
  const n = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  const byId = (id: string) => handovers.find((h) => h.id === id);
  const paidFromAccounts = (paymentId: string) =>
    handovers.some((h) => h.payments.some((p) => p.id === paymentId && !!p.fromAccounts?.length));
  const unknown = (s?.withForwarderUnknown ?? 0) > 0;
  const parts: BarPart[] = [
    { key: 'arrived', tone: 'good', units: s?.arrived ?? 0, label: t('arrived') },
    {
      key: 'withForwarder',
      tone: 'moving',
      units: s?.withForwarder ?? 0,
      label: t('withForwarder'),
      said: unknown ? (s!.withForwarder > 0 ? t('plusUnknown', { count: n(s!.withForwarder) }) : t('unknown')) : undefined,
    },
    { key: 'stillInUae', tone: 'waiting', units: waiting, label: t('stillInUae') },
    { key: 'lost', tone: 'bad', units: leg.lost, label: ts('lost') },
  ];

  return (
    <div data-testid="handovers" className="space-y-4">
      <div className={cn(LEG_CARD, 'space-y-3')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          {heading}
          {(actions || (may && waiting > 0)) && (
            <div className="flex flex-wrap gap-2">
              {may && waiting > 0 && (
                <button type="button" data-testid="hand-over" onClick={() => setOpen({ kind: 'handOver' })} className={MAIN_BUTTON}>
                  <Plus className="size-4" aria-hidden="true" /> {t('handOver')}
                </button>
              )}
              {actions}
            </div>
          )}
        </div>
        <SplitBar parts={parts} />
        <SplitLabels testId="handovers-footer" parts={parts} />
        <div className={cn(LEG_BOX, 'space-y-1')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-muted-foreground">{t('freightAll')}</p>
            {handovers.length > 0 && <FreightPill leg={leg} />}
          </div>
          <HandoverLegCost leg={leg} />
        </div>
        {may && <PageRateMoved leg={leg} />}
        {handovers.length === 0 && (
          <p data-testid="handovers-empty" className="text-sm text-muted-foreground">
            {t('none', { count: waiting })}
          </p>
        )}
        {details}
      </div>

      {handovers.length > 0 && (
        <div className="@container">
          <ul
            aria-label={t('title')}
            className={cn(
              'grid grid-cols-1 items-start gap-4',
              handovers.length > 1 && '@2xl:grid-cols-2',
              // Three, five or more: three to a row, where there is room. Four go two by two.
              handovers.length > 2 && handovers.length !== 4 && '@4xl:grid-cols-3',
            )}
          >
            {handovers.map((h) => (
              <HandoverCard key={h.id} h={h} leg={leg} may={may} productNames={productNames} onOpen={setOpen} />
            ))}
          </ul>
        </div>
      )}

      {open?.kind === 'handOver' && <HandOverDialog leg={leg} cycleId={cycleId} payers={payers} onClose={close} />}
      {open?.kind === 'payment' && byId(open.handoverId) && (
        <FreightPaymentDialog handover={byId(open.handoverId)!} cycleId={cycleId} payers={payers} onClose={close} />
      )}
      {open?.kind === 'undoPayment' && (
        <ConfirmActionDialog
          testId="undo-payment"
          title={t('undoPaymentTitle')}
          outcomes={[
            { kind: 'stops', what: t('undoPaymentStops') },
            // The accounts paid it: nobody is owed it, and they get it back.
            paidFromAccounts(open.paymentId) ? { kind: 'stops', what: t('undoAccountsBack') } : { kind: 'stops', what: t('undoOwedStops') },
            { kind: 'stays', what: t('undoPaymentStays') },
          ]}
          confirmLabel={t('undoPayment')}
          successMessage={t('undonePayment')}
          failMessage={t('undoFailed')}
          action={() => api.delete(`/shipping/freight-payments/${open.paymentId}`)}
          onClose={close}
        />
      )}
      {open?.kind === 'arrival' && (
        <RecordArrivalDialog leg={leg} handoverId={open.handoverId} productNames={productNames} onClose={close} />
      )}
      {open?.kind === 'allArrived' && byId(open.handoverId) && (
        <AllArrivedDialog leg={leg} handover={byId(open.handoverId)!} productNames={productNames} onClose={close} />
      )}
      {open?.kind === 'undoAllArrived' && (
        <ConfirmActionDialog
          testId="undo-all-arrived"
          title={t('undoAllArrivedTitle')}
          outcomes={[
            { kind: 'stops', what: t('undoAllArrivedStops') },
            { kind: 'stays', what: t('undoAllArrivedStays') },
          ]}
          note={t('undoAllArrivedNote')}
          confirmLabel={t('undoAllArrived')}
          successMessage={t('undoneAllArrived')}
          failMessage={t('undoFailed')}
          action={() => api.delete(`/shipping/handovers/${open.handoverId}/all-arrived`)}
          onClose={close}
        />
      )}
      {open?.kind === 'undoHandover' && (
        <ConfirmActionDialog
          testId="undo-handover"
          title={t('undoHandoverTitle')}
          outcomes={[
            { kind: 'stops', what: t('undoHandoverStops') },
            { kind: 'stops', what: t('undoOwedStops') },
            ...(byId(open.handoverId)?.payments.some((p) => p.fromAccounts?.length)
              ? [{ kind: 'stops' as const, what: t('undoAccountsBack') }]
              : []),
            { kind: 'stays', what: t('undoHandoverStays') },
          ]}
          confirmLabel={t('undoHandover')}
          successMessage={t('undoneHandover')}
          failMessage={t('undoFailed')}
          action={() => api.delete(`/shipping/handovers/${open.handoverId}`)}
          onClose={close}
        />
      )}
      {open?.kind === 'undoArrival' && (
        <ConfirmActionDialog
          testId="undo-arrival"
          title={t('undoArrivalTitle')}
          outcomes={[
            { kind: 'stops', what: t('undoArrivalStops') },
            { kind: 'stays', what: t('undoArrivalStays') },
          ]}
          note={t('undoArrivalNote')}
          confirmLabel={t('undoArrival')}
          successMessage={t('undoneArrival')}
          failMessage={t('undoFailed')}
          action={() => api.delete(`/shipping/arrivals/${open.arrivalId}`)}
          onClose={close}
        />
      )}
    </div>
  );
}

/**
 * One handover on its own card (owner 2026-12-27, from a mockup): how much of
 * it arrived, its freight and what is still to pay, what can be done now, and
 * every arrival and payment under a fold, each with its Undo.
 */
function HandoverCard({
  h,
  leg,
  may,
  productNames,
  onOpen,
}: {
  h: Handover;
  leg: ShipmentLeg;
  may: boolean;
  productNames: Record<string, string>;
  onOpen: (open: Open) => void;
}) {
  const t = useTranslations('handovers');
  const names = new Intl.ListFormat(useLocale(), { type: 'conjunction' });
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const n = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  const toPay = Number(h.freightToPay) > 0;
  const figure = (chunks: ReactNode) => <b className="font-display text-[1.75rem] leading-9 font-extrabold text-foreground">{chunks}</b>;

  return (
    <li
      data-testid="handover"
      data-number={h.number}
      className={cn(LEG_CARD, 'min-w-0 space-y-3 border-t-[3px]', h.open ? 'border-t-chip-info' : 'border-t-chip-success')}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className={LEG_TITLE}>{t('handoverN', { n: h.number })}</h4>
          <p data-testid="handover-facts" className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
            {formatDate(h.handedOverOn)}
            {h.provider && (
              <>
                {' · '}
                <LatinText>{h.provider}</LatinText>
              </>
            )}
          </p>
        </div>
        <span className="shrink-0">
          <StatusPill data-testid="handover-status" tone={h.open ? 'moving' : 'good'}>
            {h.open ? t('onTheWay') : t('allArrivedPill')}
          </StatusPill>
        </span>
      </div>

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p data-testid="handover-progress" className="text-[13px] text-muted-foreground tabular-nums">
            {h.pieces !== null
              ? t.rich('arrivedOf', { arrived: n(h.arrived), pieces: n(h.pieces), b: figure })
              : t.rich(h.open ? 'arrivedSoFarFigure' : 'arrivedFigure', { arrived: n(h.arrived), b: figure })}
          </p>
          <p data-testid="handover-rest" className="text-[13px] text-muted-foreground tabular-nums">
            {h.pieces === null && t('piecesUnknown')}
            {h.open && h.toCome !== null && h.toCome > 0 && t('toCome', { count: h.toCome })}
            {h.lost > 0 && <span className="ms-2 text-destructive">{t('lostCount', { count: n(h.lost) })}</span>}
          </p>
        </div>
        {/* No count, no bar: there is nothing to measure it against. */}
        {h.pieces !== null && (
          <div role="progressbar" aria-label={t('progressLabel')} aria-valuemin={0} aria-valuemax={h.pieces} aria-valuenow={h.arrived} className="mt-1">
            <SplitBar
              parts={[
                { key: 'arrived', tone: 'good', units: h.arrived },
                { key: 'lost', tone: 'bad', units: h.lost },
              ]}
              rest={Math.max(0, h.pieces - h.arrived - h.lost)}
            />
          </div>
        )}
      </div>

      <FreightBox h={h} leg={leg} />

      {may && (
        <div className="flex flex-wrap gap-2">
          {h.open && (
            <button type="button" data-testid="record-arrival" onClick={() => onOpen({ kind: 'arrival', handoverId: h.id })} className={MAIN_BUTTON}>
              <PackageOpen className="size-4" aria-hidden="true" /> {t('recordArrival')}
            </button>
          )}
          {toPay && (
            <button type="button" data-testid="record-payment" onClick={() => onOpen({ kind: 'payment', handoverId: h.id })} className={QUIET_BUTTON}>
              <Banknote className="size-4" aria-hidden="true" /> {t('recordPayment')}
            </button>
          )}
          {h.open ? (
            <>
              <button type="button" data-testid="all-arrived" onClick={() => onOpen({ kind: 'allArrived', handoverId: h.id })} className={QUIET_BUTTON}>
                <CheckCheck className="size-4" aria-hidden="true" /> {t('allArrived')}
              </button>
              {h.arrivals.length === 0 && (
                <button type="button" data-testid="undo-handover" onClick={() => onOpen({ kind: 'undoHandover', handoverId: h.id })} className={quiet}>
                  <Trash2 className="size-4" aria-hidden="true" /> {t('undoHandover')}
                </button>
              )}
            </>
          ) : (
            <button type="button" data-testid="undo-all-arrived" onClick={() => onOpen({ kind: 'undoAllArrived', handoverId: h.id })} className={QUIET_BUTTON}>
              <Undo2 className="size-4" aria-hidden="true" /> {t('undoAllArrived')}
            </button>
          )}
        </div>
      )}

      {h.arrivals.length + h.payments.length > 0 && (
        <CardFold label={t('history')} startOpen={h.open || toPay} testId="handover-history" toggleTestId="handover-history-toggle">
          <ul className="divide-y divide-border">
            {h.arrivals.map((a) => (
              <li key={a.id} data-testid="handover-arrival" className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span data-testid="arrival-day" className="block font-semibold text-foreground">
                    {t('arrivedOn', { date: formatDate(a.arrivedOn) })}
                  </span>
                  <ProductList lines={a.lines} productNames={productNames} />
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <bdi dir="ltr" className="font-semibold text-success tabular-nums">
                    +{n(a.total)}
                  </bdi>
                  {may && h.open && (
                    <UndoButton testId="undo-arrival" label={t('undoArrival')} onClick={() => onOpen({ kind: 'undoArrival', arrivalId: a.id })} />
                  )}
                </span>
              </li>
            ))}
            {h.payments.map((p) => (
              <li key={p.id} data-testid="freight-payment" className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold text-foreground">
                    <AmountTimesRate amount={p.amount} currency={h.freightCurrency} rate={p.rateToEgp} />
                  </span>
                  <span data-testid="freight-payment-who" className="block text-[13px] text-muted-foreground">
                    {t.rich(p.fromAccounts?.length ? 'paidRowAccounts' : 'paidRow', {
                      date: formatDate(p.paidOn),
                      who: () =>
                        p.paidBy ? (
                          <LatinText>{p.paidBy.name}</LatinText>
                        ) : p.fromAccounts?.length ? (
                          <span data-testid="freight-payment-accounts">
                            {/* Each name on its own: «Abdallah وShady» as one run reads out of order on /ar. */}
                            {names
                              .formatToParts(p.fromAccounts.map((a) => a.name))
                              .map((part, i) => (part.type === 'element' ? <LatinText key={i}>{part.value}</LatinText> : part.value))}
                          </span>
                        ) : (
                          t('theBusiness')
                        ),
                    })}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <b className="font-semibold text-foreground tabular-nums">
                    <Money value={p.amountEgp} />
                  </b>
                  {may && (
                    <UndoButton testId="undo-payment" label={t('undoPayment')} onClick={() => onOpen({ kind: 'undoPayment', paymentId: p.id })} />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </CardFold>
      )}
    </li>
  );
}

function UndoButton({ testId, label, onClick }: { testId: string; label: string; onClick: () => void }) {
  return (
    <button type="button" data-testid={testId} aria-label={label} title={label} onClick={onClick} className={quiet}>
      <Undo2 className="size-4" aria-hidden="true" />
    </button>
  );
}

/** "SU8 headset ×30, Y50 headset ×30". */
function ProductList({ lines, productNames }: { lines: Handover['arrivals'][number]['lines']; productNames: Record<string, string> }) {
  const t = useTranslations('handovers');
  const locale = useLocale();
  const { formatNumber } = useNumberFormat();
  return (
    <span data-testid="arrival-products" className="block text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
      {lines.map((l, i) => (
        <span key={l.purchaseOrderItemId}>
          {i > 0 && t('listSeparator')}
          {/* Name and count isolated from each other and from the list, so "SU8"
              and "×30" never run together in Arabic. The isolate's direction is
              the reader's: one holding only isolates has no letters to take it from. */}
          <bdi dir={locale === 'ar' ? 'rtl' : 'ltr'}>
            <LatinText>{productNames[l.purchaseOrderItemId] ?? '—'}</LatinText>{' '}
            <bdi dir="ltr">×{formatNumber(l.qty, { maximumFractionDigits: 3 })}</bdi>
          </bdi>
        </span>
      ))}
    </span>
  );
}

/** "Freight 53.68 AED a piece · estimate" — or final, or not known yet. The leg's one figure: every handover shares it. */
export function FreightPill({ leg }: { leg: ShipmentLeg }) {
  const t = useTranslations('handovers');
  const s = leg.handovers;
  if (!s) return null;
  const per = perPieceOf(s);
  return (
    <StatusPill data-testid="freight-pill" data-final={s.final} tone={s.final ? 'good' : 'waiting'}>
      {per
        ? t.rich(s.final ? 'perPieceFinal' : 'perPieceEstimate', { amount: () => <Money value={per.amount} currency={per.currency} /> })
        : t('perPieceUnknown')}
    </StatusPill>
  );
}

/** The server's freight a piece, in its currency when it has one; null while it is not known. */
function perPieceOf(s: NonNullable<ShipmentLeg['handovers']>) {
  if (s.perPiece) return s.perPiece;
  return s.perPieceEgp ? { amount: s.perPieceEgp, currency: 'EGP' } : null;
}

// ─── Freight paid in parts (§2, owner 2026-11-20, mockup approved) ─────────

/** A rate as typed on a payment: 14.80, 15.2345. */
function useRate() {
  const { formatNumber } = useNumberFormat();
  return (rate: string | number) => formatNumber(Number(rate), { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

/** "4,000.00 AED × 14.80", one left-to-right run in both languages. */
function AmountTimesRate({ amount, currency, rate }: { amount: string; currency: string; rate: string }) {
  const fmt = useRate();
  return (
    <bdi dir="ltr" className="whitespace-nowrap tabular-nums">
      <Money value={amount} currency={currency} /> × {fmt(rate)}
    </bdi>
  );
}

/**
 * A handover's freight: what the lot costs, how much of it is paid, what is
 * still to pay at the rate it is counted at, and which partner is owed for
 * paying it. Each payment is listed under the card's fold.
 */
function FreightBox({ h, leg }: { h: Handover; leg: ShipmentLeg }) {
  const t = useTranslations('handovers');
  const rates = useCurrencyRates();
  const freight = Number(h.freightAmount);
  // A free lot: its 0.00 is said, with nothing paid or to pay beside it.
  const free = freight === 0 && h.payments.length === 0;
  const toPay = Number(h.freightToPay) > 0;
  const page = rates[h.freightCurrency];
  // "(today)" only when the rest is counted at the page's rate as it is now.
  const atPage = h.freightCurrency === 'EGP' || (page != null && Number(page) === Number(h.freightRateToEgp));
  const s = leg.handovers;
  const perPiece = s && perPieceOf(s);
  const owed = h.payments.filter((p: FreightPayment) => p.owed && Number(p.owed.owed) > 0);

  return (
    <div data-testid="handover-freight" className={cn(LEG_BOX, 'space-y-1.5')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-muted-foreground">{t('freight')}</span>
        {free ? null : toPay ? (
          <StatusPill data-testid="freight-to-pay-pill" tone="waiting">
            {t.rich('toPayPill', { amount: () => <Money value={h.freightToPay} currency={h.freightCurrency} /> })}
          </StatusPill>
        ) : (
          <StatusPill data-testid="freight-paid-pill" tone="good">
            {t('paidPill')}
          </StatusPill>
        )}
      </div>
      <p data-testid="handover-freight-amount" className="font-display text-[1.375rem] leading-7 font-extrabold text-foreground tabular-nums">
        <Money value={h.freightAmount} currency={h.freightCurrency} currencyClassName={STAT_CURRENCY} />
      </p>
      {!free && (
        <SplitBar
          className="h-1.5 rounded-full bg-border"
          parts={[{ key: 'paid', tone: 'good', units: Number(h.freightPaid) }]}
          rest={Math.max(0, Number(h.freightToPay))}
        />
      )}
      <div className="space-y-0.5 text-[13px] text-muted-foreground">
        {toPay && (
          <p data-testid="freight-to-pay">
            {h.freightCurrency === 'EGP' ? (
              t('toPay')
            ) : (
              <>
                {t('toPayRow')}
                {' · '}
                <AmountTimesRate amount={h.freightToPay} currency={h.freightCurrency} rate={h.freightRateToEgp} />
                {atPage && ` ${t('today')}`}
              </>
            )}{' '}
            <span className="whitespace-nowrap">
              ≈ <Money value={h.freightToPayEgp} />
            </span>
          </p>
        )}
        {s && (
          <p data-testid="handover-per-piece">
            {perPiece
              ? t.rich(s.final ? 'perPieceLegFinal' : 'perPieceLegEstimate', {
                  amount: () => <Money value={perPiece.amount} currency={perPiece.currency} />,
                })
              : t('perPieceUnknown')}
          </p>
        )}
        {owed.map((p) => (
          <p key={p.id} data-testid="handover-owed" className="font-medium text-warning">
            {t.rich('owedTo', {
              name: p.paidBy?.name ?? '—',
              amount: () => <Money value={p.owed!.owed} currency={p.owed!.currency} className="font-semibold" />,
            })}
          </p>
        ))}
      </div>
    </div>
  );
}

/**
 * The page's rate moved after the rest to pay was counted (§2, GUESS
 * 2026-11-20): a change on the Exchange rates page restates nothing by
 * itself (§22), so the card says so and offers to count it at today's rate.
 */
export function PageRateMoved({ leg }: { leg: ShipmentLeg }) {
  const t = useTranslations('handovers');
  const rates = useCurrencyRates();
  const fmt = useRate();
  const toast = useToast();
  const apiError = useApiError();
  const refresh = useRefreshShipment();
  const [pending, setPending] = useState(false);
  const moved = (leg.handovers?.toPayByCurrency ?? []).filter(
    (c) => c.currency !== 'EGP' && rates[c.currency] != null && Number(rates[c.currency]) !== Number(c.rateToEgp),
  );
  if (moved.length === 0) return null;
  const recount = async () => {
    if (pending) return;
    setPending(true);
    try {
      await api.post(`/shipping/legs/${leg.legId}/freight/recount`, {});
      refresh();
      toast.success(t('recounted'));
    } catch (err) {
      toast.error(apiError(err, t('recountFailed')));
    } finally {
      setPending(false);
    }
  };
  return (
    <div
      data-testid="page-rate-moved"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning px-3.5 py-3 text-sm text-foreground"
    >
      <p className="min-w-0">
        {moved.map((c) => (
          <span key={c.currency} className="block">
            {t('pageMoved', { currency: c.currency, rate: fmt(rates[c.currency]), counted: fmt(c.rateToEgp) })}
          </span>
        ))}
      </p>
      <button type="button" data-testid="recount" disabled={pending} onClick={() => void recount()} className={QUIET_BUTTON}>
        {t('recount')}
      </button>
    </div>
  );
}

// ─── The forms ──────────────────────────────────────────────────────────────

interface Provider {
  id: string;
  name: string;
  contactPerson?: string | null;
}

const BUSINESS = 'business';
const CURRENCIES = ['AED', 'USD', 'EGP'];

/** "Paid by": the business, the partners' accounts (§2, 2027-01-01), then the server's partners and this cycle's investors. */
function usePayerOptions(payers: FreightPayer[]) {
  const t = useTranslations('handovers');
  return useMemo(
    () => [
      { value: BUSINESS, label: t('paidByBusiness'), icon: Building2 },
      { value: ACCOUNTS, label: t('paidByAccounts'), icon: Wallet, hint: t('paidByAccountsHint') },
      ...payers.map((p) => ({
        value: p.id,
        label: p.name,
        hint: p.kind === 'INVESTOR' ? t('investorTag') : undefined,
      })),
    ],
    [payers, t],
  );
}

/** An amount at a rate in pounds, to the piastre; null while either is not a number yet. */
function inPounds(amount: string, rate: string): number | null {
  if (amount.trim() === '' || rate.trim() === '') return null;
  const egp = Number(amount) * Number(rate);
  return Number.isFinite(egp) ? Math.round(egp * 100) / 100 : null;
}

/** Who pays, as the server reads it: one payer, the accounts ticked, or neither — the business. */
const paidByBody = (paidBy: string, ids: string[]) =>
  paidBy === ACCOUNTS ? { fromAccountsOf: ids } : { paidByUserId: paidBy === BUSINESS ? undefined : paidBy };

/** What naming them as paying means: owed to a partner; an investor's is their contribution. */
function PayerHint({ payer, currency }: { payer: FreightPayer | undefined; currency: string }) {
  const t = useTranslations('handovers');
  if (!payer) return null;
  return (
    <p data-testid="handover-paid-by-hint" className="mt-1 text-xs text-muted-foreground">
      {payer.kind === 'PARTNER' ? t('paidByHint', { partner: payer.name, currency }) : t('paidByInvestorHint')}
    </p>
  );
}

/** The rate field and the line under it: "4000 AED × 14.8 = 59,200.00 EGP · Exchange rates page: …". */
export function RateField({
  id,
  name,
  label,
  amount,
  currency,
  rate,
  onRate,
  hintTestId,
}: {
  id: string;
  name: string;
  label: string;
  amount: string;
  currency: string;
  rate: string;
  onRate: (v: string) => void;
  hintTestId: string;
}) {
  const t = useTranslations('handovers');
  const tph = useTranslations('placeholders');
  const rates = useCurrencyRates();
  const inEgp = Number(amount) * Number(rate);
  return (
    <>
      {currency !== 'EGP' && (
        <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
          <label htmlFor={id} className="text-xs text-muted-foreground">
            {label}
          </label>
          <input
            id={id}
            name={name}
            inputMode="decimal"
            dir="ltr"
            value={rate}
            onChange={(e) => onRate(e.target.value.replace(/[^\d.]/g, ''))}
            placeholder={tph('fxRate')}
            className="w-full min-w-0 rounded-lg border border-border bg-background px-3 py-1.5 text-start text-base tabular-nums focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
          />
        </div>
      )}
      <p data-testid={hintTestId} className="mt-1 text-xs text-muted-foreground">
        {/* The sum the form saves, at the rate typed here (owner 2026-11-20:
            "I typed 14.8 it shows 15.2 as current"). The Exchange rates
            page's rate follows only when it differs, named as that page's. */}
        {Number.isFinite(inEgp) && amount !== '' && (
          <>
            {currency !== 'EGP' && (
              <>
                {t.rich('freightTimesRate', {
                  amount,
                  currency,
                  rate,
                  ltr: (run) => <bdi dir="ltr">{run}</bdi>,
                })}{' '}
              </>
            )}
            <Money value={inEgp.toFixed(2)} />
          </>
        )}
        {currency !== 'EGP' && rates[currency] != null && Number(rate) !== Number(rates[currency]) && (
          <>
            {' · '}
            <CurrentRateHint currency={currency} rate={rates[currency]} />
          </>
        )}
      </p>
    </>
  );
}

/**
 * Hand over goods: the day, the forwarder, the lot's freight in full (amount
 * and currency), what is paid now (the full freight unless changed, at the
 * rate got — the Exchange rates page's, editable — and by whom), the pieces
 * when known. Paying less leaves the rest to pay later, its rate asked then
 * (§2, owner 2026-11-20, mockup approved). No products: they are counted on
 * arrival. Every refusal is the server's, shown in the dialog with what was
 * typed kept.
 */
export function HandOverDialog({
  leg,
  cycleId,
  payers = [],
  onClose,
}: {
  leg: ShipmentLeg;
  cycleId: string;
  payers?: FreightPayer[];
  onClose: () => void;
}) {
  const t = useTranslations('handovers');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const apiError = useApiError();
  const announce = useAnnounceStatusMove();
  const refresh = useRefreshShipment();
  const { formatNumber } = useNumberFormat();
  const rates = useCurrencyRates();

  const { data: providerData } = useQuery({
    queryKey: ['providers'],
    queryFn: () => api.get('/providers').then((r) => r.data.data ?? r.data),
  });
  const providers: Provider[] = Array.isArray(providerData) ? providerData : [];
  const options = usePayerOptions(payers);

  const [day, setDay] = useState(() => businessToday());
  const [providerId, setProviderId] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('AED');
  const [typedRate, setTypedRate] = useState<string | null>(null);
  // Paid now follows the freight until it is typed in (owner's mockup: "default the full freight").
  const [typedPaid, setTypedPaid] = useState<string | null>(null);
  const [pieces, setPieces] = useState('');
  const [paidBy, setPaidBy] = useState(BUSINESS);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  const paid = typedPaid ?? amount;
  const rate = currency === 'EGP' ? '1' : (typedRate ?? (rates[currency] != null ? String(rates[currency]) : ''));
  const waiting = leg.handovers ? leg.handovers.stillInUae : (leg.atOrigin ?? 0);
  const payer = paidBy === BUSINESS ? undefined : payers.find((p) => p.id === paidBy);
  const rest = Number(amount) - Number(paid || 0);
  const paysNothing = paid.trim() === '' || Number(paid) === 0;
  const egp = inPounds(paid, rate);
  const accounts = useAccountsChoice(cycleId, egp);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    if (amount.trim() === '') {
      setRefusal(t('freightRequired'));
      return;
    }
    if (Number(paid || 0) > Number(amount)) {
      setRefusal(t('paidNowMore'));
      return;
    }
    const count = pieces.trim() === '' ? null : Number(pieces);
    if (count !== null && !Number.isFinite(count)) {
      setRefusal(t('piecesNotNumber'));
      return;
    }
    if (paidBy === ACCOUNTS && !paysNothing && accounts.ids.length === 0) {
      setRefusal(t('accountsNone'));
      return;
    }
    if (paidBy === ACCOUNTS && !paysNothing && accounts.short) {
      setRefusal(t('accountsNotEnough', { name: accounts.short.name }));
      return;
    }
    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      const res = await api.post(`/shipping/legs/${leg.legId}/handovers`, {
        handedOverOn: day,
        providerId: providerId || undefined,
        freightAmount: Number(amount),
        freightCurrency: currency,
        paidAmount: paysNothing ? 0 : Number(paid),
        ...(currency === 'EGP' || rate === '' || paysNothing ? {} : { freightRateToEgp: Number(rate) }),
        pieces: count,
        ...paidByBody(paysNothing ? BUSINESS : paidBy, accounts.ids),
      });
      refresh();
      announce(t('handedOver'), res);
      onClose();
    } catch (err) {
      setRefusal(apiError(err, t('handOverFailed')));
      submitting.current = false;
      setPending(false);
    }
  };

  const inputClass =
    'w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-start text-base focus:outline-none focus:ring-2 focus:ring-ring md:text-sm';

  return (
    <Dialog
      data-shipment-dialog="hand-over"
      cardProps={{ 'data-testid': 'hand-over-dialog', 'data-cycle': cycleId }}
      title={t('handOverTitle')}
      description={t('handOverHint')}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {t('date')}
          <FieldMark required />
        </label>
        <DatePicker name="handedOverOn" required disableFuture value={day} onChange={(v) => setDay(v || businessToday())} />
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">{t('forwarder')}</label>
        <FieldWithQuickCreate entity="provider" onCreated={(p) => setProviderId(p.id)}>
          <Select
            kind="provider"
            name="providerId"
            value={providerId}
            onChange={setProviderId}
            placeholder={tph('chooseProvider')}
            searchPlaceholder={tph('searchProviders')}
            options={providers.map((p) => ({ value: p.id, label: p.name, hint: p.contactPerson ?? undefined }))}
          />
        </FieldWithQuickCreate>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-end gap-3">
        <BigAmountField
          id="handover-freight"
          name="freightAmount"
          label={t('freightForLot')}
          required
          value={amount}
          onChange={(v) => {
            setAmount(v);
            setRefusal(null);
          }}
          currency={currency}
          placeholder={tph('money')}
        />
        <Select
          kind="currency"
          name="freightCurrency"
          placeholder={tph('chooseCurrency')}
          value={currency}
          onChange={(v) => {
            setCurrency(v);
            setTypedRate(null);
          }}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
        />
      </div>

      <div data-testid="paid-now" className="space-y-3 rounded-xl bg-muted p-4">
        <div>
          <label htmlFor="handover-paid-now" className="mb-1 block text-sm font-medium text-foreground">
            {t('paidNow')}
          </label>
          <MoneyInput
            id="handover-paid-now"
            name="paidAmount"
            value={paid}
            onChange={(v) => {
              setTypedPaid(v);
              setRefusal(null);
            }}
            placeholder={tph('money')}
            className={inputClass}
          />
          {!paysNothing && (
            <RateField
              id="handover-rate"
              name="freightRateToEgp"
              label={t('rateFor', { currency })}
              amount={paid}
              currency={currency}
              rate={rate}
              onRate={setTypedRate}
              hintTestId="handover-freight-hint"
            />
          )}
        </div>
        {!paysNothing && (
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground">{t('paidBy')}</label>
            <Select kind="person" name="paidBy" value={paidBy} placeholder={tph('choosePayer')} onChange={(v) => {
                setPaidBy(v || BUSINESS);
                setRefusal(null);
              }} options={options} />
            <PayerHint payer={payer} currency={currency} />
            {paidBy === ACCOUNTS && <PayFromAccounts choice={accounts} egp={egp} onChange={() => setRefusal(null)} />}
          </div>
        )}
        {amount !== '' && Number.isFinite(rest) && rest > 0 && (
          <p data-testid="left-to-pay" className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Clock className="mt-px h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span>{t.rich('leftToPay', { amount: () => <Money value={rest.toFixed(2)} currency={currency} /> })}</span>
          </p>
        )}
      </div>

      <div>
        <label htmlFor="handover-pieces" className="mb-1 block text-sm font-medium text-foreground">
          {t('piecesIfKnown')}
        </label>
        <input
          id="handover-pieces"
          name="pieces"
          inputMode="numeric"
          autoComplete="off"
          value={pieces}
          onChange={(e) => {
            setPieces(e.target.value.replace(/[^\d]/g, ''));
            setRefusal(null);
          }}
          placeholder={t('piecesPlaceholder')}
          className={qtyInputClass}
        />
        <p className="mt-1 text-xs text-muted-foreground">{t('stillInUaeHint', { count: formatNumber(waiting) })}</p>
      </div>

      <DialogAlert message={refusal} />
    </Dialog>
  );
}

/**
 * Record freight payment (§2, owner 2026-11-20, mockup approved): the day it
 * was paid, how much (the rest still to pay unless changed — less leaves the
 * rest), the rate got (the Exchange rates page's, editable, with the shipped
 * hint "4000 AED × 15.5 = 62,000.00 EGP · Exchange rates page: 1 AED = 15.2
 * EGP"), and who paid. Refusals are the server's, coded.
 */
export function FreightPaymentDialog({
  handover,
  cycleId,
  payers = [],
  onClose,
}: {
  handover: Handover;
  cycleId: string;
  payers?: FreightPayer[];
  onClose: () => void;
}) {
  const t = useTranslations('handovers');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const apiError = useApiError();
  const toast = useToast();
  const refresh = useRefreshShipment();
  const rates = useCurrencyRates();
  const { formatNumber } = useNumberFormat();
  const options = usePayerOptions(payers);
  const currency = handover.freightCurrency;
  const toPay = handover.freightToPay;

  const [day, setDay] = useState(() => businessToday());
  const [amount, setAmount] = useState(() => String(Number(toPay)));
  const [typedRate, setTypedRate] = useState<string | null>(null);
  const [paidBy, setPaidBy] = useState(BUSINESS);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  const rate = currency === 'EGP' ? '1' : (typedRate ?? (rates[currency] != null ? String(rates[currency]) : ''));
  const payer = paidBy === BUSINESS ? undefined : payers.find((p) => p.id === paidBy);
  const egp = inPounds(amount, rate);
  const accounts = useAccountsChoice(cycleId, egp);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    if (amount.trim() === '') {
      setRefusal(t('amountRequired'));
      return;
    }
    if (paidBy === ACCOUNTS && accounts.ids.length === 0) {
      setRefusal(t('accountsNone'));
      return;
    }
    if (paidBy === ACCOUNTS && accounts.short) {
      setRefusal(t('accountsNotEnough', { name: accounts.short.name }));
      return;
    }
    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/shipping/handovers/${handover.id}/freight-payments`, {
        paidOn: day,
        amount: Number(amount),
        ...(currency === 'EGP' || rate === '' ? {} : { rateToEgp: Number(rate) }),
        ...paidByBody(paidBy, accounts.ids),
      });
      refresh();
      toast.success(t('paymentRecorded'));
      onClose();
    } catch (err) {
      setRefusal(apiError(err, t('paymentFailed')));
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog
      data-shipment-dialog="freight-payment"
      cardProps={{ 'data-testid': 'freight-payment-dialog' }}
      title={t('paymentTitle')}
      description={
        <span data-testid="freight-payment-hint">
          {t.rich('paymentHint', {
            n: handover.number,
            amount: () => <Money value={toPay} currency={currency} />,
          })}
        </span>
      }
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <BigAmountField
        id="freight-payment-amount"
        name="amount"
        label={t('amount')}
        required
        value={amount}
        onChange={(v) => {
          setAmount(v);
          setRefusal(null);
        }}
        currency={currency}
        placeholder={tph('money')}
        hint={
          <span data-testid="less-leaves-rest">
            {t('lessLeavesRest', { amount: formatNumber(Number(toPay), { maximumFractionDigits: 2 }) })}
          </span>
        }
      />

      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {t('paidOn')}
          <FieldMark required />
        </label>
        <DatePicker name="paidOn" required disableFuture value={day} onChange={(v) => setDay(v || businessToday())} />
      </div>

      <div>
        <span className="mb-1 block text-sm font-medium text-foreground">{t('rateGot')}</span>
        <RateField
          id="freight-payment-rate"
          name="rateToEgp"
          label={t('rateFor', { currency })}
          amount={amount}
          currency={currency}
          rate={rate}
          onRate={setTypedRate}
          hintTestId="freight-payment-rate-hint"
        />
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">{t('paidBy')}</label>
        <Select kind="person" name="paidBy" value={paidBy} placeholder={tph('choosePayer')} onChange={(v) => {
            setPaidBy(v || BUSINESS);
            setRefusal(null);
          }} options={options} />
        <PayerHint payer={payer} currency={currency} />
        {paidBy === ACCOUNTS && <PayFromAccounts choice={accounts} egp={egp} onChange={() => setRefusal(null)} />}
      </div>

      <DialogAlert message={refusal} />
    </Dialog>
  );
}

/**
 * Record an arrival: which handover it came from (picked by itself when only
 * one is open), the day, and per product how many came. Products are entered
 * only here; each starts empty and shows what still waits in the UAE.
 */
export function RecordArrivalDialog({
  leg,
  handoverId,
  productNames,
  onClose,
}: {
  leg: ShipmentLeg;
  handoverId?: string;
  productNames: Record<string, string>;
  onClose: () => void;
}) {
  const t = useTranslations('handovers');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const announce = useAnnounceStatusMove();
  const refresh = useRefreshShipment();
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();

  const open = (leg.handovers?.handovers ?? []).filter((h) => h.open);
  const [from, setFrom] = useState(handoverId ?? (open.length === 1 ? open[0].id : ''));
  const [day, setDay] = useState(() => businessToday());
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const rows = leg.lines.filter((l) => (l.atOrigin ?? 0) > 0 || Object.prototype.hasOwnProperty.call(typed, l.purchaseOrderItemId));
  const total = rows.reduce((s, r) => s + (parseQty(typed[r.purchaseOrderItemId] ?? '') ?? 0), 0);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    if (!from) {
      setRefusal(t('pickHandover'));
      return;
    }
    const lines: { purchaseOrderItemId: string; qty: number }[] = [];
    for (const row of rows) {
      const qty = parseQty(fieldValue(typed, {}, row.purchaseOrderItemId));
      if (qty === null) {
        setRefusal(t('qtyNotNumber', { product: productNames[row.purchaseOrderItemId] ?? '' }));
        return;
      }
      if (qty !== 0) lines.push({ purchaseOrderItemId: row.purchaseOrderItemId, qty });
    }
    if (lines.length === 0) {
      setRefusal(t('nothingEntered'));
      return;
    }
    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      const res = await api.post(`/shipping/legs/${leg.legId}/arrivals`, { handoverId: from, arrivedOn: day, lines });
      refresh();
      announce(t('arrivalRecorded'), res);
      onClose();
    } catch (err) {
      setRefusal(apiError(err, t('arrivalFailed')));
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog
      data-shipment-dialog="record-arrival"
      cardProps={{ 'data-testid': 'record-arrival-dialog' }}
      title={t('arrivalTitle')}
      description={t('arrivalHint')}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footerStart={<FooterTotal testId="arrival-total" value={formatNumber(total)} hint={t('arrivalTotal')} />}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={tc('save')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {t('from')}
          <FieldMark required />
        </label>
        <Select
          kind="handover"
          name="handoverId"
          value={from}
          onChange={setFrom}
          placeholder={t('pickHandover')}
          options={open.map((h) => ({
            value: h.id,
            label: `${t('handoverN', { n: h.number })} · ${formatDate(h.handedOverOn)}`,
            hint: h.toCome === null ? t('arrivedSoFar', { arrived: h.arrived }) : t('toCome', { count: h.toCome }),
          }))}
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {t('arrivedOnLabel')}
          <FieldMark required />
        </label>
        <DatePicker name="arrivedOn" required disableFuture value={day} onChange={(v) => setDay(v || businessToday())} />
      </div>
      <ProductCounts
        prefix="arrival-qty"
        rows={rows.map((row) => ({
          id: row.purchaseOrderItemId,
          name: productNames[row.purchaseOrderItemId] ?? '—',
          hint: t('inUaeCount', { count: formatNumber(row.atOrigin ?? 0) }),
          value: typed[row.purchaseOrderItemId] ?? '',
          max: row.atOrigin ?? 0,
        }))}
        onType={(id, v) => {
          setTyped((p) => ({ ...p, [id]: v }));
          setRefusal(null);
        }}
      />
      <DialogAlert message={refusal} />
    </Dialog>
  );
}

/**
 * All arrived: closes the handover. When its count says pieces are missing,
 * which products they were — exactly as many as are missing — become lost at
 * full landed cost (§2).
 */
export function AllArrivedDialog({
  leg,
  handover,
  productNames,
  onClose,
}: {
  leg: ShipmentLeg;
  handover: Handover;
  productNames: Record<string, string>;
  onClose: () => void;
}) {
  const t = useTranslations('handovers');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const announce = useAnnounceStatusMove();
  const refresh = useRefreshShipment();
  const { formatNumber } = useNumberFormat();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const missing = handover.toCome ?? 0;
  const rows = leg.lines.filter((l) => (l.atOrigin ?? 0) > 0);
  const given = rows.reduce((s, r) => s + (parseQty(typed[r.purchaseOrderItemId] ?? '') ?? 0), 0);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting.current) return;
    const lost: { purchaseOrderItemId: string; qty: number }[] = [];
    for (const row of rows) {
      const qty = parseQty(typed[row.purchaseOrderItemId] ?? '');
      if (qty === null) {
        setRefusal(t('qtyNotNumber', { product: productNames[row.purchaseOrderItemId] ?? '' }));
        return;
      }
      if (qty !== 0) lost.push({ purchaseOrderItemId: row.purchaseOrderItemId, qty });
    }
    submitting.current = true;
    setPending(true);
    setRefusal(null);
    try {
      const res = await api.post(`/shipping/handovers/${handover.id}/all-arrived`, { on: businessToday(), lost });
      refresh();
      announce(t('allArrivedDone'), res);
      onClose();
    } catch (err) {
      setRefusal(apiError(err, t('allArrivedFailed')));
      submitting.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog
      data-shipment-dialog="all-arrived"
      cardProps={{ 'data-testid': 'all-arrived-dialog' }}
      title={t('allArrivedTitle', { n: handover.number })}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footerStart={
        missing > 0 && (
          <FooterTotal
            testId="missing-said"
            value={t('arrivalOf', { count: formatNumber(given), total: formatNumber(missing) })}
            hint={t('lostSoFar')}
          />
        )
      }
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} label={t('allArrived')} />
        </>
      }
      bodyClassName="space-y-4"
    >
      {missing > 0 ? (
        <>
          <p data-testid="all-arrived-missing" className="rounded-xl bg-muted px-3.5 py-3 text-sm text-foreground">
            {t('missingSay', { pieces: handover.pieces ?? 0, arrived: handover.arrived, missing })}
          </p>
          <ProductCounts
            prefix="lost-qty"
            rows={rows.map((row) => ({
              id: row.purchaseOrderItemId,
              name: productNames[row.purchaseOrderItemId] ?? '—',
              hint: t('inUaeCount', { count: formatNumber(row.atOrigin ?? 0) }),
              value: typed[row.purchaseOrderItemId] ?? '',
              max: row.atOrigin ?? 0,
            }))}
            onType={(id, v) => {
              setTyped((p) => ({ ...p, [id]: v }));
              setRefusal(null);
            }}
          />
        </>
      ) : (
        <p data-testid="all-arrived-nothing-missing" className="text-sm text-foreground">
          {handover.pieces === null ? t('closeNoCount') : t('closeAllCame')}
        </p>
      )}
      <DialogAlert message={refusal} />
    </Dialog>
  );
}

/**
 * The leg's header while some of its freight is still to pay (§2, owner
 * 2026-11-20, mockup approved): "4,000.00 AED paid · 4,000.00 AED to pay",
 * then "≈ 120,000.00 EGP so far · to pay counted at 15.20 until paid".
 */
function LegFreightToPay({ s }: { s: NonNullable<ShipmentLeg['handovers']> }) {
  const t = useTranslations('handovers');
  const fmt = useRate();
  const list = (rows: { currency: string; amount: string }[]) => (
    <>
      {rows.map((c, i) => (
        <span key={c.currency}>
          {i > 0 && ' + '}
          <Money value={c.amount} currency={c.currency} />
        </span>
      ))}
    </>
  );
  return (
    <div data-testid="leg-cost">
      <p data-testid="leg-freight-paid" className="text-base text-foreground">
        {t.rich('paidAndToPay', {
          b: (chunks) => <b className="font-bold">{chunks}</b>,
          paid: () => (s.paidByCurrency.length > 0 ? list(s.paidByCurrency) : <Money value="0" currency={s.toPayByCurrency[0].currency} />),
          toPay: () => <b className="font-bold">{list(s.toPayByCurrency)}</b>,
        })}
      </p>
      <p data-testid="leg-cost-so-far" className="text-[13px] text-muted-foreground">
        {t.rich('soFar', {
          amount: () => <Money value={s.freightEgp} />,
          rate: s.toPayByCurrency.map((c) => fmt(c.rateToEgp)).join(', '),
        })}
      </p>
    </div>
  );
}

/**
 * A handover leg's header figure (owner's coordinator, 2026-11-20): what was
 * actually paid — "10,200.00 AED paid · 141,270.00 EGP", each handover at its
 * own rate — and, while the freight is an estimate, what the whole leg comes
 * to at it, labelled as such. The leg's stored cost (that extrapolation in
 * EGP) is never shown bare beside the freight paid.
 */
export function HandoverLegCost({ leg }: { leg: ShipmentLeg }) {
  const t = useTranslations('handovers');
  const { formatNumber } = useNumberFormat();
  const s = leg.handovers;
  if (!s || s.handovers.length === 0) {
    return (
      <p data-testid="leg-cost" className="text-base font-bold text-warning">
        {t('nothingPaidYet')}
      </p>
    );
  }
  if (s.toPayByCurrency.length > 0) return <LegFreightToPay s={s} />;
  const foreign = s.freightByCurrency.filter((c) => c.currency !== 'EGP');
  return (
    <div data-testid="leg-cost">
      <p data-testid="leg-freight-paid" className="text-base font-bold text-foreground">
        {foreign.length > 0 ? (
          <>
            {t.rich('paid', {
              amount: () => (
                <>
                  {foreign.map((c, i) => (
                    <span key={c.currency}>
                      {i > 0 && ' + '}
                      <Money value={c.amount} currency={c.currency} />
                    </span>
                  ))}
                </>
              ),
            })}
            <span className="text-sm font-normal text-muted-foreground">
              {' · '}
              <Money value={s.freightEgp} />
            </span>
          </>
        ) : (
          t.rich('paid', { amount: () => <Money value={s.freightEgp} /> })
        )}
      </p>
      {!s.final && s.perPiece && s.covered < s.pieces && (
        <p data-testid="leg-cost-estimate" className="text-[13px] text-muted-foreground">
          {t.rich('wholeLegAtEstimate', {
            // From the freight itself, not the rounded per-piece figure: 10,200 × 400 ÷ 190.
            amount: () => (
              <Money
                value={((Number(foreign[0]?.amount ?? s.freightEgp) * s.pieces) / s.covered).toFixed(2)}
                currency={s.perPiece!.currency}
              />
            ),
            count: formatNumber(s.pieces),
          })}
        </p>
      )}
    </div>
  );
}

/**
 * A handover leg's one status (2026-11-20): handovers leave and arrive
 * together, so "partly departed" says nothing. Nothing handed over: not left;
 * handed over, nothing back yet: in transit; then partly arrived / arrived.
 */
export function handoverLegStatus(leg: ShipmentLeg): string {
  const s = leg.handovers;
  if (!s || s.handovers.length === 0) return 'PENDING';
  if (leg.delivered === 0 && leg.lost === 0) return 'IN_TRANSIT';
  return leg.status === 'ARRIVED' ? 'ARRIVED' : 'PARTLY_ARRIVED';
}
