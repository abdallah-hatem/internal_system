'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { businessToday, useDateFormat } from '@/lib/dates';
import { useNumberFormat } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { MAIN_BUTTON, QUIET_BUTTON } from '@/components/cycles/money-person-card';
import { ChoiceCards } from '@/components/ui/choice-cards';
import { CurrencyRateFields } from '@/components/ui/currency-rate-fields';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogAlert, DialogCancel, DialogPrimary } from '@/components/ui/dialog';
import { FieldMark } from '@/components/ui/fields';
import { BigAmountField, EffectBar, EffectPanel, EffectRow } from '@/components/ui/form-parts';
import { CheckCircle, HandCoins, Package, PackageX, PackageSearch, Truck, Edit } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { Money } from '@/components/ui/money';
import { NoteField } from '@/components/ui/popup-parts';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { LEG_CARD, StatusPill } from './leg-parts';
import { ProductCounts } from './ProductCounts';
import { useRefreshShipment } from './ShipmentDialog';
import {
  FROZEN_STATUSES,
  missingDays,
  num,
  parseQty,
  productNamesOf,
  refundInEgp,
  type MissingGoods,
  type Shipment,
  type ShipmentLeg,
} from './shipment-model';

/*
 * Missing, not sure yet (BUSINESS_LOGIC §1, owner 2026-12-30, from a mockup):
 * pieces that did not arrive and may still turn up, be paid for, or be lost.
 * They stay among the pieces still to come, so no figure moves until a partner
 * says what happened; every number here is the server's.
 */

const CURRENCIES = ['EGP', 'USD', 'AED', 'CNY'];
const HOLDERS = ['SHIPPING_PROVIDER', 'SUPPLIER'] as const;

type Pending = { kind: 'edit' | 'what' | 'remove' | 'done'; id: string } | null;

/**
 * The card as a cycle shows it, from its shipment: the Overview and the
 * Shipment tab draw this same one (owner 2027-01-01), with the same buttons.
 */
export function CycleMissingCard({ shipment, cycleStatus }: { shipment: Shipment | undefined; cycleStatus: string }) {
  const locale = useLocale();
  const canDecide = useCan('shipment.missing');
  if (!shipment) return null;
  return (
    <MissingCard
      missing={shipment.missing ?? []}
      riskEgp={num(shipment.missingRiskEgp)}
      legs={shipment.legs ?? []}
      productNames={productNamesOf(shipment, locale)}
      canDecide={canDecide}
      frozen={FROZEN_STATUSES.includes(shipment.status ?? cycleStatus)}
    />
  );
}

