'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Select } from './select';
import { useCurrencyRates } from '../../lib/currency-rates';

/**
 * A currency picker and the rate that converts it to EGP, as one control.
 *
 * They were two independent fields, so the rate had to be looked up and typed
 * on every document — and a slip there is silent: it does not fail, it just
 * misstates a landed cost and every profit figure downstream of it.
 *
 * Picking a currency now fills in the current rate. It stays editable, because
 * the rate that matters is the one the deal was actually struck at, not
 * today's; the stored rate is a starting point, not a lock. EGP is fixed at 1
 * and the field steps aside, since converting EGP to EGP is not a question
 * anyone should be asked.
 */
export function CurrencyRateFields({
  currencyName = 'currency',
  rateName,
  currencies,
  defaultCurrency,
  defaultRate,
  currencyLabel,
  rateLabel,
  required,
  lead,
  leadHalf,
  trail,
  big,
  onCurrencyChange,
  onRateChange,
}: {
  currencyName?: string;
  rateName: string;
  currencies: string[];
  defaultCurrency: string;
  defaultRate?: string | number;
  currencyLabel: string;
  rateLabel: string;
  required?: boolean;
  /**
   * The amount's own field, when the currency belongs beside it: the two share
   * the first row and the rate gets its own, shown only when there is one.
   */
  lead?: ReactNode;
  /** `lead` is a field like any other (the day): each takes half, or the whole width on a phone. */
  leadHalf?: boolean;
  /**
   * A field that shares the currency's row, after it — the day, say — each
   * taking half. As with `lead`, the rate comes under them, only when there is one.
   */
  trail?: ReactNode;
  /** The picker as tall as a large amount beside it. */
  big?: boolean;
  onCurrencyChange?: (currency: string) => void;
  /**
   * The rate as it stands — filled in, typed, or '1' for pounds — for a form
   * that shows what the amount comes to. Pass a state setter: it is an effect's
   * dependency, so a new function on every render would run it every render.
   */
  onRateChange?: (rate: string) => void;
}) {
  const tw = useTranslations('wizard');
  const tph = useTranslations('placeholders');
  const rates = useCurrencyRates();
  const [currency, setCurrency] = useState(defaultCurrency);
  const [rate, setRate] = useState(defaultRate != null ? String(defaultRate) : '');

  const known = rates[currency];

  // Fill an empty rate for whatever currency is showing, including one that
  // arrived already selected — a form opened on AED should read 13.85 without
  // being made to re-pick the currency it is already set to. Rates arrive
  // asynchronously, so this cannot be done in useState.
  //
  // An existing value is never touched: a saved document keeps the rate it was
  // agreed at. Changing the currency replaces it (see onChange) because the
  // old rate belongs to the old currency.
  useEffect(() => {
    if (known == null) return;
    setRate((prev) => (prev ? prev : String(known)));
  }, [known]);

  const isBase = currency === 'EGP';
  const shared = !!lead || !!trail;

  useEffect(() => onRateChange?.(isBase ? '1' : rate), [onRateChange, isBase, rate]);

  return (
    <div
      className={
        trail
          ? 'field-row grid grid-cols-2 gap-3'
          : lead && !leadHalf
            ? 'field-row grid grid-cols-[minmax(0,1fr)_7rem] gap-3'
            : 'field-row grid grid-cols-1 gap-4 sm:grid-cols-2'
      }
    >
      {lead}
      <div>
        <label className="mb-1 block text-sm font-medium text-foreground">{currencyLabel}</label>
        <Select
          kind="currency"
          name={currencyName}
          className={big ? '[&_[role=combobox]]:h-14' : undefined}
          value={currency}
          placeholder={tph('chooseCurrency')}
          onChange={(v) => {
            setCurrency(v);
            onCurrencyChange?.(v);
            // A rate for the previous currency is meaningless under the new
            // one, so this replaces rather than fills.
            setRate(rates[v] != null ? String(rates[v]) : '');
          }}
          options={currencies.map((c) => ({
            value: c,
            label: c,
            hint: c === 'EGP' ? undefined : rates[c] != null ? `${rates[c]} EGP` : tw('noRateSet'),
          }))}
        />
      </div>

      {trail}

      {shared && isBase ? <input type="hidden" name={rateName} value="1" /> : (
      <div className={shared ? 'col-span-full' : undefined}>
        <label className="mb-1 block text-sm font-medium text-foreground">
          {rateLabel}
          {required && !isBase ? <span className="ms-1 text-destructive">*</span> : null}
        </label>
        {isBase ? (
          <>
            <input type="hidden" name={rateName} value="1" />
            <p className="px-3 py-2 text-sm text-muted-foreground">1.0000 — {tw('baseCurrency')}</p>
          </>
        ) : (
          <>
            <input
              type="number"
              step="0.0001"
              min="0"
              name={rateName}
              required={required}
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              placeholder={known != null ? String(known) : tph('fxRate')}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {known != null
                ? <CurrentRateHint currency={currency} rate={known} />
                : tw('noRateRecorded', { currency })}
            </p>
          </>
        )}
      </div>
      )}
    </div>
  );
}

/**
 * "Current rate: 1 CNY = 7.06 EGP" under a rate field.
 *
 * "1 CNY = 7.06" is one left-to-right run. Loose in the Arabic sentence the
 * bidi algorithm reordered it to "CNY = 7.06 1", which reads as a different
 * rate (UI audit 2026-11, M6) — so the message marks the run and it is drawn
 * isolated, left to right, in both languages.
 */
export function CurrentRateHint({ currency, rate }: { currency: string; rate: string | number }) {
  const tw = useTranslations('wizard');
  return tw.rich('currentRate', {
    currency,
    rate: String(rate),
    ltr: (run) => <bdi dir="ltr">{run}</bdi>,
  });
}
