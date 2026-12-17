'use client';

import { useLocale } from 'next-intl';
import { DEFAULT_CURRENCY, formatAmount, formatMoney } from '@/lib/numbers';

/**
 * Render a monetary amount so it stays readable in both writing directions.
 *
 * Arabic pages are RTL, and the bidi algorithm will push a leading minus sign
 * to the far side of the digits — "-2,395.69" displays as "2,395.69-", which
 * reads as a positive number at a glance. Money is always a left-to-right run,
 * so isolate it explicitly.
 *
 * Digits are Latin in both languages and the currency always follows the
 * number ("-529.23 EGP"); `formatMoney` in `lib/numbers.ts` owns both choices.
 *
 * `currencyClassName` sets the currency apart from the number (a stat card's
 * big figure with a small "EGP" beside it). The number is still
 * `formatAmount`'s and the two stay one LTR run reading "number currency", so
 * the text — and what a screen reader hears — is exactly `formatMoney`'s.
 */
export function Money({
  value,
  currency = DEFAULT_CURRENCY,
  className,
  currencyClassName,
}: {
  value: number | string | null | undefined;
  currency?: string;
  className?: string;
  currencyClassName?: string;
}) {
  const locale = useLocale();
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return <span className={className}>—</span>;

  return (
    <span className={className} dir="ltr" style={{ unicodeBidi: 'isolate' }} data-slot="money">
      {currencyClassName ? (
        <>
          {formatAmount(n, locale)} <span data-slot="money-currency" className={currencyClassName}>{currency}</span>
        </>
      ) : (
        formatMoney(n, { locale, currency })
      )}
    </span>
  );
}
