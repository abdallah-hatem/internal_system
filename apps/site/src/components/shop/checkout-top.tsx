'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { WORDMARK } from '@/lib/drawn-words';
import { STEP_TITLE } from '@/lib/use-checkout-steps';

const STEPS = ['stepDelivery', 'stepMethod', 'stepReview'] as const;

/**
 * The phone's checkout has this one line in place of the shop's header and tabs (owner 2026-12-24). They are hidden by its
 * being on the page (mobile.css), so the page and its placeholder look the same from the first moment.
 */
export function CheckoutTop({ step, brand, busy, onBack }: { step: number; brand: string; busy: boolean; onBack: () => void }) {
  const t = useTranslations('checkout');
  const back = useTranslations('common')('back');
  return (
    <div className="checkout-top only-ph">
      <button type="button" className="step-back" aria-label={back} disabled={busy} onClick={onBack}><Icon name="caretLeft" weight="bold" className="flip" /></button>
      <div className="min-w-0">
        <h2 id={STEP_TITLE} tabIndex={-1} aria-live="polite">{t(STEPS[step]!)}</h2>
        <small>{t('stepOf', { n: step + 1 })}</small>
      </div>
      <Link href="/" className="brand" aria-label={brand}>
        <span className="brand-bars" aria-hidden="true" />
        <span className="brand-word" aria-hidden="true">{WORDMARK}</span>
      </Link>
      <div className="perf-progress" aria-hidden="true">{STEPS.map((s, i) => <i key={s} data-on={i <= step} />)}</div>
    </div>
  );
}
