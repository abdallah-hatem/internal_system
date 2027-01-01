'use client';

import type { ShopConfig, ShopSavedDetails } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/ui/icons';
import { useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { buildDetails, EMPTY_CHECKOUT, firstWrong, type CheckoutInput, type PinChoice } from '@/lib/checkout';
import { clearDraft } from '@/lib/checkout-draft';
import { bring } from '@/lib/in-view';
import { pick } from '@/lib/localise';
import { useNotice } from '@/lib/notice';
import { nextPhoneValue } from '@/lib/phone';
import type { SavedDelivery } from '@/lib/shop-auth';
import { useEnglishDigits } from '@/lib/use-english-digits';
import { useErrorText } from '@/lib/use-error-text';
import { DeliveryFields, NotesField, PinAsked, type DeliveryField } from './delivery-fields';
import './saved-address.css';

/**
 * Where a signed-in buyer's orders go, kept in their account so that no checkout is typed, not even the first (owner
 * 2026-12-31). What the last order said is shown until they save their own.
 */
export function SavedAddress({ saved, fees, sid, name, updates }: {
  saved: SavedDelivery;
  /** Where we deliver. Empty when it could not be read: the address is shown, and cannot be changed. */
  fees: ShopConfig['deliveryFees'];
  sid: string;
  /** What Google calls them, for the first time. */
  name: string;
  /** Where the updates of an order go. */
  updates: string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const errorText = useErrorText();
  const { show } = useNotice();
  const [{ delivery, kept }, setNow] = useState(saved);
  const [mode, setMode] = useState<'view' | 'edit' | 'remove'>('view');
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const inFlight = useRef(false);

  // The button that was pressed is gone: whoever uses a keyboard or a screen reader goes on from the card's own title.
  const title = useRef<HTMLHeadingElement>(null);
  const shown = useRef(mode);
  useEffect(() => {
    if (shown.current !== mode) title.current?.focus({ preventScroll: mode !== 'view' });
    shown.current = mode;
  }, [mode]);
  const go = (to: typeof mode) => {
    setRefusal(null);
    setMode(to);
  };

  async function send(action: () => Promise<SavedDelivery>, done: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      setNow(await action());
      // Words typed at the checkout before this would be mixed into the new address.
      clearDraft();
      setMode('view');
      show(done);
      // The pages of the shop kept from before still hold the old one.
      router.refresh();
    } catch (err) {
      setRefusal(errorText(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const area = fees.find((f) => f.governorate === delivery?.governorate);
  const change = fees.length > 0 && mode === 'view';
  return (
    <section className="card saved-address" aria-labelledby="saved-address">
      <div className="card-h">
        <Icon name="pin" />
        <h2 id="saved-address" ref={title} tabIndex={-1}>{t('account.address.title')}</h2>
        {delivery && change && <button type="button" onClick={() => go('edit')}>{t('performance.edit')}</button>}
      </div>
      {mode === 'edit' ? (
        <AddressForm
          initial={{ ...EMPTY_CHECKOUT, ...(delivery ?? { name }) }}
          // One they confirmed here stays so. One from an order is looked at before it is kept.
          pin={delivery?.pin ? { point: delivery.pin, confirmed: kept } : null}
          fees={fees}
          busy={busy}
          refusal={refusal}
          onSave={(details) => void send(() => api.saveDetails(details, sid), 'account.address.saved')}
          onCancel={() => go('view')}
        />
      ) : !delivery ? (
        <>
          <p className="lead">{t('account.address.lead')}</p>
          {change && <button type="button" className="btn btn-ghost mt-4" onClick={() => go('edit')}><Icon name="plus" />{t('account.address.add')}</button>}
        </>
      ) : (
        <>
          <p><strong><bdi>{delivery.name}</bdi></strong></p>
          <p><bdi dir="ltr">{delivery.phone}</bdi></p>
          <p><bdi>{[delivery.line, delivery.city, area && pick(locale, area.nameEn, area.nameAr)].filter(Boolean).join(locale === 'ar' ? '، ' : ', ')}</bdi></p>
          {delivery.notes && <p dir="auto">{delivery.notes}</p>}
          {delivery.pin && <p>{t('account.address.pin')}</p>}
          {updates && <p>{t('account.address.updates')} <bdi dir="ltr">{updates}</bdi></p>}
          {!kept ? <p className="hint mt-3">{t('account.address.lastOrder')}</p> : mode === 'remove' ? (
            <div className="saved-ask" role="group" aria-label={t('account.address.ask')}>
              <p>{t('account.address.ask')}</p>
              {refusal && <Refusal>{refusal}</Refusal>}
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => go('view')}>{t('account.address.keep')}</button>
              <button type="button" className="btn btn-red" disabled={busy} aria-busy={busy} onClick={() => void send(() => api.removeDetails(sid), 'account.address.removed')}>{t('account.address.yes')}</button>
            </div>
          ) : <button type="button" className="saved-remove" onClick={() => go('remove')}>{t('account.address.remove')}</button>}
        </>
      )}
    </section>
  );
}

const Refusal = ({ children }: { children: string }) => (
  <p className="notice bad" role="alert"><Icon name="warning" />{children}</p>
);

function AddressForm({ initial, pin: before, fees, busy, refusal, onSave, onCancel }: {
  initial: CheckoutInput;
  pin: PinChoice | null;
  fees: ShopConfig['deliveryFees'];
  busy: boolean;
  refusal: string | null;
  onSave: (details: ShopSavedDetails) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [input, setInput] = useState(initial);
  const [pin, setPin] = useState(before);
  /** The pin that came with the old address, not looked at since the address was changed. */
  const [untouched, setUntouched] = useState(!!before);
  const [errors, setErrors] = useState<Partial<Record<DeliveryField, string>>>({});
  const [pinAsked, setPinAsked] = useState(0);
  const digits = useEnglishDigits();
  const choosePin = useCallback((next: PinChoice | null) => {
    setUntouched(false);
    setPin(next);
    if (!next || next.confirmed) setPinAsked(0);
  }, []);
  const listed = fees.some((f) => f.governorate === input.governorate);

  function change(field: DeliveryField, value: string) {
    if (field === 'governorate' && value !== input.governorate) choosePin(null);
    // They may have moved: the old place is not kept with a new street unseen.
    if (untouched && pin && (field === 'city' || field === 'line')) choosePin({ ...pin, confirmed: false });
    const taken = field === 'phone' ? digits.take(input.phone, value, nextPhoneValue) : value;
    setInput((s) => ({ ...s, [field]: taken }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  }
  const err = (field: DeliveryField) => {
    if (field === 'phone' && digits.asked) return t('field.englishDigits');
    // One we delivered to when it was saved, and no longer do.
    return field === 'governorate' && input.governorate && !listed ? t('field.governorate') : errors[field];
  };

  function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const built = buildDetails(input);
    if (!built.ok) {
      setErrors(Object.fromEntries(Object.entries(built.errors).map(([f, m]) => [f, t(`field.${m}`)])));
      return bring(`my-${firstWrong(built.errors)}`);
    }
    if (!listed) return bring('my-governorate');
    if (pin && !pin.confirmed) {
      setPinAsked((n) => n + 1);
      return bring('confirm-pin');
    }
    onSave({ ...built.details, address: { ...built.details.address, ...(pin && { pin: pin.point }) } });
  }

  const fields = { id: 'my', input, err, onChange: change };
  return (
    <form onSubmit={save} noValidate>
      <DeliveryFields {...fields} fees={fees} pin={pin} onPin={choosePin} pinAsked={pinAsked} />
      <NotesField {...fields} />
      {refusal && <Refusal>{refusal}</Refusal>}
      {pinAsked > 0 && <PinAsked key={pinAsked} />}
      <div className="saved-actions">
        <button type="submit" className="btn btn-red" disabled={busy} aria-busy={busy}>{t(busy ? 'account.address.saving' : 'account.address.save')}</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>{t('account.address.cancel')}</button>
      </div>
    </form>
  );
}
