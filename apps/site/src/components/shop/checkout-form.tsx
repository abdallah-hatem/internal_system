'use client';

import { shopDeliveryDays, SHOP_HOLD_MINUTES, type DeliveryPin, type ShopConfig } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { describedBy, Field } from '@/components/ui/field';
import { Forward, Icon } from '@/components/ui/icons';
import { RadioCard } from '@/components/ui/radio-card';
import { Select } from '@/components/ui/select';
import { useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, ApiError } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { buildOrder, EMPTY_CHECKOUT, type CheckoutField, type CheckoutInput } from '@/lib/checkout';
import { changedFigures, deliveryFee, freeDeliveryGap, paymentMethods, settleMethod, type Figures } from '@/lib/checkout-rules';
import { currencyLabel, formatAmount, fromPiastres } from '@/lib/money';
import { nextPhoneValue } from '@/lib/phone';
import { rememberOrder } from '@/lib/recent-orders';
import { checkoutKey, clearCheckoutKey, rememberOrderPhone } from '@/lib/session';
import { useCartProducts } from '@/lib/use-cart-products';
import { useEnglishDigits } from '@/lib/use-english-digits';
import { useErrorText } from '@/lib/use-error-text';
import { pick, productName } from '@/lib/localise';
import { CartLines, EmptyCart, LinesSkeleton } from './cart-lines';
import { DeliveryMap, type PinChoice } from './delivery-map';
import { Money } from './money';

/** The API refused the total this basket was shown at. Its own figures stand until the basket or the governorate changes. */
interface PriceChange {
  basket: string;
  was: Figures;
  now: Figures;
  wasCod: boolean;
}

type CheckoutConfig = Pick<ShopConfig, 'ordersOpen' | 'instapay' | 'codEnabled' | 'codMaxTotalEgp' | 'freeDeliveryFromEgp' | 'deliveryFees' | 'holdMinutes'>;

