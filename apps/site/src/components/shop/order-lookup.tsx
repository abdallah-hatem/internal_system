'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { describedBy, Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icons';
import { isEgMobile, nextPhoneValue } from '@/lib/phone';
import { useEnglishDigits } from '@/lib/use-english-digits';
import { normaliseEgMobile, normaliseShopOrderNumber } from '@sf/shared';
import { OrderNo } from './order-no';

/** Number + phone. Opening an order needs both, so nobody reads someone else's address by guessing numbers. */
export function OrderLookup({
  number: fixedNumber,
  onSubmit,
  busy,
  error,
  submitLabel,
}: {
  number?: string;
  onSubmit: (number: string, phone: string) => void | Promise<void>;
  busy: boolean;
  error: string | null;
  submitLabel: string;
}) {
  const t = useTranslations();
  const [number, setNumber] = useState(fixedNumber ?? '');
  const [phone, setPhone] = useState('');
  const [errs, setErrs] = useState<{ number?: string; phone?: string }>({});
  const numberDigits = useEnglishDigits();
  const phoneDigits = useEnglishDigits();
  const numberError = numberDigits.asked ? t('field.englishDigits') : errs.number;
  const phoneError = phoneDigits.asked ? t('field.englishDigits') : errs.phone;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errs = {};
    const n = normaliseShopOrderNumber(number);
    if (!n) next.number = t('field.required');
    if (!isEgMobile(phone)) next.phone = phone ? t('field.phone') : t('field.required');
    setErrs(next);
    if (next.number || next.phone || busy) return;
    void onSubmit(n, normaliseEgMobile(phone));
  };

  return (
    <form className="card max-w-xl lookup-form" onSubmit={submit} noValidate>
      {fixedNumber && <div className="lookup-ref"><Icon name="receipt" />{t('order.number')} <OrderNo>{fixedNumber}</OrderNo></div>}
      {!fixedNumber && (
        <Field id="lk-number" label={t('order.number')} required error={numberError}>
          <div className={numberError ? 'in ltr bad' : 'in ltr'}>
            <input id="lk-number" dir="ltr" required autoCapitalize="characters" maxLength={40} placeholder={t('order.numberPlaceholder')} value={number} onChange={(e) => setNumber(numberDigits.take(number, e.target.value))} aria-invalid={!!numberError} aria-describedby={describedBy('lk-number', numberError)} />
          </div>
        </Field>
      )}
      <Field id="lk-phone" label={t('checkout.phone')} required error={phoneError}>
        <div className={phoneError ? 'in ltr bad' : 'in ltr'}>
          <span className="pre" aria-hidden="true">
            {'+20'}
          </span>
          <input id="lk-phone" dir="ltr" type="tel" inputMode="numeric" autoComplete="tel-national" required placeholder={t('checkout.phonePlaceholder')} value={phone} onChange={(e) => setPhone(phoneDigits.take(phone, e.target.value, nextPhoneValue))} aria-invalid={!!phoneError} aria-describedby={describedBy('lk-phone', phoneError)} />
        </div>
      </Field>
      {error && (
        <p className="notice bad" role="alert">
          <Icon name="warning" />
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-red place" data-stat="find_order" disabled={busy} aria-busy={busy}>
        {busy ? <span className="spin" aria-hidden="true" /> : <Icon name="search" weight="bold" />}
        {submitLabel}
      </button>
    </form>
  );
}
