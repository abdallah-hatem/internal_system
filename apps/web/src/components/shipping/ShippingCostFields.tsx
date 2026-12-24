'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useNumberFormat } from '@/lib/numbers';
import { Select } from '../ui/select';
import { MoneyInput } from '../ui/money-input';
import { FieldMark } from '../ui/fields';
import { AnswerCards } from '../ui/popup-parts';
import { Banknote, Package, Scale } from '../ui/icons';
import { useCurrencyRates } from '../../lib/currency-rates';
import { CurrentRateHint } from '../ui/currency-rate-fields';
import { useCodeLabel } from '../../lib/labels';

export type CostBasis = 'PER_PIECE' | 'PER_WEIGHT' | 'FLAT';

export interface ShippingCostDefaults {
  costBasis?: CostBasis;
  ratePerUnit?: number | string | null;
  chargeablePieces?: number | string | null;
  chargeableWeightKg?: number | string | null;
  currency?: string | null;
  fxRateToEgp?: number | string | null;
  amount?: number | string | null;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** A leg's cost as typed, whatever is filled in so far. */
export interface LegCost {
  costBasis?: string | null;
  ratePerUnit?: unknown;
  chargeablePieces?: unknown;
  chargeableWeightKg?: unknown;
  amount?: unknown;
  currency?: string | null;
  fxRateToEgp?: unknown;
}

/**
 * What a leg comes to, in its own currency and in pounds. `egp` is null when a
 * foreign currency has no rate: it used to be counted one to one, so 1,000
 * dollars read as 1,000 pounds until somebody typed the rate.
 */
export function legCostOf(leg: LegCost): { native: number; egp: number | null } {
  const native =
    leg.costBasis === 'PER_WEIGHT'
      ? num(leg.ratePerUnit) * num(leg.chargeableWeightKg)
      : leg.costBasis === 'FLAT'
        ? num(leg.amount)
        : num(leg.ratePerUnit) * num(leg.chargeablePieces);
  if (!leg.currency || leg.currency === 'EGP') return { native, egp: native };
  const fx = num(leg.fxRateToEgp);
  return { native, egp: fx > 0 ? native * fx : null };
}

/** A leg's cost as the form stands, for a pop-up that shows it in its footer. */
export interface LegCostNow {
  costBasis: CostBasis;
  currency: string;
  native: number;
  /** Null while a foreign currency has no rate. */
  egp: number | null;
  /** False until everything the basis asks for is typed: there is no total yet, not a total of nothing. */
  entered: boolean;
}

/**
 * Cost capture for a single shipping leg.
 *
 * Shipping is usually quoted per piece, sometimes by weight, and occasionally
 * as one agreed figure (the UAE->Egypt payment that bundles service, customs
 * and handling). The rate-based options derive the total instead of asking for
 * it, so the per-piece rate itself stays on the record.
 */
export function ShippingCostFields({
  defaults,
  namePrefix = '',
  title,
  orderedPieces,
  legPieces,
  cards = false,
  onCostChange,
}: {
  defaults?: ShippingCostDefaults;
  /** Namespace for field names so several legs can share one form. */
  namePrefix?: string;
  title?: string;
  /**
   * Total quantity ordered on the cycle, used to seed the piece count.
   *
   * It is a starting value, not the answer: this field is what the forwarder
   * billed for, which is often cartons rather than units, and a leg may carry
   * only part of the order. Those cases are the reason the number is asked for
   * at all — but the common case is "all of it, billed per unit", and there is
   * no sense making someone retype a number the order already carries.
   */
  orderedPieces?: number;
  /**
   * The units that actually travelled on this leg, when the shipment knows
   * them — editing a leg whose goods have left. Fills an empty piece count,
   * and a typed count that disagrees is called out with the real one beside
   * it (owner 2026-10-17: leg 2 was billed for 100 pieces while 230 went on
   * it, and nothing on the form said so). When known it IS the count: shown,
   * not typed — the server sets it the same way for every caller.
   */
  legPieces?: number;
  /**
   * The leg pop-ups' look (owner 2026-12-24): how it is charged is three cards,
   * its figures and the currency share a row, and the total is the pop-up's
   * footer, from `onCostChange`. The same names, values and rules as without it.
   */
  cards?: boolean;
  /** Told the cost as it changes. Pass a state setter: it is an effect's dependency. */
  onCostChange?: (cost: LegCostNow) => void;
}) {
  const t = useTranslations('shippingCost');
  const tw = useTranslations('wizard');
  const tph = useTranslations('placeholders');
  const { formatMoney, formatNumber } = useNumberFormat();
  const codeLabel = useCodeLabel();
  const n = (field: string) => `${namePrefix}${field}`;
  const [basis, setBasis] = useState<CostBasis>(defaults?.costBasis ?? 'PER_PIECE');
  const [rate, setRate] = useState(String(defaults?.ratePerUnit ?? ''));
  const [typedPieces, setPieces] = useState(
    String(defaults?.chargeablePieces ?? (orderedPieces ? orderedPieces : '')),
  );
  // The leg's own count, when the shipment knows it, is the count.
  const pieces = legPieces ? String(legPieces) : typedPieces;
  const [weight, setWeight] = useState(String(defaults?.chargeableWeightKg ?? ''));
  const [amount, setAmount] = useState(String(defaults?.amount ?? ''));
  const [currency, setCurrency] = useState(defaults?.currency ?? 'EGP');
  const [fx, setFx] = useState(
    // Not `?? '1'`: a leg in AED with no rate yet would have been costed one
    // to one against the pound, silently and with no sign anything was wrong.
    defaults?.fxRateToEgp != null ? String(defaults.fxRateToEgp) : '',
  );
  const rates = useCurrencyRates();
  const uid = useId();

  // Fill in the rate for the currency already on the form. A leg loaded in AED
  // should read 13.85 without the currency being re-picked; a rate already
  // stored on the leg is left exactly as it was.
  useEffect(() => {
    if (currency === 'EGP') return;
    const known = rates[currency];
    if (known == null) return;
    setFx((prev) => (prev ? prev : String(known)));
  }, [currency, rates]);

  const { native, egp } = legCostOf({
    costBasis: basis,
    ratePerUnit: rate,
    chargeablePieces: pieces,
    chargeableWeightKg: weight,
    amount,
    currency,
    fxRateToEgp: fx,
  });

  const filled = (v: string) => v.trim() !== '';
  const entered =
    basis === 'FLAT' ? filled(amount) : filled(rate) && filled(basis === 'PER_WEIGHT' ? weight : pieces);
  useEffect(
    () => onCostChange?.({ costBasis: basis, currency, native, egp, entered }),
    [onCostChange, basis, currency, native, egp, entered],
  );

  const pickCurrency = (v: string) => {
    setCurrency(v);
    // Fill in the current rate. It stays editable: a leg should be
    // costed at the rate the shipment was actually paid at.
    setFx(v === 'EGP' ? '1' : rates[v] != null ? String(rates[v]) : '');
  };
  const currencies = ['EGP', 'USD', 'AED', 'CNY'].map((c) => ({
    value: c,
    label: c,
    hint: c === 'EGP' ? undefined : rates[c] != null ? `${rates[c]} EGP` : tw('noRateSet'),
  }));

  if (cards) {
    const field =
      'w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none';
    const caption = 'mb-1 block text-sm font-medium text-foreground';
    return (
      <div data-testid="leg-cost-fields" className="space-y-4">
        <AnswerCards
          three
          name={n('costBasis')}
          legend={t('chargedBy')}
          value={basis}
          onChange={(v) => setBasis(v as CostBasis)}
          options={[
            { value: 'PER_WEIGHT', label: t('byWeight'), icon: Scale },
            { value: 'PER_PIECE', label: t('byPiece'), icon: Package },
            { value: 'FLAT', label: t('byTotal'), icon: Banknote },
          ]}
        />

        <div className="field-row grid grid-cols-3 gap-3">
          {basis === 'FLAT' ? (
            <div className="col-span-2">
              <label htmlFor={`${uid}-amount`} className={caption}>
                {t('byTotal')}
                <FieldMark required />
              </label>
              <MoneyInput id={`${uid}-amount`} required {...{ name: n('amount') }} value={amount} onChange={setAmount} placeholder={tph('money')} className={field} />
            </div>
          ) : (
            <>
              {basis === 'PER_WEIGHT' ? (
                <div>
                  <label htmlFor={`${uid}-weight`} className={caption}>
                    {t('byWeight')}
                    <FieldMark required />
                  </label>
                  <span className="relative block">
                    <input
                      id={`${uid}-weight`} aria-describedby={`${uid}-kg`}
                      type="number" step="0.001" min="0" required
                      {...{ name: n('chargeableWeightKg') }} value={weight} onChange={(e) => setWeight(e.target.value)}
                      placeholder={tph('weightKg')} className={`${field} pe-9`}
                    />
                    <span id={`${uid}-kg`} className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-semibold text-muted-foreground">
                      {t('kg')}
                    </span>
                  </span>
                </div>
              ) : (
                <div>
                  <label htmlFor={`${uid}-pieces`} className={caption}>
                    {t('pieces')}
                    <FieldMark required />
                  </label>
                  <input
                    id={`${uid}-pieces`}
                    type="number" step="0.001" min="0" required
                    {...{ name: n('chargeablePieces') }} value={pieces} onChange={(e) => setPieces(e.target.value)}
                    readOnly={!!legPieces}
                    aria-describedby={legPieces ? n('leg-pieces-note') : undefined}
                    placeholder={tph('pieces')} className={`${field} ${legPieces ? 'cursor-default bg-muted text-muted-foreground' : ''}`}
                  />
                </div>
              )}
              <div>
                <label htmlFor={`${uid}-rate`} className={caption}>
                  {t(basis === 'PER_WEIGHT' ? 'perKg' : 'perPiece')}
                  <FieldMark required />
                </label>
                <MoneyInput id={`${uid}-rate`} required {...{ name: n('ratePerUnit') }} value={rate} onChange={setRate} placeholder={tph('money')} className={field} />
              </div>
            </>
          )}
          <div>
            <label htmlFor={`${uid}-currency`} className={caption}>{t('currency')}</label>
            <Select kind="currency" id={`${uid}-currency`} name={n('currency')} value={currency} placeholder={tph('chooseCurrency')} onChange={pickCurrency} options={currencies} />
          </div>
        </div>

        {basis === 'PER_PIECE' && !!legPieces && (
          <p id={n('leg-pieces-note')} data-testid="leg-pieces-note" className="text-xs text-muted-foreground">
            {t('legHasPieces', { count: legPieces })}
          </p>
        )}

        {currency === 'EGP' ? (
          <input type="hidden" {...{ name: n('fxRateToEgp') }} value="1" />
        ) : (
          <div>
            <label htmlFor={`${uid}-fx`} className={caption}>
              {t('fxRate')}
              <FieldMark required />
            </label>
            <input
              id={`${uid}-fx`}
              type="number" step="0.0001" min="0" required
              {...{ name: n('fxRateToEgp') }} value={fx} onChange={(e) => setFx(e.target.value)}
              placeholder={rates[currency] != null ? String(rates[currency]) : tph('fxRate')} className={field}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {rates[currency] != null ? <CurrentRateHint currency={currency} rate={rates[currency]} /> : tw('noRateRecorded', { currency })}
            </p>
          </div>
        )}
      </div>
    );
  }

  const input =
    'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500';
  const label = 'block text-sm font-medium text-gray-700 mb-1';

  return (
    // On a phone this sits inside a leg inside the step card. A third box with
    // its own border and padding left a ~200px column, so below sm it is a
    // section divided by a rule rather than a card.
    <div className="space-y-4 border-t border-gray-200 pt-4 sm:rounded-xl sm:border sm:bg-gray-50/60 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold text-gray-900">{title ?? t('title')}</h3>
        <span className="text-xs text-gray-500">{t('howCharged')}</span>
      </div>

      <div>
        <label className={label}>{t('chargedBy')}</label>
        <Select
          kind="basis"
          name={n('costBasis')}
          value={basis}
          placeholder={tph('chooseCostBasis')}
          onChange={(v) => setBasis(v as CostBasis)}
          options={[
            // A shipping bill is often one total (owner 2026-10-17: "why am I
            // entering the number of pieces?"), so the flat amount is offered
            // first. Where a new leg starts is legCostStart's (leg-plan.ts).
            { value: 'FLAT', label: codeLabel('costBasis', 'FLAT') },
            { value: 'PER_PIECE', label: codeLabel('costBasis', 'PER_PIECE') },
            { value: 'PER_WEIGHT', label: t('perWeightKg') },
          ]}
        />
      </div>

      {basis === 'PER_PIECE' && (
        <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={label}>
              {t('costPerPiece')}<span className="text-red-500 ms-1">*</span>
            </label>
            <MoneyInput
              required
              {...{ name: n('ratePerUnit') }} value={rate} onChange={setRate}
              placeholder={tph('money')} className={`${input} text-start`}
            />
          </div>
          <div>
            <label className={label}>
              {t('numberOfPieces')}<span className="text-red-500 ms-1">*</span>
            </label>
            <input
              type="number" step="0.001" min="0" required
              {...{ name: n('chargeablePieces') }} value={pieces} onChange={(e) => setPieces(e.target.value)}
              readOnly={!!legPieces}
              aria-describedby={legPieces ? n('leg-pieces-note') : undefined}
              placeholder={tph('pieces')} className={`${input} ${legPieces ? 'cursor-default bg-muted text-muted-foreground' : ''}`}
            />
            {legPieces ? (
              <p id={n('leg-pieces-note')} data-testid="leg-pieces-note" className="mt-1 text-xs text-muted-foreground">
                {t('legHasPieces', { count: legPieces })}
              </p>
            ) : orderedPieces ? (
              <p className="mt-1 text-xs text-gray-500">
                {num(pieces) === orderedPieces ? (
                  <>{t('piecesPrefilled', { ordered: orderedPieces })}</>
                ) : (
                  <>
                    {t('orderHasPieces', { ordered: orderedPieces })}{' '}
                    <button
                      type="button"
                      onClick={() => setPieces(String(orderedPieces))}
                      className="font-medium text-primary-600 underline underline-offset-2 hover:text-primary-700"
                    >
                      {t('useThat')}
                    </button>
                  </>
                )}
              </p>
            ) : null}
          </div>
        </div>
      )}

      {basis === 'PER_WEIGHT' && (
        <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={label}>
              {t('costPerKg')}<span className="text-red-500 ms-1">*</span>
            </label>
            <MoneyInput
              required
              {...{ name: n('ratePerUnit') }} value={rate} onChange={setRate}
              placeholder={tph('money')} className={`${input} text-start`}
            />
          </div>
          <div>
            <label className={label}>
              {t('totalWeightKg')}<span className="text-red-500 ms-1">*</span>
            </label>
            <input
              type="number" step="0.001" min="0" required
              {...{ name: n('chargeableWeightKg') }} value={weight} onChange={(e) => setWeight(e.target.value)}
              placeholder={tph('weightKg')} className={input}
            />
          </div>
        </div>
      )}

      {basis === 'FLAT' && (
        <div>
          <label className={label}>
            {t('totalCost')}<span className="text-red-500 ms-1">*</span>
          </label>
          <MoneyInput
            required
            {...{ name: n('amount') }} value={amount} onChange={setAmount}
            placeholder={tph('money')} className={`${input} text-start`}
          />
        </div>
      )}

      <div className="field-row grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={label}>{t('currency')}</label>
          <Select
            kind="currency"
            name={n('currency')}
            value={currency}
            placeholder={tph('chooseCurrency')}
            onChange={pickCurrency}
            options={currencies}
          />
        </div>
        {currency !== 'EGP' && (
          <div>
            <label className={label}>
              {t('fxRate')}<span className="text-red-500 ms-1">*</span>
            </label>
            <input
              type="number" step="0.0001" min="0" required
              {...{ name: n('fxRateToEgp') }} value={fx} onChange={(e) => setFx(e.target.value)}
              placeholder={rates[currency] != null ? String(rates[currency]) : tph('fxRate')} className={input}
            />
            <p className="mt-1 text-xs text-gray-400">
              {rates[currency] != null
                ? <CurrentRateHint currency={currency} rate={rates[currency]} />
                : tw('noRateRecorded', { currency })}
            </p>
          </div>
        )}
      </div>
      {currency === 'EGP' && <input type="hidden" {...{ name: n('fxRateToEgp') }} value="1" />}

      <div
        data-testid={`leg-cost-preview${namePrefix ? "-" + namePrefix.replace(/\W/g, "") : ""}`}
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-white border border-gray-200 px-3 py-2"
      >
        <span className="text-sm text-gray-600">{t('legTotal')}</span>
        {/* Latin digits in both languages, and each figure kept whole: the
            browser's locale used to give Arabic-Indic digits, and the
            bracketed amount broke across lines in RTL. */}
        <span className="flex flex-wrap items-baseline justify-end gap-x-2 text-sm font-semibold text-gray-900">
          <bdi className="whitespace-nowrap">
            {egp === null ? '—' : formatMoney(egp)}
          </bdi>
          {currency !== 'EGP' && (
            <bdi className="whitespace-nowrap text-xs font-normal text-gray-500">
              ({formatNumber(native, { maximumFractionDigits: 2 })} {currency})
            </bdi>
          )}
        </span>
      </div>
    </div>
  );
}

/** Pull the cost fields out of a submitted form into an API payload. */
export function readShippingCostFields(fd: FormData, namePrefix = '') {
  const g = (k: string) => fd.get(`${namePrefix}${k}`);
  const basis = String(g('costBasis') || 'FLAT') as CostBasis;
  const opt = (k: string) => {
    const v = g(k);
    return v === null || v === '' ? undefined : Number(v);
  };
  return {
    costBasis: basis,
    ratePerUnit: opt('ratePerUnit'),
    chargeablePieces: opt('chargeablePieces'),
    chargeableWeightKg: opt('chargeableWeightKg'),
    amount: opt('amount'),
    currency: String(g('currency') || 'EGP'),
    fxRateToEgp: opt('fxRateToEgp') ?? 1,
  };
}