/** What is missing, who had it, and what can be said about it. */
export function MissingCard({
  missing,
  riskEgp,
  legs,
  productNames,
  canDecide,
  frozen,
}: {
  missing: MissingGoods[];
  riskEgp: number;
  legs: ShipmentLeg[];
  productNames: Record<string, string>;
  canDecide: boolean;
  frozen: boolean;
}) {
  const t = useTranslations('missing');
  const { formatDate } = useDateFormat();
  const { formatNumber } = useNumberFormat();
  const [open, setOpen] = useState<Pending>(null);
  const close = () => setOpen(null);
  if (missing.length === 0) return null;

  const n = (v: number) => formatNumber(v, { maximumFractionDigits: 3 });
  const unsure = missing.filter((m) => m.paidEgp === null).reduce((s, m) => s + m.qty, 0);
  const at = open && missing.find((m) => m.id === open.id);
  const legOf = (m: MissingGoods) => legs.find((l) => l.legId === m.legId);

  return (
    <div data-testid="missing-card" className={cn(LEG_CARD, 'space-y-3')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-extrabold text-foreground">{t('title')}</h3>
        {unsure > 0 && (
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill data-testid="missing-count" tone="waiting">
              {t('notSure', { count: unsure, n: n(unsure) })}
            </StatusPill>
            <span data-testid="missing-risk" className="text-sm text-muted-foreground">
              {t.rich('atRisk', { amount: () => <b className="font-bold text-foreground"><Money value={riskEgp} /></b> })}
            </span>
          </span>
        )}
      </div>
      <ul className="divide-y divide-border">
        {missing.map((m) => {
          const leg = legOf(m);
          const paid = m.paidEgp !== null;
          return (
            <li key={m.id} data-testid="missing-row" className="space-y-2.5 py-3 first:pt-0 last:pb-0">
              <div className="space-y-1">
                <p className="font-semibold text-foreground">
                  <LatinText>{productNames[m.purchaseOrderItemId] ?? '—'}</LatinText>{' '}
                  <span className="whitespace-nowrap font-medium text-muted-foreground">{t('pieces', { count: m.qty, n: n(m.qty) })}</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {t('since', { date: formatDate(m.missingSince), count: missingDays(m.missingSince, businessToday()) })}{' '}
                  {t(m.holder === 'SUPPLIER' ? 'withSupplier' : 'withCompany', { leg: leg?.sequence ?? 1 })}
                </p>
                {paid && (
                  <p data-testid="missing-left" className="text-sm font-medium text-warning">
                    {t.rich('leftToPay', { paid: () => <Money value={num(m.paidEgp)} />, left: () => <Money value={num(m.leftEgp)} /> })}
                  </p>
                )}
                {m.note && <p dir="auto" className="text-sm text-foreground [overflow-wrap:anywhere]">{m.note}</p>}
              </div>
              {canDecide && (!frozen || paid) && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" data-testid="missing-what" onClick={() => setOpen({ kind: 'what', id: m.id })} className={MAIN_BUTTON}>
                    {t(paid ? 'morePaid' : 'whatHappened')}
                  </button>
                  {paid && (
                    <button type="button" data-testid="missing-done" onClick={() => setOpen({ kind: 'done', id: m.id })} className={QUIET_BUTTON}>
                      {t('stopWaiting')}
                    </button>
                  )}
                  <button type="button" data-testid="missing-edit" onClick={() => setOpen({ kind: 'edit', id: m.id })} className={QUIET_BUTTON}>
                    <Edit className="size-4" aria-hidden="true" /> {t('edit')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {at && open.kind === 'what' && (
        <WhatHappenedDialog row={at} leg={legOf(at)} name={productNames[at.purchaseOrderItemId] ?? '—'} onClose={close} />
      )}
      {at && open.kind === 'edit' && (
        <MarkMissingDialog row={at} productNames={productNames} onClose={close} onRemove={at.paidEgp === null ? () => setOpen({ kind: 'remove', id: at.id }) : undefined} />
      )}
      {at && open.kind === 'remove' && (
        <ConfirmActionDialog
          testId="missing-remove"
          title={t('removeTitle')}
          outcomes={[
            { kind: 'stops', what: t('removeStops') },
            { kind: 'stays', what: t('removeStays') },
          ]}
          confirmLabel={t('remove')}
          successMessage={t('removed')}
          failMessage={t('failed')}
          action={() => api.delete(`/shipping/missing/${at.id}`)}
          onClose={close}
        />
      )}
      {at && open.kind === 'done' && (
        <ConfirmActionDialog
          testId="missing-stop"
          title={t('stopTitle')}
          outcomes={[
            { kind: 'stops', what: t('stopStops') },
            { kind: 'stays', what: t('stopStays') },
          ]}
          confirmLabel={t('stopWaiting')}
          successMessage={t('saved')}
          failMessage={t('failed')}
          action={() => api.post(`/shipping/missing/${at.id}/done`)}
          onClose={close}
        />
      )}
    </div>
  );
}

/** Mark pieces of a leg missing, or correct a record already there (`row`). */
export function MarkMissingDialog({
  leg,
  free = [],
  row,
  productNames,
  onClose,
  onRemove,
}: {
  leg?: ShipmentLeg;
  /** How many of each product could still be marked, the server's figure. */
  free?: { purchaseOrderItemId: string; qty: number }[];
  row?: MissingGoods;
  productNames: Record<string, string>;
  onClose: () => void;
  onRemove?: () => void;
}) {
  const t = useTranslations('missing');
  const ts = useTranslations('shipment');
  const tc = useTranslations('common');
  const apiError = useApiError();
  const toast = useToast();
  const refresh = useRefreshShipment();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [holder, setHolder] = useState<string>(row?.holder ?? 'SHIPPING_PROVIDER');
  const [since, setSince] = useState(() => row?.missingSince ?? businessToday());
  const [note, setNote] = useState(row?.note ?? '');
  const [remind, setRemind] = useState(() => (row ? String(row.remindEveryDays ?? 0) : '14'));
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (sending.current) return;
    const lines = [];
    if (!row) {
      for (const f of free) {
        const qty = parseQty(typed[f.purchaseOrderItemId] ?? '');
        if (qty === null) {
          setRefusal(ts('qtyNotNumber', { product: productNames[f.purchaseOrderItemId] ?? '' }));
          return;
        }
        if (qty !== 0) lines.push({ purchaseOrderItemId: f.purchaseOrderItemId, qty });
      }
      if (lines.length === 0) {
        setRefusal(ts('nothingEntered'));
        return;
      }
    }
    const details = {
      holder,
      missingSince: since,
      note: note.trim() || null,
      remindEveryDays: Number(remind) || null,
    };
    sending.current = true;
    setPending(true);
    setRefusal(null);
    try {
      if (row) await api.put(`/shipping/missing/${row.id}`, details);
      else await api.post(`/shipping/legs/${leg!.legId}/missing`, { ...details, lines });
    } catch (err) {
      setRefusal(apiError(err, t('failed')));
      sending.current = false;
      setPending(false);
      return;
    }
    refresh();
    toast.success(t(row ? 'saved' : 'marked'));
    onClose();
  };

  return (
    <Dialog
      data-shipment-dialog="mark-missing"
      title={t(row ? 'editTitle' : 'mark')}
      description={row ? undefined : t('markHint')}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <DialogCancel onClick={onClose} disabled={pending} label={tc('cancel')} />
          <DialogPrimary pending={pending} icon={null} label={row ? tc('save') : t('mark')} />
        </>
      }
      bodyClassName="space-y-5"
    >
      {!row && (
        <ProductCounts
          prefix="missing-qty"
          rows={free.map((f) => ({
            id: f.purchaseOrderItemId,
            name: productNames[f.purchaseOrderItemId] ?? '—',
            hint: ts('upTo', { count: f.qty }),
            value: typed[f.purchaseOrderItemId] ?? '',
            max: f.qty,
          }))}
          onType={(id, value) => {
            setTyped((prev) => ({ ...prev, [id]: value }));
            setRefusal(null);
          }}
        />
      )}
      <ChoiceCards
        name="holder"
        compact
        columns="grid-cols-2"
        legend={t('whoHad')}
        value={holder}
        onChange={setHolder}
        options={HOLDERS.map((h) => ({
          value: h,
          label: t(h === 'SUPPLIER' ? 'supplier' : 'company'),
          icon: h === 'SUPPLIER' ? Package : Truck,
        }))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <DayField label={t('sinceLabel')} name="missingSince" value={since} onChange={setSince} />
        <div>
          <label htmlFor="missing-remind" className="mb-1 block text-sm font-medium text-foreground">{t('remind')}</label>
          <Select
            id="missing-remind"
            kind="period"
            value={remind}
            onChange={setRemind}
            searchable={false}
            placeholder={t('never')}
            options={[
              { value: '7', label: t('every7') },
              { value: '14', label: t('every14') },
              { value: '30', label: t('every30') },
              { value: '0', label: t('never') },
            ]}
          />
        </div>
      </div>
      <NoteField id="missing-note" label={ts('note')} value={note} onChange={setNote} placeholder={t('notePlaceholder')} />
      {onRemove && (
        <button type="button" data-testid="missing-unmark" onClick={onRemove} className="min-h-11 cursor-pointer text-start text-sm font-semibold text-destructive hover:underline sm:min-h-9">
          {t('notMissing')}
        </button>
      )}
      <DialogAlert message={refusal} />
    </Dialog>
  );
}

function DayField({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-foreground">
        {label}
        <FieldMark required />
      </label>
      <DatePicker name={name} required disableFuture value={value} onChange={(v) => onChange(v || businessToday())} />
    </div>
  );
}

type Outcome = 'arrived' | 'paid' | 'lost';

/**
 * What became of them: choose, then say the little that answer needs. A record
 * already paid for in part opens on the money, the only thing left to say.
 */
export function WhatHappenedDialog({ row, leg, name, onClose }: { row: MissingGoods; leg?: ShipmentLeg; name: string; onClose: () => void }) {
  const t = useTranslations('missing');
  const ts = useTranslations('shipment');
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const apiError = useApiError();
  const toast = useToast();
  const refresh = useRefreshShipment();
  const { formatNumber } = useNumberFormat();
  const again = row.paidEgp !== null;

  const [outcome, setOutcome] = useState<Outcome>(again ? 'paid' : 'arrived');
  const [step, setStep] = useState<'choose' | 'say'>(again ? 'say' : 'choose');
  const [qtyText, setQtyText] = useState(String(row.qty));
  const [day, setDay] = useState(() => businessToday());
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EGP');
  const [rate, setRate] = useState('1');
  const [payer, setPayer] = useState<string>(row.holder);
  const [rest, setRest] = useState('waiting');
  const lots = leg?.usesHandovers ? (leg.handovers?.handovers ?? []).filter((h) => h.open) : [];
  const [lot, setLot] = useState('');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);

  const qty = parseQty(qtyText);
  const share = qty === null || again ? 1 : qty / row.qty;
  const left = Math.round(num(row.leftEgp) * share * 100) / 100;
  const paidNow = refundInEgp(amount, rate);
  const leftCents = Math.round(left * 100) - Math.round((paidNow ?? 0) * 100);
  // Freight still to pay on the leg: a loss fixes its cost (§2).
  const toPay = again || outcome === 'arrived' ? [] : (leg?.handovers?.toPayByCurrency ?? []);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (step === 'choose') {
      setStep('say');
      return;
    }
    if (sending.current) return;
    if (!again && qty === null) {
      setRefusal(ts('qtyNotNumber', { product: name }));
      return;
    }
    if (outcome === 'paid' && !(Number(amount) > 0)) {
      setRefusal(ts('amountNotPositive'));
      return;
    }
    if (outcome === 'paid' && !(Number(rate) > 0)) {
      setRefusal(ts('rateRequired'));
      return;
    }
    if (!again && lots.length > 1 && !lot) {
      setRefusal(t('chooseHandover'));
      return;
    }
    const which = again ? {} : { qty, handoverId: lot || undefined };
    const body =
      outcome === 'arrived'
        ? { ...which, arrivedOn: day }
        : outcome === 'lost'
          ? which
          : {
              ...which,
              amount: Number(amount),
              currency,
              fxRateToEgp: currency === 'EGP' ? 1 : Number(rate),
              recordedOn: day,
              payer,
              more: leftCents > 0 && rest === 'waiting',
            };
    sending.current = true;
    setPending(true);
    setRefusal(null);
    try {
      await api.post(`/shipping/missing/${row.id}/${outcome}`, body);
    } catch (err) {
      setRefusal(apiError(err, t('failed')));
      sending.current = false;
      setPending(false);
      return;
    }
    refresh();
    toast.success(t(outcome === 'arrived' ? 'arrivedDone' : outcome === 'lost' ? 'lostDone' : 'paidDone'));
    onClose();
  };

  const titles = { arrived: t('arrived'), paid: t('paid'), lost: t('lost') };
  return (
    <Dialog
      data-shipment-dialog="missing-what"
      title={step === 'choose' ? t('whatHappened') : titles[outcome]}
      description={t.rich('subject', { product: name, count: row.qty, n: formatNumber(row.qty, { maximumFractionDigits: 3 }), name: (c) => <LatinText>{c}</LatinText> })}
      onClose={onClose}
      busy={pending}
      onSubmit={(e) => void submit(e)}
      footer={
        step === 'choose' ? (
          <>
            <DialogCancel onClick={onClose} label={tc('cancel')} />
            <DialogPrimary icon={null} label={t('continue')} />
          </>
        ) : (
          <>
            {!again && (
              <button
                type="button"
                onClick={() => {
                  setStep('choose');
                  setRefusal(null);
                }}
                disabled={pending}
                className="min-h-11 cursor-pointer rounded-lg px-4 py-2 text-sm text-muted-foreground hover:bg-muted disabled:cursor-not-allowed sm:min-h-10"
              >
                {ts('back')}
              </button>
            )}
            <DialogPrimary pending={pending} destructive={outcome === 'lost'} icon={null} label={outcome === 'lost' ? t('countLost') : tc('save')} />
          </>
        )
      }
      bodyClassName="space-y-5"
    >
      {step === 'choose' ? (
        <ChoiceCards
          name="outcome"
          // The pop-up's title already asks it.
          legend={<span className="sr-only">{t('whatHappened')}</span>}
          columns="sm:grid-cols-1"
          value={outcome}
          onChange={(v) => setOutcome(v as Outcome)}
          options={[
            { value: 'arrived', label: titles.arrived, icon: CheckCircle, description: t(leg?.isLast === false ? 'arrivedNextHint' : 'arrivedHint') },
            { value: 'paid', label: titles.paid, icon: HandCoins, description: t('paidHint') },
            { value: 'lost', label: titles.lost, icon: PackageX, description: t('lostHint') },
          ]}
        />
      ) : (
        <>
          {!again && row.qty !== 1 && (
            <ProductCounts
              prefix="missing-qty"
              rows={[{ id: row.id, name, hint: ts('upTo', { count: row.qty }), value: qtyText, max: row.qty }]}
              onType={(_, value) => {
                setQtyText(value);
                setRefusal(null);
              }}
            />
          )}
          {!again && lots.length > 1 && (
            <ChoiceCards
              name="handover"
              compact
              columns="grid-cols-2"
              legend={t('fromHandover')}
              value={lot}
              onChange={(v) => {
                setLot(v);
                setRefusal(null);
              }}
              options={lots.map((h) => ({ value: h.id, label: t('handover', { number: h.number }), icon: Truck }))}
            />
          )}
          {outcome === 'arrived' && <DayField label={t('arrivedOn')} name="arrivedOn" value={day} onChange={setDay} />}
          {outcome === 'paid' && (
            <>
              <BigAmountField
                id="missing-amount"
                label={ts('refundAmount')}
                required
                value={amount}
                onChange={(raw) => {
                  setAmount(raw);
                  setRefusal(null);
                }}
                currency={currency}
                placeholder={tph('money')}
                error={leftCents < 0 ? ts('moreThanLoss') : undefined}
              />
              <CurrencyRateFields
                rateName="fxRateToEgp"
                currencies={CURRENCIES}
                defaultCurrency="EGP"
                currencyLabel={ts('currency')}
                rateLabel={ts('fxRate')}
                required
                onCurrencyChange={setCurrency}
                onRateChange={setRate}
                trail={<DayField label={ts('refundedOn')} name="recordedOn" value={day} onChange={setDay} />}
              />
              <ChoiceCards
                name="payer"
                compact
                columns="grid-cols-2"
                legend={t('whoPaid')}
                value={payer}
                onChange={setPayer}
                options={HOLDERS.map((h) => ({ value: h, label: t(h === 'SUPPLIER' ? 'supplier' : 'company'), icon: h === 'SUPPLIER' ? Package : Truck }))}
              />
              {leftCents > 0 && paidNow !== null && (
                <ChoiceCards
                  name="rest"
                  compact
                  columns="grid-cols-2"
                  legend={t('andTheRest')}
                  value={rest}
                  onChange={setRest}
                  options={[
                    { value: 'waiting', label: t('stillWaiting'), icon: PackageSearch },
                    { value: 'all', label: t('thatsAll'), icon: CheckCircle },
                  ]}
                />
              )}
            </>
          )}
          {outcome !== 'arrived' && (
            <EffectPanel testId="missing-effect">
              {outcome === 'paid' && <EffectBar total={left} parts={[{ value: paidNow ?? 0, tone: 'good' }]} />}
              <EffectRow label={t(again ? 'leftNow' : 'itCost')} value={<Money value={left} />} />
              {outcome === 'paid' && (
                <EffectRow label={t('paidBack')} value={paidNow === null ? '—' : <Money value={paidNow} />} tone={paidNow === null ? 'plain' : 'good'} />
              )}
              <EffectRow
                rule
                label={t('yourLoss')}
                value={<Money value={Math.max(0, outcome === 'lost' ? Math.round(left * 100) : leftCents) / 100} />}
                tone={outcome === 'lost' || leftCents > 0 ? 'bad' : 'good'}
              />
              {outcome === 'paid' && leftCents > 0 && rest === 'waiting' && <p className="text-xs text-muted-foreground">{t('restHint')}</p>}
            </EffectPanel>
          )}
          {toPay.length > 0 && (
            <p data-testid="missing-freight" className="rounded-lg bg-warning/12 px-3 py-2 text-sm text-foreground">
              {t.rich('freightFirst', {
                amount: () => (
                  <>
                    {toPay.map((p, i) => (
                      <span key={p.currency}>
                        {i > 0 && ' + '}
                        <Money value={num(p.amount)} currency={p.currency} />
                      </span>
                    ))}
                  </>
                ),
              })}
            </p>
          )}
        </>
      )}
      <DialogAlert message={refusal} />
    </Dialog>
  );
}