export function CheckoutForm({ config, initial, initialPin, sid }: {
  config: CheckoutConfig;
  initial?: Partial<CheckoutInput>;
  /** The last order's map pin: offered again, sent only once the buyer confirms it. */
  initialPin?: DeliveryPin | null;
  sid?: string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const errorText = useErrorText();
  const clearCart = useCart((s) => s.clear);
  const { lines, priced, subtotal: estimate, soldOut, loading, failed, refresh } = useCartProducts();
  const [input, setInput] = useState<CheckoutInput>(() => ({ ...EMPTY_CHECKOUT, ...initial }));
  const phoneDigits = useEnglishDigits();
  const [errors, setErrors] = useState<Partial<Record<CheckoutField, string>>>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [change, setChange] = useState<PriceChange | null>(null);
  const changeNotice = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pin, setPin] = useState<PinChoice | null>(() => (initialPin ? { point: initialPin, confirmed: false } : null));
  const [step, setStep] = useState(0);
  const stepTitle = useRef<HTMLHeadingElement>(null);
  const steps = ['delivery', 'payment', 'review'];
  function move(to: number) {
    setStep(to);
    requestAnimationFrame(() => {
      stepTitle.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }
  const inFlight = useRef(false);
  const cur = currencyLabel(locale);

  // The API's figures over our own estimate: a product read a moment ago may still carry the old price.
  const basket = `${lines.map((l) => `${l.productId}:${l.qty}`).join('|')}@${input.governorate}`;
  const changed = change?.basket === basket ? change : null;
  const subtotal = changed ? changed.now.goods : estimate;
  const fee = changed ? { piastres: changed.now.delivery, free: changed.now.delivery === 0 } : deliveryFee(config, input.governorate || null, subtotal);
  const total = changed ? changed.now.total : subtotal + (fee?.piastres ?? 0);
  const methods = useMemo(() => paymentMethods(config, total), [config, total]);
  const method = settleMethod(methods, input.paymentMethod);
  const gap = freeDeliveryGap(config, subtotal);
  const govName = config.deliveryFees.find((f) => f.governorate === input.governorate);
  // The currency never drops to a line of its own.
  const inWords = (piastres: number) => `${formatAmount(fromPiastres(piastres))}\u00A0${cur}`;

  // On a phone the button is fixed over the page: bring what changed to where the buyer is looking.
  useEffect(() => {
    if (change) changeNotice.current?.scrollIntoView({ block: 'center' });
  }, [change]);

  const update = (k: keyof CheckoutInput, value: string) => {
    if (k === 'governorate' && value !== input.governorate) setPin(null);
    const taken = k === 'phone' ? phoneDigits.take(input.phone, value, nextPhoneValue) : value;
    setInput((s) => ({ ...s, [k]: taken }));
    if (errors[k as CheckoutField]) setErrors((er) => ({ ...er, [k]: undefined }));
  };

  const set = (k: keyof CheckoutInput) => (e: { target: { value: string } }) => update(k, e.target.value);

  const governoratesAvailable = config.deliveryFees.length > 0;
  const blocked = !governoratesAvailable || (!!input.governorate && !govName) || !config.ordersOpen || loading || failed || lines.length === 0 || soldOut.length > 0 || methods.every((m) => !m.available);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || blocked) return;
    setApiError(null);
    const mobile = window.matchMedia?.('(max-width: 899.98px)').matches;
    const key = checkoutKey();
    const built = buildOrder({ ...input, paymentMethod: method }, lines, key, locale, Boolean(sid));
    if (!built.ok) {
      const shown: Partial<Record<CheckoutField, string>> = {};
      for (const [f, m] of Object.entries(built.errors)) shown[f as CheckoutField] = t(`field.${m}`);
      setErrors(shown);
      const first = Object.keys(built.errors)[0];
      if (mobile && step > 0 && first !== 'paymentMethod') move(0);
      const focus = () => document.getElementById(`co-${first}`)?.focus();
      if (mobile && step > 0) requestAnimationFrame(focus);
      else focus();
      return;
    }
    if (pin && !pin.confirmed) {
      document.getElementById('confirm-pin')?.focus();
      return;
    }
    if (pin) built.order.address.pin = pin.point;
    built.order.seenTotalEgp = fromPiastres(total);
    if (mobile && step < 2) {
      move(step + 1);
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      const order = await (sid ? api.placeOrder(built.order, sid) : api.placeOrder(built.order));
      rememberOrderPhone(order.number, built.order.buyer.phone);
      rememberOrder(order.number);
      clearCheckoutKey();
      clearCart();
      router.push(`/order/${encodeURIComponent(order.number)}`);
    } catch (err) {
      // The key answered to another phone (a retry after the number was changed): the next tap starts afresh.
      if (err instanceof ApiError && err.code === 'IDEMPOTENCY_KEY_REUSED') clearCheckoutKey();
      const now = changedFigures(err);
      if (now) {
        setChange({ basket, was: { goods: subtotal, delivery: fee?.piastres ?? 0, total }, now, wasCod: method === 'COD' });
        // The fees and limits came with the page: read them again too.
        router.refresh();
      } else {
        setApiError(
          errorText(err, {
            productName: (raw) => {
              const hit = priced.find((p) => p.product.name === raw || p.product.id === raw);
              return hit ? productName(locale, hit.product) : null;
            },
          }),
        );
      }
      refresh();
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  const err = (f: CheckoutField) => {
    if (f === 'phone' && phoneDigits.asked) return t('field.englishDigits');
    return f === 'governorate' && input.governorate && !govName ? t('field.governorate') : errors[f];
  };
  const arrives = govName && t('checkout.arrives', shopDeliveryDays(govName.governorate));
  const governorates = config.deliveryFees.map((f) => ({ value: f.governorate, label: pick(locale, f.nameEn, f.nameAr) }));

  if (!loading && lines.length === 0) return <EmptyCart />;


  const linesCard = (
    <>
      <div className="card-h">
        <Icon name="cart" />
        {t('cart.lines', { count: lines.length })}
      </div>
      {loading ? <LinesSkeleton count={lines.length} /> : <CartLines items={priced} />}
    </>
  );

  return (
    <form className="co performance-checkout" data-step={step} onSubmit={(e) => void submit(e)} noValidate aria-describedby={apiError ? 'co-api-error' : changed ? 'co-price-changed' : undefined}>
      <section className="only-ph perf-panel checkout-steps">
        <div className="perf-label"><bdi>{`0${step + 1} / 03`}</bdi></div>
        <h2 className="disp" tabIndex={-1} ref={stepTitle} aria-live="polite">{t('performance.' + steps[step])}</h2>
        <div className="perf-progress" aria-hidden="true">{steps.map((s, i) => <i key={s} data-on={i <= step} />)}</div>
        {step > 0 && <button type="button" className="step-back" disabled={submitting} onClick={() => move(step - 1)}><Icon name="caretLeft" className="flip" />{t('performance.back')}</button>}
      </section>
      <div className="co-main grid gap-3.5">
        {step === 2 && (
          <section className="card only-ph review-details">
            <div><Icon name="pin" /><h3>{t('performance.recipient')}</h3><button type="button" disabled={submitting} onClick={() => move(0)}>{t('performance.edit')}</button></div>
            <strong dir="auto">{input.name}</strong>
            <p><bdi>{input.phone}</bdi> {input.email && <bdi> · {input.email}</bdi>}</p>
            <p>{[input.line, input.city, govName && pick(locale, govName.nameEn, govName.nameAr)].filter(Boolean).join(locale === 'ar' ? '، ' : ', ')}</p>
            {pin?.confirmed && <p>{t('deliveryMap.confirmed')} · <bdi dir="ltr">{pin.point.lat}, {pin.point.lng}</bdi></p>}
            {input.notes && <p dir="auto">{input.notes}</p>}
            <div><Icon name="money" /><h3>{t('performance.method')}</h3><button type="button" disabled={submitting} onClick={() => move(1)}>{t('performance.edit')}</button></div>
            <strong>{method && t(`checkout.${method}`)}</strong>
          </section>
        )}
        <div className="card only-ph checkout-items">{step === 2 && !soldOut.length ? <>
          <h3>{t('performance.summary')}</h3>
          {priced.map(({ product, line, lineTotal }) => (
            <div key={product.id} className="fee-row"><span>{productName(locale, product)} × {line.qty}</span><Money amount={fromPiastres(lineTotal)} /></div>
          ))}
        </> : linesCard}</div>
        <fieldset className="delivery-fields card m-0 min-w-0">
          <legend className="card-h float-start w-full">
            <Icon name="pin" />
            {t('checkout.deliverTo')}
          </legend>
          <Field id="co-name" label={t('checkout.name')} required error={err('name')} className="clear-both">
            <div className={err('name') ? 'in bad' : 'in'}>
              <input id="co-name" dir="auto" name="name" autoComplete="name" required maxLength={80} placeholder={t('checkout.namePlaceholder')} value={input.name} onChange={set('name')} aria-invalid={!!err('name')} aria-describedby={describedBy('co-name', err('name'))} />
            </div>
          </Field>
          <Field id="co-phone" label={t('checkout.phone')} required error={err('phone')} hint={t('checkout.phoneHint')}>
            <div className={err('phone') ? 'in ltr bad' : 'in ltr'}>
              <span className="pre" aria-hidden="true">
                {'+20'}
              </span>
              <input id="co-phone" dir="ltr" name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" required placeholder={t('checkout.phonePlaceholder')} value={input.phone} onChange={set('phone')} aria-invalid={!!err('phone')} aria-describedby={describedBy('co-phone', err('phone'), t('checkout.phoneHint'))} />
            </div>
          </Field>
          <div className="row2">
            <Field id="co-governorate" label={t('checkout.governorate')} required hint={arrives} error={err('governorate')}>
              <Select id="co-governorate" name="governorate" required value={input.governorate} onValueChange={(value) => update('governorate', value)} placeholder={t('checkout.governoratePick')} options={governorates} invalid={!!err('governorate')} aria-describedby={describedBy('co-governorate', err('governorate'), arrives)} />
            </Field>
            <Field id="co-city" label={t('checkout.city')} required error={err('city')}>
              <div className={err('city') ? 'in bad' : 'in'}>
                <input id="co-city" dir="auto" name="city" autoComplete="address-level2" required maxLength={80} placeholder={t('checkout.cityPlaceholder')} value={input.city} onChange={set('city')} aria-invalid={!!err('city')} aria-describedby={describedBy('co-city', err('city'))} />
              </div>
            </Field>
          </div>
          <Field id="co-line" label={t('checkout.address')} required error={err('line')}>
            <div className={err('line') ? 'in bad' : 'in'}>
              <textarea id="co-line" dir="auto" name="line" rows={3} autoComplete="street-address" required maxLength={240} placeholder={t('checkout.addressPlaceholder')} value={input.line} onChange={set('line')} aria-invalid={!!err('line')} aria-describedby={describedBy('co-line', err('line'))} />
            </div>
          </Field>
          <DeliveryMap key={input.governorate} governorate={input.governorate} value={pin} onChange={setPin} />
          <Field id="co-notes" label={t('checkout.notes')} optionalNote={t('common.optional')} error={err('notes')}>
            <div className="in">
              <textarea id="co-notes" dir="auto" name="notes" rows={3} maxLength={300} placeholder={t('checkout.notesPlaceholder')} value={input.notes} onChange={set('notes')} />
            </div>
          </Field>
          <Field id="co-email" label={t('checkout.email')} required={!!sid} optionalNote={sid ? undefined : t('common.optional')} hint={t('checkout.emailHint')} error={err('email')} className="mb-0">
            <div className={err('email') ? 'in ltr bad' : 'in ltr'}>
              <input id="co-email" dir="ltr" name="email" required={!!sid} type="email" inputMode="email" autoComplete="email" maxLength={120} placeholder={t('checkout.emailPlaceholder')} value={input.email} onChange={set('email')} aria-invalid={!!err('email')} aria-describedby={describedBy('co-email', err('email'), t('checkout.emailHint'))} />
            </div>
          </Field>
          <div className="hp" aria-hidden="true">
            <label htmlFor="co-website">{t('checkout.website')}</label>
            <input id="co-website" name="website" tabIndex={-1} autoComplete="off" value={input.website} onChange={set('website')} />
          </div>
        </fieldset>
        <fieldset className="payment-fields card m-0 min-w-0" data-available={!!method}>
          <legend className="card-h float-start w-full">
            <Icon name="money" />
            {t('checkout.howPay')}
          </legend>
          {methods.length === 0 ? (
            <p className="notice warn clear-both">
              <Icon name="warning" />
              {t('checkout.noMethods')}
            </p>
          ) : (
            <div className="pays clear-both" role="radiogroup" aria-label={t('checkout.howPay')}>
              {methods.map((m) => (
                <RadioCard key={m.method} name="paymentMethod"
                  value={m.method}
                  checked={method === m.method}
                  disabled={!m.available}
                  onPick={() => setInput((s) => ({ ...s, paymentMethod: m.method }))}
                  icon={<Icon name={m.method === 'INSTAPAY' ? 'phone' : 'cash'} />}
                  title={t(`checkout.${m.method}`)}
                  body={t(`checkout.${m.method}Body`)}
                  note={m.available ? null : t('checkout.codOver', { max: `${formatAmount(config.codMaxTotalEgp ?? '0')} ${cur}` })}
                />
              ))}
            </div>
          )}
          {err('paymentMethod') && <p className="err mt-2">{err('paymentMethod')}</p>}
        </fieldset>
      </div>
      <aside className="co-side">
        <div className="card">
          <div className="only-desk">{linesCard}</div>
          <div className="sum">
            <div>
              <span>{t('checkout.subtotal')}</span>
              <Money amount={fromPiastres(subtotal)} />
            </div>
            <div>
              {fee && govName ? <span>{t('checkout.delivery', { place: pick(locale, govName.nameEn, govName.nameAr) })}</span> : <span>{t('checkout.deliveryPick')}</span>}
              {fee ? fee.free ? <span className="free">{t('checkout.free')}</span> : <Money amount={fromPiastres(fee.piastres)} /> : <span className="text-sm text-mut">{t('checkout.deliveryPickValue')}</span>}
            </div>
            <div className="tot">
              <span>{t('checkout.total')}</span>
              <Money amount={fromPiastres(total)} />
            </div>
          </div>
          {gap !== null && !loading && <p className="hint">{t('cart.freeGap', { amount: `${formatAmount(fromPiastres(gap))} ${cur}` })}</p>}
          {!config.ordersOpen && (
            <p className="notice warn mt-3">
              <Icon name="warning" />
              {t('checkout.closed')}
            </p>
          )}
          {soldOut.length > 0 && (
            <p className="notice warn mt-3">
              <Icon name="warning" />
              {t('cart.outOfStockBlock')}
            </p>
          )}
          {changed && !apiError && (
            <div className="notice warn mt-3" id="co-price-changed" role="alert" ref={changeNotice}>
              <Icon name="warning" />
              <div>
                <b className="block">{t('errors.PRICE_CHANGED')}</b>
                {changed.was.goods !== changed.now.goods && <p>{t('checkout.changedProducts', { was: inWords(changed.was.goods), now: inWords(changed.now.goods) })}</p>}
                {changed.was.delivery !== changed.now.delivery && <p>{t('checkout.changedDelivery', { was: inWords(changed.was.delivery), now: inWords(changed.now.delivery) })}</p>}
                <p>{t('checkout.changedTotal', { was: inWords(changed.was.total), now: inWords(changed.now.total) })}</p>
                {changed.wasCod && method !== 'COD' && <p>{t('errors.COD_LIMIT')}</p>}
              </div>
            </div>
          )}
          {apiError && (
            <p className="notice bad mt-3" id="co-api-error" role="alert">
              <Icon name="warning" />
              {apiError}
            </p>
          )}
          {!governoratesAvailable && <p className="notice warn">{t('performance.noFees')}</p>}
          {failed && <button type="button" className="btn btn-ghost" onClick={refresh}>{t('cart.loadFailed')}<Icon name="refresh" /></button>}
          <div className="checkout-action">
            <div className="only-ph"><small>{t(fee ? 'performance.total' : 'performance.subtotal')}</small><Money amount={fromPiastres(total)} /></div>
            {step < 2 && <button type="submit" className="btn btn-red only-ph advance" disabled={blocked || submitting}>
              {t('performance.next')}<Forward />
            </button>}
            <button type="submit" className={step === 2 ? 'btn btn-red place' : 'btn btn-red place only-desk'} disabled={blocked || submitting} aria-busy={submitting}>
            {submitting ? <span className="spin" aria-hidden="true" /> : <Icon name="check" weight="bold" />}
            {submitting ? t('checkout.placing') : t(changed ? 'checkout.placeAgreed' : 'checkout.place')}
          </button>
          </div>
          {config.ordersOpen && (
            <p className="hint">
              <Icon name="info" />
              {method === 'COD' ? t('checkout.holdHintCod') : t('checkout.holdHint', { minutes: config.holdMinutes || SHOP_HOLD_MINUTES })}
            </p>
          )}
          <p className="hint mt-1">{t('checkout.estimate')}</p>
        </div>
      </aside>
    </form>
  );
}
