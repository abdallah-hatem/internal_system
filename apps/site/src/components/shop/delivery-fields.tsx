'use client';

import type { ShopConfig } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { describedBy, Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import type { Locale } from '@/i18n/routing';
import type { CheckoutInput, PinChoice } from '@/lib/checkout';
import { pick } from '@/lib/localise';
import { DeliveryMap } from './delivery-map';

export type DeliveryField = 'name' | 'phone' | 'governorate' | 'city' | 'line' | 'notes';
interface Fields {
  /** In front of every id: the checkout's and the account's fields are never the same ones. */
  id: string;
  input: Pick<CheckoutInput, DeliveryField>;
  err: (field: DeliveryField) => string | undefined;
  onChange: (field: DeliveryField, value: string) => void;
}

/** Who gets the order and where. One form for the checkout and for the address kept in an account (owner 2026-12-31). */
export function DeliveryFields({ id, input, err, onChange, fees, arrives, pin, onPin, pinAsked }: Fields & {
  fees: ShopConfig['deliveryFees'];
  /** How long delivery takes to the governorate chosen, where that is said. */
  arrives?: string;
  pin: PinChoice | null;
  /** Must keep its identity between renders: the map is built again when it changes. */
  onPin: (next: PinChoice | null) => void;
  /** How often they went on with the pin not confirmed. */
  pinAsked?: number;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const box = (f: DeliveryField, ltr = '') => `in${ltr}${err(f) ? ' bad' : ''}`;
  const of = (f: DeliveryField, hint?: string) => ({
    id: `${id}-${f}`,
    name: f,
    required: true,
    value: input[f],
    onChange: (e: { target: { value: string } }) => onChange(f, e.target.value),
    'aria-invalid': !!err(f),
    'aria-describedby': describedBy(`${id}-${f}`, err(f), hint),
  });
  return (
    <>
      <Field id={`${id}-name`} label={t('checkout.name')} required error={err('name')} className="clear-both">
        <div className={box('name')}>
          <input {...of('name')} dir="auto" autoComplete="name" maxLength={80} placeholder={t('checkout.namePlaceholder')} />
        </div>
      </Field>
      <Field id={`${id}-phone`} label={t('checkout.phone')} required error={err('phone')} hint={t('checkout.phoneHint')}>
        <div className={box('phone', ' ltr')}>
          <span className="pre" aria-hidden="true">
            {'+20'}
          </span>
          <input {...of('phone', t('checkout.phoneHint'))} dir="ltr" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder={t('checkout.phonePlaceholder')} />
        </div>
      </Field>
      <div className="row2">
        <Field id={`${id}-governorate`} label={t('checkout.governorate')} required hint={arrives} error={err('governorate')}>
          <Select id={`${id}-governorate`} name="governorate" required value={input.governorate} onValueChange={(value) => onChange('governorate', value)} placeholder={<><span className="only-desk">{t('checkout.governoratePick')}</span><span className="only-ph">{t('checkout.governorateShort')}</span></>} options={fees.map((f) => ({ value: f.governorate, label: pick(locale, f.nameEn, f.nameAr) }))} invalid={!!err('governorate')} aria-describedby={describedBy(`${id}-governorate`, err('governorate'), arrives)} />
        </Field>
        <Field id={`${id}-city`} label={t('checkout.city')} required error={err('city')}>
          <div className={box('city')}>
            <input {...of('city')} dir="auto" autoComplete="address-level2" maxLength={80} placeholder={t('checkout.cityPlaceholder')} />
          </div>
        </Field>
      </div>
      <Field id={`${id}-line`} label={t('checkout.address')} required error={err('line')}>
        <div className={box('line')}>
          <textarea {...of('line')} dir="auto" rows={3} autoComplete="street-address" maxLength={240} placeholder={t('checkout.addressPlaceholder')} />
        </div>
      </Field>
      <DeliveryMap key={input.governorate} governorate={input.governorate} value={pin} onChange={onPin} asked={pinAsked} />
    </>
  );
}

/** The one field nobody has to fill in. At the checkout something may stand between it and the rest. */
export function NotesField({ id, input, err, onChange, className, onFocus }: Fields & { className?: string; onFocus?: () => void }): ReactNode {
  const t = useTranslations();
  return (
    <Field id={`${id}-notes`} label={t('checkout.notes')} optionalNote={t('common.optional')} error={err('notes')} className={className}>
      <div className="in">
        <textarea id={`${id}-notes`} dir="auto" name="notes" rows={3} maxLength={300} placeholder={t('checkout.notesPlaceholder')} value={input.notes} onChange={(e) => onChange('notes', e.target.value)} onFocus={onFocus} />
      </div>
    </Field>
  );
}

/** Said beside the button that will not go on. Give it a new key at each tap: a screen reader then says it again. */
export function PinAsked() {
  const t = useTranslations('deliveryMap');
  return <p className="notice warn" role="alert"><Icon name="warning" />{t('pending')}</p>;
}
