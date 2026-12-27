'use client';

import { SHOP_CONFIRM_KEY_RE, type ShopConfirmAnswer, type ShopConfirmView } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { describedBy, Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, isNotFound } from '@/lib/api';
import { addressErrors, type AddressErrors } from '@/lib/checkout';
import { formatAmount } from '@/lib/money';
import { pick, productName, whatsappLink } from '@/lib/localise';
import { rememberOrder } from '@/lib/recent-orders';
import { confirmKey, rememberConfirmKey, rememberOrderPhone } from '@/lib/session';
import { useErrorText } from '@/lib/use-error-text';
import { useMounted } from '@/lib/use-mounted';
import { Money } from './money';
import { OrderNo } from './order-no';
import { Help, OrderSummary, type OrderConfig } from './order-view';
import { OrderSkeleton } from './shop-skeletons';

/** The link's key is after its "#", which never leaves the phone. Kept for the tab: changing the language drops it. */
function keyFor(number: string): string | null {
  const inLink = window.location.hash.slice(1);
  if (SHOP_CONFIRM_KEY_RE.test(inLink)) {
    rememberConfirmKey(number, inLink);
    return inLink;
  }
  return confirmKey(number);
}

/**
 * A cash order's buyer, in the link we sent to their WhatsApp (§24, owner 2026-12-25): what they ordered, what they pay,
 * where it goes, and Confirm. Nothing happens by opening it. Once answered it only says how the order stands.
 */
