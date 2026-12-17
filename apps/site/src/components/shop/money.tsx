import { useLocale } from 'next-intl';
import type { Locale } from '@/i18n/routing';
import { currencyLabel, formatAmount } from '@/lib/money';

/** A price on one line: Latin digits, grouped, two decimals, then ج.م / EGP. Never wraps, never clipped. */
export function Money({ amount, className }: { amount: string | number; className?: string }) {
  const locale = useLocale() as Locale;
  return (
    <span className={className ? `money ${className}` : 'money'}>
      <bdi dir="ltr" className="num">
        {formatAmount(amount)}
      </bdi>
      <span className="cur">{currencyLabel(locale)}</span>
    </span>
  );
}
