'use client';

import { shopDeliveryDays, SHOP_HOLD_MINUTES, type DeliveryPin, type ShopConfig } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { describedBy, Field } from '@/components/ui/field';
import { Forward, Icon } from '@/components/ui/icons';
import { RadioCard } from '@/components/ui/radio-card';
import { Select } from '@/components/ui/select';
import { Link, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, ApiError } from '@/lib/api';
import { cartCount, useCart } from '@/lib/cart';
import { buildOrder, deliveryDone, EMPTY_CHECKOUT, firstWrong, type CheckoutField, type CheckoutInput, type PinChoice } from '@/lib/checkout';
import { clearDraft, keepInDraft, readDraft } from '@/lib/checkout-draft';
import { changedFigures, deliveryFee, freeDeliveryGap, noOrders, paymentMethods, settleMethod, type Figures } from '@/lib/checkout-rules';
import { bring } from '@/lib/in-view';
import { currencyLabel, formatAmount, fromPiastres } from '@/lib/money';
import { nextPhoneValue } from '@/lib/phone';
import { keepOrderPhone, rememberOrder } from '@/lib/recent-orders';
import { forgetDetails, rememberDetails, savedDetails } from '@/lib/saved-details';
import { checkoutKey, clearCheckoutKey, rememberOrderPhone } from '@/lib/session';
import { useCartProducts } from '@/lib/use-cart-products';
import { useCheckoutSteps } from '@/lib/use-checkout-steps';
import { useEnglishDigits } from '@/lib/use-english-digits';
import { useErrorText } from '@/lib/use-error-text';
import { detailsFilled, leftWrong, orderPlaced, wasRefused } from '@/lib/visit-stats';
import { pick, productName, whatsappLink } from '@/lib/localise';
import { CartLines, EmptyCart, LinesSkeleton } from './cart-lines';
import { CheckoutTop } from './checkout-top';
import { DeliveryMap } from './delivery-map';
import { Money } from './money';
import { OrderSkeleton } from './shop-skeletons';

/** The API refused the total this basket was shown at. Its own figures stand until the basket or the governorate changes. */
interface PriceChange {
  basket: string;
  was: Figures;
  now: Figures;
  wasCod: boolean;
}

/** Refusals about the shop's own settings, which came with the page: it is out of date, so it is read again. */
const SETTINGS_CHANGED = new Set(['SHOP_CLOSED', 'COD_DISABLED', 'COD_LIMIT', 'INSTAPAY_UNAVAILABLE', 'GOVERNORATE_NOT_DELIVERED']);

/** Which address a pin was put over. */
const placeOf = (d?: Partial<CheckoutInput>) => [d?.governorate, d?.city, d?.line].join('\n');