export function ConfirmView({ number, config }: { number: string; config: OrderConfig }) {
  const t = useTranslations('confirm');
  const mounted = useMounted();
  const errorText = useErrorText();
  const locale = useLocale() as Locale;
  const [view, setView] = useState<ShopConfirmView | null>(null);
  const [busy, setBusy] = useState<'open' | ShopConfirmAnswer['answer'] | null>('open');
  /** This address opens nothing, so trying again is no help. */
  const [badLink, setBadLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The address last sent, for the message to us when it came too late to be saved. */
  const [sent, setSent] = useState<ShopConfirmAnswer['address']>();
  const top = useRef<HTMLHeadingElement>(null);

  const open = useCallback(async () => {
    const key = keyFor(number);
    if (!key) {
      setBusy(null);
      setBadLink(true);
      return;
    }
    setBusy('open');
    setError(null);
    try {
      const v = await api.openConfirmation(number, key);
      // They came by their own WhatsApp: the order's page need not ask for the phone again.
      if (v.delivery) rememberOrderPhone(v.order.number, v.delivery.phone);
      rememberOrder(v.order.number, Date.parse(v.order.createdAt), Date.now());
      setView(v);
    } catch (err) {
      if (isNotFound(err)) setBadLink(true);
      else setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }, [number, errorText]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the order once, when the page opens
    if (mounted) void open();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, [mounted, number]);

  async function answer(a: ShopConfirmAnswer['answer'], address?: ShopConfirmAnswer['address']) {
    const key = keyFor(number);
    if (busy || !key) return;
    setBusy(a);
    setError(null);
    setSent(address);
    try {
      setView(await api.answerConfirmation(number, { key, answer: a, address }));
      // The page that follows is shorter, and its news is at the top.
      requestAnimationFrame(() => {
        window.scrollTo(0, 0);
        top.current?.focus({ preventScroll: true });
      });
    } catch (err) {
      const nameHere = (raw: string) => {
        const line = view?.order.lines.find((l) => l.name === raw);
        return line ? productName(locale, line) : null;
      };
      setError(errorText(err, { productName: nameHere }));
    } finally {
      setBusy(null);
    }
  }

  if (!mounted || (busy === 'open' && !view)) return <OrderSkeleton />;

  if (!view) {
    const wa = whatsappLink(config.whatsappNumber, t('helpLink', { number }));
    return (
      <div className="pb-16 lookup-page">
        <header className="perf-panel">
          <h1 className="disp page-h pt-4">{t('title')}</h1>
        </header>
        <div className="card grid max-w-xl gap-3">
          <p className="notice warn" role="alert">
            <Icon name="warning" />
            <span>{badLink ? t('badLink') : error}</span>
          </p>
          {!badLink && (
            <button type="button" className="btn btn-red" onClick={() => void open()} disabled={busy !== null} aria-busy={busy !== null}>
              <Icon name="refresh" />
              {t('tryAgain')}
            </button>
          )}
          {wa && (
            <a className="btn btn-ghost" href={wa} target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" />
              {t('writeToUs')}
            </a>
          )}
        </div>
      </div>
    );
  }

  const { order, delivery } = view;
  const waiting = order.status === 'AWAITING_CONFIRMATION' && delivery;
  return (
    <div className="pb-16 order-page confirm-page">
      <header className="tracking-banner perf-panel" data-ended={order.status === 'CANCELLED'} data-done={order.status === 'CONFIRMED'}>
        <span className="perf-label">
          <Icon name="receipt" />
          <OrderNo>{order.number}</OrderNo>
        </span>
        <h1 ref={top} tabIndex={-1} className="disp page-h confirm-title" data-testid="confirm-title">
          {waiting ? t('title') : <Answered status={order.status} />}
        </h1>
        {/* On a phone the bar under the thumb says it while there is something to press. */}
        <div className={waiting ? 'order-balance only-desk' : 'order-balance'}>
          <span>{t('cash')}</span>
          <Money amount={order.totalEgp} />
        </div>
      </header>
      {!waiting && <Done order={order} missed={view.missed} sent={sent} config={config} />}
      <OrderSummary order={order} config={config} />
      {waiting && (
        <Waiting key={order.number} view={view} waiting={waiting} config={config} busy={busy} error={error} onAnswer={(a, address) => void answer(a, address)} />
      )}
      <Help order={order} config={config} />
    </div>
  );
}

function Answered({ status }: { status: ShopConfirmView['order']['status'] }) {
  const t = useTranslations();
  if (status === 'CONFIRMED') return t('confirm.confirmed');
  if (status === 'CANCELLED') return t('confirm.cancelled');
  return t(`status.${status}`);
}

/** How it stands, and the way on. When we were quicker, what they asked for did not happen: that comes first. */
function Done({ order, missed, sent, config }: {
  order: ShopConfirmView['order'];
  missed: ShopConfirmView['missed'];
  sent: ShopConfirmAnswer['address'];
  config: OrderConfig;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const amount = `${formatAmount(order.totalEgp)} ${locale === 'ar' ? 'ج.م' : 'EGP'}`;
  const cancelled = order.status === 'CANCELLED';
  if (missed) {
    const say =
      missed === 'CANCEL'
        ? t('confirm.helpCancel', { number: order.number })
        : t('confirm.helpAddress', { number: order.number, address: [sent?.city, sent?.line, sent?.notes].filter(Boolean).join(locale === 'ar' ? '، ' : ', ') });
    const wa = whatsappLink(config.whatsappNumber, say);
    return (
      <div className="card grid gap-3" data-testid="confirm-missed">
        <p className="notice warn" role="alert">
          <Icon name="warning" />
          <span>{missed === 'CANCEL' ? t('confirm.missedCancel') : t('confirm.missedAddress')}</span>
        </p>
        {wa && (
          <a className="btn btn-red" href={wa} target="_blank" rel="noopener noreferrer">
            <Icon name="whatsapp" />
            {t('confirm.writeToUs')}
          </a>
        )}
        <Link href={`/order/${encodeURIComponent(order.number)}`} className="btn btn-ghost">
          <Icon name="receipt" />
          {t('confirm.seeOrder')}
        </Link>
      </div>
    );
  }
  return (
    <div className="card grid gap-3" data-testid="confirm-done">
      <p className={cancelled ? 'notice warn' : 'notice good'} role="status">
        <Icon name={cancelled ? 'warning' : 'checkCircle'} />
        <span>{order.status === 'CONFIRMED' ? t('confirm.confirmedBody', { amount }) : cancelled ? t('confirm.cancelledBody') : t('confirm.movedOn')}</span>
      </p>
      <Link href={cancelled ? '/products' : `/order/${encodeURIComponent(order.number)}`} className="btn btn-red">
        <Icon name={cancelled ? 'motorcycle' : 'receipt'} />
        {cancelled ? t('status.orderAgain') : t('confirm.seeOrder')}
      </Link>
    </div>
  );
}

function Waiting({ view, waiting, config, busy, error, onAnswer }: {
  view: ShopConfirmView;
  waiting: NonNullable<ShopConfirmView['delivery']>;
  config: OrderConfig;
  busy: string | null;
  error: string | null;
  onAnswer: (a: ShopConfirmAnswer['answer'], address?: ShopConfirmAnswer['address']) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const { order } = view;
  const gov = config.deliveryFees.find((f) => f.governorate === order.governorate);
  const govName = gov ? pick(locale, gov.nameEn, gov.nameAr) : null;
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [address, setAddress] = useState({ city: order.city, line: waiting.line, notes: waiting.notes ?? '' });
  const [wrong, setWrong] = useState<AddressErrors>({});
  const first = useRef<HTMLInputElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // Into what opened; and back to the button that opened it once it closes, or the keyboard is left nowhere.
  const was = useRef({ editing, cancelling });
  useEffect(() => {
    if (editing !== was.current.editing) (editing ? first : change).current?.focus();
    if (cancelling !== was.current.cancelling) (cancelling ? keep : cancel).current?.focus();
    was.current = { editing, cancelling };
  }, [editing, cancelling]);

  const set = (k: keyof typeof address) => (e: { target: { value: string } }) => {
    setAddress((a) => ({ ...a, [k]: e.target.value }));
    setWrong((w) => ({ ...w, [k]: undefined }));
  };
  const err = (k: keyof typeof address) => wrong[k] && t(`field.${wrong[k]}`);

  function confirm() {
    if (!editing) return onAnswer('CONFIRM');
    const found = addressErrors(address);
    setWrong(found);
    const bad = (['city', 'line', 'notes'] as const).find((k) => found[k]);
    if (bad) return document.getElementById(`cf-${bad}`)?.focus();
    onAnswer('CONFIRM', { city: address.city.trim(), line: address.line.trim(), notes: address.notes.trim() || undefined });
  }

  const elsewhere = whatsappLink(config.whatsappNumber, t('confirm.helpElsewhere', { number: order.number }));
  return (
    <>
      <div className="card" data-testid="confirm-address">
        <h2 className="card-h">
          <Icon name="pin" />
          {t('confirm.deliverTo')}
        </h2>
        {editing ? (
          // Enter in the city goes on to the street. It must not confirm: the address is half written, and there is no way back.
          <form noValidate onSubmit={(e) => { e.preventDefault(); document.getElementById('cf-line')?.focus(); }}>
            <p className="mb-2 flex flex-wrap items-center gap-x-2 text-sm text-fg-2">
              {govName && t('confirm.governorateStays', { place: govName })}
              {elsewhere && (
                <a className="inline-flex min-h-11 items-center font-bold underline underline-offset-4" href={elsewhere} target="_blank" rel="noopener noreferrer">
                  {t('confirm.otherGovernorate')}
                </a>
              )}
            </p>
            <Field id="cf-city" label={t('checkout.city')} required error={err('city')}>
              <div className={err('city') ? 'in bad' : 'in'}>
                <input ref={first} id="cf-city" dir="auto" autoComplete="address-level2" required maxLength={80} value={address.city} onChange={set('city')} aria-invalid={!!err('city')} aria-describedby={describedBy('cf-city', err('city'))} />
              </div>
            </Field>
            <Field id="cf-line" label={t('checkout.address')} required error={err('line')}>
              <div className={err('line') ? 'in bad' : 'in'}>
                <textarea id="cf-line" dir="auto" rows={3} autoComplete="street-address" required maxLength={240} placeholder={t('checkout.addressPlaceholder')} value={address.line} onChange={set('line')} aria-invalid={!!err('line')} aria-describedby={describedBy('cf-line', err('line'))} />
              </div>
            </Field>
            <Field id="cf-notes" label={t('checkout.notes')} optionalNote={t('common.optional')} error={err('notes')} className="mb-0">
              <div className="in">
                <textarea id="cf-notes" dir="auto" rows={2} maxLength={300} placeholder={t('checkout.notesPlaceholder')} value={address.notes} onChange={set('notes')} />
              </div>
            </Field>
            <button type="button" className="confirm-quiet" onClick={() => { setEditing(false); setWrong({}); setAddress({ city: order.city, line: waiting.line, notes: waiting.notes ?? '' }); }}>
              {t('confirm.keepAddress')}
            </button>
          </form>
        ) : (
          <>
            <p className="confirm-place">
              <b>{[govName, order.city].filter(Boolean).map((part, i) => <bdi key={i}>{part}</bdi>)}</b>
              <bdi>{waiting.line}</bdi>
              {waiting.notes && <bdi className="text-fg-2">{waiting.notes}</bdi>}
              <span className="num text-fg-2" dir="ltr">{waiting.phone}</span>
            </p>
            <button ref={change} type="button" className="btn btn-ghost mt-3" onClick={() => setEditing(true)} disabled={busy !== null}>
              <Icon name="pin" />
              {t('confirm.changeAddress')}
            </button>
          </>
        )}
      </div>
      <div className="confirm-act checkout-action">
        {error && (
          <p className="notice bad" role="alert">
            <Icon name="warning" />
            <span>{error}</span>
          </p>
        )}
        <div className="only-ph">
          <span className="block text-xs text-fg-2">{t('confirm.cash')}</span>
          <Money amount={order.totalEgp} />
        </div>
        <button type="button" className="btn btn-red place" data-stat="confirm_order" onClick={confirm} disabled={busy !== null} aria-busy={busy === 'CONFIRM'} data-testid="confirm-order">
          <Icon name="checkCircle" />
          {t('confirm.confirm')}
        </button>
      </div>
      {cancelling ? (
        <div className="card grid gap-3" role="group" aria-labelledby="cf-cancel">
          <p id="cf-cancel" className="font-bold">{t('confirm.cancelSure')}</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button ref={keep} type="button" className="btn btn-ghost" onClick={() => setCancelling(false)} disabled={busy !== null}>{t('confirm.cancelNo')}</button>
            <button type="button" className="btn btn-ghost confirm-end" data-stat="cancel_order" onClick={() => onAnswer('CANCEL')} disabled={busy !== null} aria-busy={busy === 'CANCEL'}>{t('confirm.cancelYes')}</button>
          </div>
        </div>
      ) : (
        <button ref={cancel} type="button" className="confirm-quiet" onClick={() => setCancelling(true)} disabled={busy !== null}>{t('confirm.cancel')}</button>
      )}
    </>
  );
}