type CheckoutConfig = Pick<ShopConfig, 'brandNameEn' | 'brandNameAr' | 'whatsappNumber' | 'ordersOpen' | 'opensAt' | 'instapay' | 'codEnabled' | 'codMaxTotalEgp' | 'freeDeliveryFromEgp' | 'deliveryFees' | 'holdMinutes'>;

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
  /** Why the order was refused. It stands until the buyer changes something: the basket, a field, how they pay. */
  const [refusal, setRefusal] = useState<{ basket: string; text: string; code: string | null } | null>(null);
  /** The order the API would not take cash for: this basket, from this phone. */
  const [noCash, setNoCash] = useState<string | null>(null);
  const [change, setChange] = useState<PriceChange | null>(null);
  const changeNotice = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pin, setPin] = useState<PinChoice | null>(() => (initialPin ? { point: initialPin, confirmed: false } : null));
  const who = sid ?? 'guest';
  const signedIn = Boolean(sid);
  const inFlight = useRef(false);
  const cur = currencyLabel(locale);

  // The API's figures over our own estimate: a product read a moment ago may still carry the old price.
  const basket = `${lines.map((l) => `${l.productId}:${l.qty}`).join('|')}@${input.governorate}`;
  const changed = change?.basket === basket ? change : null;
  const refused = refusal?.basket === basket ? refusal : null;
  const apiError = refused?.text ?? null;
  const thisOrder = `${basket} ${input.phone}`;
  const subtotal = changed ? changed.now.goods : estimate;
  const fee = changed ? { piastres: changed.now.delivery, free: changed.now.delivery === 0 && config.freeDeliveryFromEgp !== null } : deliveryFee(config, input.governorate || null, subtotal);
  const total = changed ? changed.now.total : subtotal + (fee?.piastres ?? 0);
  const methods = useMemo(() => paymentMethods(config, total, noCash === thisOrder), [config, total, noCash, thisOrder]);
  const method = settleMethod(methods, input.paymentMethod);
  const gap = freeDeliveryGap(config, subtotal);
  const govName = config.deliveryFees.find((f) => f.governorate === input.governorate);
  // The currency never drops to a line of its own.
  const inWords = (piastres: number) => `${formatAmount(fromPiastres(piastres))}\u00A0${cur}`;

  // On a phone the button is fixed over the page: bring what changed to where the buyer is looking.
  useEffect(() => {
    if (change) changeNotice.current?.scrollIntoView({ block: 'center' });
  }, [change]);

  /** A guest's details came from their last order on this device: said, with a way to take them off it. */
  const [fromDevice, setFromDevice] = useState(false);
  const [savedAt, setSavedAt] = useState(() => placeOf(initial));
  const choosePin = useCallback((next: PinChoice | null) => {
    setPin(next);
    keepInDraft(who, { pin: next, over: savedAt });
  }, [who, savedAt]);
  const update = (k: keyof CheckoutInput, value: string) => {
    if (k === 'governorate' && value !== input.governorate) choosePin(null);
    const taken = k === 'phone' ? phoneDigits.take(input.phone, value, nextPhoneValue) : value;
    setInput((s) => ({ ...s, [k]: taken }));
    if (k !== 'website') keepInDraft(who, { input: { [k]: taken } });
    setRefusal(null);
    if (errors[k as CheckoutField]) setErrors((er) => ({ ...er, [k]: undefined }));
  };

  const set = (k: keyof CheckoutInput) => (e: { target: { value: string } }) => update(k, e.target.value);

  const stopped = noOrders(config);
  const payable = methods.some((m) => m.available);
  const blocked = !!stopped || (!!input.governorate && !govName) || loading || failed || lines.length === 0 || soldOut.length > 0 || !payable;
  const whyNot = (reason: 'COD_LIMIT' | 'COD_NOT_FOR_THIS_ORDER' | undefined) =>
    reason === 'COD_NOT_FOR_THIS_ORDER' ? t('errors.COD_NOT_FOR_THIS_ORDER') : t('checkout.codOver', { max: `${formatAmount(config.codMaxTotalEgp ?? '0')} ${cur}` });

  /** The order as it stands, or what is wrong with it said beside its field, and where to look. */
  function check() {
    const built = buildOrder({ ...input, paymentMethod: method }, lines, checkoutKey(), locale, signedIn);
    if (!built.ok) {
      const shown: Partial<Record<CheckoutField, string>> = {};
      for (const [f, m] of Object.entries(built.errors)) shown[f as CheckoutField] = t(`field.${m}`);
      setErrors(shown);
      leftWrong(Object.keys(shown));
      return { order: null, wrong: `co-${firstWrong(built.errors)}` };
    }
    const last = !govName ? 'governorate' : pin && !pin.confirmed ? 'pin' : null;
    if (last) {
      leftWrong([last]);
      return { order: null, wrong: last === 'pin' ? 'confirm-pin' : 'co-governorate' };
    }
    if (pin) built.order.address.pin = pin.point;
    built.order.seenTotalEgp = fromPiastres(total);
    return { order: built.order, wrong: null };
  }

  /** The last step these details allow. A pin that is not confirmed yet goes no further than the payment, which asks about it too. */
  const furthest = (i: CheckoutInput, p: PinChoice | null) =>
    !deliveryDone(i, signedIn) || !config.deliveryFees.some((f) => f.governorate === i.governorate) ? 0 : p && !p.confirmed ? 1 : 2;
  /** A signed-in buyer whose saved details are complete starts at the payment (owner 2026-12-24). */
  const start = (i: CheckoutInput) => (signedIn && furthest(i, null) > 0 ? 1 : 0);
  const filled = furthest(input, null) > 0;
  useEffect(() => {
    if (filled) detailsFilled();
  }, [filled]);
  const [first] = useState(() => start(input));
  const steps = useCheckoutSteps(first, () => furthest(input, pin), () => check().wrong);
  const { step } = steps;

  // The server knows nothing of what was typed in this tab, so it comes back right after the first render.
  useLayoutEffect(() => {
    const draft = readDraft(who);
    // A signed-in shopper's details came with the page.
    const saved = signedIn ? null : savedDetails();
    const over = saved ? placeOf(saved.input) : savedAt;
    const back = { ...input, ...saved?.input, ...draft?.input };
    const before = saved?.pin ? { point: saved.pin, confirmed: false } : pin;
    const kept = draft?.pin === undefined ? before : draft.pin;
    const place = kept && draft?.pin && draft.over !== over ? { ...kept, confirmed: false } : kept;
    if (draft || saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's storage is the external system; it cannot be read while rendering
      setInput(back);
      setPin(place);
      setSavedAt(over);
      setFromDevice(!!saved);
    }
    steps.begin(start(back), furthest(back, place));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the form opens
  }, []);
  const away = (!!stopped || (!loading && lines.length === 0)) && !submitting;
  useEffect(() => {
    if (!away) return;
    // No steps here, so Back leaves at once; and this is said at the top of the page.
    steps.rewind();
    if (window.scrollY > 0) window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the form goes away, not at every render
  }, [away]);

  // Nothing they may pay with (the total went over the limit for cash): the step that says so also has the quantities.
  const stuck = step === 2 && !payable && !loading && !failed && !changed;
  useEffect(() => {
    if (stuck) steps.move(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when it becomes so, not at every render
  }, [stuck]);

  /** Not theirs, or not to be kept: the form is empty again, and so is the device. */
  function forget() {
    forgetDetails();
    clearDraft();
    setInput((s) => ({ ...EMPTY_CHECKOUT, paymentMethod: s.paymentMethod }));
    setPin(null);
    setErrors({});
    setRefusal(null);
    setSavedAt(placeOf());
    setFromDevice(false);
    steps.move(0, 'co-name');
  }

  /** The cart is usually the page before: go back to it, as the phone's Back does, rather than open it a second time. */
  function toCart() {
    const { navigation: trail } = window as { navigation?: { currentEntry: { index: number } | null; entries(): { url: string | null }[] } };
    const before = trail?.entries()[(trail.currentEntry?.index ?? 0) - 1]?.url;
    if (before && /\/cart$/.test(new URL(before).pathname)) window.history.back();
    else router.replace('/cart');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || blocked) return;
    setRefusal(null);
    const phone = window.matchMedia?.('(max-width: 899.98px)').matches;
    const { order: ready, wrong } = check();
    if (!ready) {
      if (phone && !(step === 1 && wrong === 'confirm-pin')) steps.move(0, wrong);
      else steps.look(wrong);
      return;
    }
    if (phone && step < 2) {
      steps.move(step + 1);
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      const order = await (sid ? api.placeOrder(ready, sid) : api.placeOrder(ready));
      rememberOrderPhone(order.number, ready.buyer.phone);
      rememberOrder(order.number);
      if (!sid) {
        rememberDetails(ready.buyer, ready.address);
        keepOrderPhone(order.number, ready.buyer.phone);
      }
      clearCheckoutKey();
      clearDraft();
      orderPlaced();
      clearCart();
      steps.rewind(() => router.push(`/order/${encodeURIComponent(order.number)}`));
    } catch (err) {
      wasRefused(err instanceof ApiError ? err.code : 'OTHER');
      // The key answered to another phone (a retry after the number was changed): the next tap starts afresh.
      if (err instanceof ApiError && err.code === 'IDEMPOTENCY_KEY_REUSED') clearCheckoutKey();
      const now = changedFigures(err);
      if (now) {
        setChange({ basket, was: { goods: subtotal, delivery: fee?.piastres ?? 0, total }, now, wasCod: method === 'COD' });
        // The fees and limits came with the page: read them again too.
        router.refresh();
      } else {
        const text = errorText(err, {
          productName: (raw) => {
            const hit = priced.find((p) => p.product.name === raw || p.product.id === raw);
            return hit ? productName(locale, hit.product) : null;
          },
        });
        const code = err instanceof ApiError ? err.code : null;
        setRefusal({ basket, text, code });
        if (code === 'COD_NOT_FOR_THIS_ORDER') {
          setNoCash(thisOrder);
          // On a phone the ways to pay are a step back: they choose again there, rather than find it chosen for them.
          if (phone) steps.move(1);
        }
        if (err instanceof ApiError && SETTINGS_CHANGED.has(err.code)) router.refresh();
      }
      refresh();
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  const err = (f: CheckoutField) => {
    if (f === 'phone' && phoneDigits.asked) return t('field.englishDigits');
    if (f === 'phone' && refused?.code === 'SHOP_TOO_MANY_WAITING') return t('field.tooManyWaiting');
    return f === 'governorate' && input.governorate && !govName ? t('field.governorate') : errors[f];
  };
  // The phone's one line for the cart. It opens by itself when something in it needs the buyer.
  const need = soldOut.length > 0 ? 'soldOut' : changed ? 'price' : null;
  const [cartOpen, setCartOpen] = useState(false);
  const [needSeen, setNeedSeen] = useState<typeof need>(null);
  if (need !== needSeen) {
    setNeedSeen(need);
    if (need) setCartOpen(true);
  }

  // On a phone the note and the e-mail are one line each until they are wanted. One that holds text or a mistake is open;
  // a signed-in shopper's e-mail is the other way round, needed but nearly always there already.
  const [opened, setOpened] = useState({ notes: false, email: false });
  const folded = (f: 'notes' | 'email') => !opened[f] && !err(f) && (f === 'email' && signedIn ? !!input.email : !input[f].trim());
  const keepOpen = (f: 'notes' | 'email') => () => setOpened((o) => (o[f] ? o : { ...o, [f]: true }));
  const more = (f: 'notes' | 'email', label: string) => folded(f) && (
    // In the same tick as the tap, or an iPhone does not open its keyboard.
    <button type="button" className="only-ph checkout-more" onClick={() => { flushSync(keepOpen(f)); bring(`co-${f}`); }}>
      <Icon name={input[f] ? 'mail' : 'plus'} />
      <span>{label} {input[f] ? <bdi dir="ltr">{input[f]}</bdi> : <em>{t('common.optional')}</em>}</span>
      {input[f] && <b>{t('performance.edit')}</b>}
    </button>
  );
  const arrives = govName && t('checkout.arrives', shopDeliveryDays(govName.governorate));
  const governorates = config.deliveryFees.map((f) => ({ value: f.governorate, label: pick(locale, f.nameEn, f.nameAr) }));

  // The order is placed and its page is on the way: the cart it emptied is not news.
  if (!loading && lines.length === 0) return submitting ? <OrderSkeleton /> : <EmptyCart />;

  const linesCard = (
    <>
      <div className="card-h">
        <Icon name="cart" />
        {t('cart.pieces', { count: cartCount(lines) })}
      </div>
      {loading ? <LinesSkeleton count={lines.length} /> : <CartLines items={priced} />}
    </>
  );

  if (stopped) {
    const wa = whatsappLink(config.whatsappNumber, '');
    return (
      <div className="mt-4 grid gap-3.5">
        <p className="notice warn" role="alert">
          <Icon name="warning" />
          {t(stopped === 'closed' ? (config.opensAt ? 'checkout.notOpenYet' : 'checkout.closed') : stopped === 'noMethods' ? 'checkout.noMethods' : 'performance.noFees')}
        </p>
        <div className="grid gap-2.5 sm:flex">
          <Link href="/products" className="btn btn-red">{t('cart.emptyCta')}</Link>
          {wa && (
            <a className="btn btn-wa" href={wa} target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" className="text-wa" />
              {t('footer.contact')}
            </a>
          )}
        </div>
        <div className="card">{linesCard}</div>
      </div>
    );
  }

  // Prices are not known yet, or could not be read: no amount rather than 0.00.
  const amount = (piastres: number) => (priced.length > 0 ? <Money amount={fromPiastres(piastres)} /> : <span className="shop-loading" aria-hidden="true"><span className="placeholder h-6 w-20" /></span>);
  const totals = (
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
        <span>{t(fee ? 'checkout.total' : 'performance.subtotal')}</span>
        <Money amount={fromPiastres(total)} />
      </div>
    </div>
  );
  const freeGap = gap !== null && !loading && <p className="hint">{t('cart.freeGap', { amount: `${formatAmount(fromPiastres(gap))} ${cur}` })}</p>;
  // The pin of their last order is asked about beside the payment too, where a signed-in buyer starts.
  const askPin = !!initialPin || (!!pin && !pin.confirmed);
  const comma = locale === 'ar' ? '، ' : ', ';
  // What stands in the way of the button, said right above it.
  const why = soldOut.length > 0 ? t('cart.outOfStockBlock') : null;
  const whyPhone = why || loading || failed ? null : input.governorate && !govName ? t('field.governorate') : payable ? null : whyNot(methods.find((m) => !m.available)?.reason);

  return (
    <form className="co performance-checkout" data-step={step} onSubmit={(e) => void submit(e)} noValidate aria-describedby={apiError ? 'co-api-error' : changed ? 'co-price-changed' : undefined}>
      <CheckoutTop step={step} brand={pick(locale, config.brandNameEn, config.brandNameAr)} busy={submitting} onBack={() => { if (!steps.back()) toCart(); }} />
      {step < 2 && (
        <div className="card only-ph checkout-cart">
          <button type="button" aria-expanded={cartOpen} aria-controls={cartOpen ? 'co-cart' : undefined} onClick={() => setCartOpen(!cartOpen)}>
            <Icon name="cart" />
            {lines.length > 0 && <span>{t('performance.productCount', { count: lines.length })}</span>}
            {amount(subtotal)}
            <Icon name="caretDown" weight="bold" />
          </button>
          {cartOpen && (
            <div id="co-cart">
              {loading ? <LinesSkeleton count={lines.length} /> : <CartLines items={priced} />}
              {priced.length > 0 && totals}
              {freeGap}
            </div>
          )}
        </div>
      )}
      <div className="co-main grid gap-3.5">
        {step > 0 && (
          <section className="card only-ph review-details">
            <div><Icon name="pin" /><h3><bdi>{input.name}</bdi></h3><button type="button" disabled={submitting} aria-label={`${t('performance.edit')}: ${t('checkout.stepDelivery')}`} onClick={() => steps.move(0)}>{t('performance.edit')}</button></div>
            <p><bdi dir="ltr">{input.phone}</bdi></p>
            <p><bdi>{input.line}</bdi>{comma}<bdi>{input.city}</bdi>{govName && comma + pick(locale, govName.nameEn, govName.nameAr)}</p>
            {pin?.confirmed && (step === 2 || !askPin) && <p>{t('deliveryMap.confirmed')}</p>}
            {step === 2 && (
              <>
                {input.email && <p><bdi dir="ltr">{input.email}</bdi></p>}
                {input.notes && <p dir="auto">{input.notes}</p>}
                <div><Icon name="money" /><h3>{method && t(`checkout.${method}`)}</h3><button type="button" disabled={submitting} aria-label={`${t('performance.edit')}: ${t('checkout.stepMethod')}`} onClick={() => steps.move(1)}>{t('performance.edit')}</button></div>
              </>
            )}
          </section>
        )}
        {step === 2 && (
          <div className="card only-ph checkout-items">{need ? linesCard : <>
            <h3>{t('performance.summary')}</h3>
            {priced.map(({ product, line, lineTotal }) => (
              <div key={product.id} className="fee-row"><span>{productName(locale, product)} × {line.qty}</span><Money amount={fromPiastres(lineTotal)} /></div>
            ))}
          </>}</div>
        )}
        <fieldset className="delivery-fields card m-0 min-w-0" data-ask-pin={askPin}>
          <legend className="card-h float-start w-full max-[899.98px]:sr-only">
            <Icon name="pin" />
            {t('checkout.deliverTo')}
          </legend>
          {fromDevice && (
            <div className="hint clear-both mb-3 flex flex-wrap items-center gap-x-3" data-testid="saved-details">
              <span>{t('checkout.savedHere')}</span>
              <button type="button" className="min-h-11 font-bold text-red-tx underline underline-offset-4" onClick={forget}>{t('checkout.forgetSaved')}</button>
            </div>
          )}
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
              <Select id="co-governorate" name="governorate" required value={input.governorate} onValueChange={(value) => update('governorate', value)} placeholder={<><span className="only-desk">{t('checkout.governoratePick')}</span><span className="only-ph">{t('checkout.governorateShort')}</span></>} options={governorates} invalid={!!err('governorate')} aria-describedby={describedBy('co-governorate', err('governorate'), arrives)} />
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
          <DeliveryMap key={input.governorate} governorate={input.governorate} value={pin} onChange={choosePin} />
          {more('notes', t('checkout.noteAdd'))}
          <Field id="co-notes" label={t('checkout.notes')} optionalNote={t('common.optional')} error={err('notes')} className={folded('notes') ? 'only-desk' : undefined}>
            <div className="in">
              <textarea id="co-notes" dir="auto" name="notes" rows={3} maxLength={300} placeholder={t('checkout.notesPlaceholder')} value={input.notes} onChange={set('notes')} onFocus={keepOpen('notes')} />
            </div>
          </Field>
          {more('email', t('checkout.emailAdd'))}
          <Field id="co-email" label={t('checkout.email')} required={!!sid} optionalNote={sid ? undefined : t('common.optional')} hint={t('checkout.emailHint')} error={err('email')} className={folded('email') ? 'mb-0 only-desk' : 'mb-0'}>
            <div className={err('email') ? 'in ltr bad' : 'in ltr'}>
              <input id="co-email" dir="ltr" name="email" required={!!sid} type="email" inputMode="email" autoComplete="email" maxLength={120} placeholder={t('checkout.emailPlaceholder')} value={input.email} onChange={set('email')} onFocus={keepOpen('email')} aria-invalid={!!err('email')} aria-describedby={describedBy('co-email', err('email'), t('checkout.emailHint'))} />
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
          <div className="pays clear-both" role="radiogroup" aria-label={t('checkout.howPay')}>
            {methods.map((m) => (
              <RadioCard key={m.method} name="paymentMethod"
                value={m.method}
                checked={method === m.method}
                disabled={!m.available}
                onPick={() => update('paymentMethod', m.method)}
                icon={<Icon name={m.method === 'INSTAPAY' ? 'phone' : 'cash'} />}
                title={t(`checkout.${m.method}`)}
                body={t(`checkout.${m.method}Body`)}
                note={m.available ? null : whyNot(m.reason)}
              />
            ))}
          </div>
          {err('paymentMethod') && <p className="err mt-2">{err('paymentMethod')}</p>}
        </fieldset>
      </div>
      <aside className="co-side">
        <div className="card">
          <div className="only-desk">{linesCard}</div>
          {totals}
          {freeGap}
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
          <div className="checkout-action">
            {apiError ? (
              <div className="notice bad" id="co-api-error" role="alert">
                <Icon name="warning" />
                <div>
                  <p>{apiError}</p>
                  {refused?.code === 'SHOP_TOO_MANY_WAITING' && <WaitingWays whatsapp={config.whatsappNumber} />}
                </div>
              </div>
            ) : (why || whyPhone) && (
              <p className={why ? 'notice warn' : 'notice warn only-ph'} role="alert">
                <Icon name="warning" />
                {why || whyPhone}
              </p>
            )}
            {failed && (
              <div className="reload" role="alert">
                <button type="button" className="btn btn-ghost" onClick={refresh}>{t('cart.loadFailed')}<Icon name="refresh" /></button>
              </div>
            )}
            <div className="only-ph"><small>{t(fee ? 'performance.total' : 'performance.subtotal')}</small>{amount(total)}</div>
            {step < 2 && <button type="submit" className="btn btn-red only-ph advance" data-stat="continue" disabled={blocked || submitting}>
              {t('performance.next')}<Forward />
            </button>}
            <button type="submit" className={step === 2 ? 'btn btn-red place' : 'btn btn-red place only-desk'} data-stat="place_order" disabled={blocked || submitting} aria-busy={submitting}>
            {submitting ? <span className="spin" aria-hidden="true" /> : <Icon name="check" weight="bold" />}
            {submitting ? t('checkout.placing') : t(changed ? 'checkout.placeAgreed' : 'checkout.place')}
          </button>
          </div>
          <p className="hint">
            <Icon name="info" />
            {method === 'COD' ? t('checkout.holdHintCod') : t('checkout.holdHint', { minutes: config.holdMinutes || SHOP_HOLD_MINUTES })}
          </p>
          {method === 'COD' && !!fee?.piastres && <p className="hint mt-1">{t('checkout.refusedFee', { fee: inWords(fee.piastres) })}</p>}
          <p className="hint mt-1">{t('checkout.estimate')}</p>
        </div>
      </aside>
    </form>
  );
}

/** Too many of their orders wait: where to finish one, and who to ask when they are not theirs. */
function WaitingWays({ whatsapp }: { whatsapp: string }) {
  const t = useTranslations();
  const wa = whatsappLink(whatsapp, t('checkout.waitingHelp'));
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 font-bold">
      <Link href="/track" className="inline-flex min-h-11 items-center underline">{t('checkout.waitingSee')}</Link>
      {wa && <a className="inline-flex min-h-11 items-center underline" href={wa} target="_blank" rel="noopener noreferrer">{t('footer.contact')}</a>}
    </p>
  );
}
