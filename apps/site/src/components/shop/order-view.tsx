'use client';

import { SHOP_HOLD_MINUTES, type PublicShopOrder, type ShopConfig, type ShopOrderStatus } from '@sf/shared';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, isNotFound } from '@/lib/api';
import { countdown, formatDateTime } from '@/lib/dates';
import { formatAmount } from '@/lib/money';
import { pick, productName, whatsappLink } from '@/lib/localise';
import { rememberOrderPhone, orderPhone } from '@/lib/session';
import { useErrorText } from '@/lib/use-error-text';
import { useMounted } from '@/lib/use-mounted';
import { CopyButton } from './copy-button';
import { Money } from './money';
import { OrderSkeleton } from './shop-skeletons';
import { OrderLookup } from './order-lookup';
import { ProofUpload } from './proof-upload';
import { TripMeter } from './trip-meter';

type OrderConfig = Pick<ShopConfig, 'instapay' | 'whatsappNumber' | 'deliveryFees'>;

const INSTAPAY_STEPS: ShopOrderStatus[] = ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAID', 'SHIPPED', 'DELIVERED'];
const COD_STEPS: ShopOrderStatus[] = ['AWAITING_CONFIRMATION', 'CONFIRMED', 'SHIPPED', 'DELIVERED'];
const ENDED: ShopOrderStatus[] = ['CANCELLED', 'EXPIRED', 'RETURNED'];
/** Nothing more will happen to these: no Refresh, no "what happens next". */
const FINAL: ShopOrderStatus[] = [...ENDED, 'DELIVERED'];

/** Before the money is in our account, an InstaPay buyer is still dealing with a transfer; after it, nobody is. */
function aboutTransfer(o: Pick<PublicShopOrder, 'status' | 'paymentMethod'>): boolean {
  return o.paymentMethod === 'INSTAPAY' && (o.status === 'AWAITING_PAYMENT' || o.status === 'PAYMENT_SUBMITTED');
}

type StepKey = 'next1' | 'next2' | 'next3' | 'next4' | 'nextCod1' | 'nextCod2' | 'nextCod3';

/** What is still to come, from where the order is now. Empty when nothing is left to tell. */
export function stepsFrom(o: Pick<PublicShopOrder, 'status' | 'paymentMethod'>): StepKey[] {
  if (o.paymentMethod === 'COD') {
    return ({ AWAITING_CONFIRMATION: ['nextCod1', 'nextCod2', 'nextCod3'], CONFIRMED: ['nextCod2', 'nextCod3'], SHIPPED: ['nextCod3'] } as Partial<Record<ShopOrderStatus, StepKey[]>>)[o.status] ?? [];
  }
  return ({ AWAITING_PAYMENT: ['next1', 'next2', 'next3'], PAYMENT_SUBMITTED: ['next1', 'next2', 'next3'], PAID: ['next3', 'next4'], SHIPPED: ['next4'] } as Partial<Record<ShopOrderStatus, StepKey[]>>)[o.status] ?? [];
}

/** Index on the trip meter: "Placed" is step 0 and always done. */
export function tripIndex(o: Pick<PublicShopOrder, 'status' | 'paymentMethod'>): number {
  const steps = o.paymentMethod === 'INSTAPAY' ? INSTAPAY_STEPS : COD_STEPS;
  const i = steps.indexOf(o.status);
  if (o.status === 'DELIVERED') return steps.length + 1; // everything done
  return i < 0 ? 0 : i + 1;
}

export function OrderView({ number, config }: { number: string; config: OrderConfig }) {
  const t = useTranslations();
  const mounted = useMounted();
  const errorText = useErrorText();
  const [phone, setPhone] = useState<string | null>(null);
  const [order, setOrder] = useState<PublicShopOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (p: string) => {
      setBusy(true);
      setError(null);
      try {
        const o = await api.order(number, p);
        rememberOrderPhone(number, p);
        setPhone(p);
        setOrder(o);
      } catch (err) {
        setOrder(null);
        setPhone(null);
        setError(isNotFound(err) ? t('order.notFound') : errorText(err));
      } finally {
        setBusy(false);
      }
    },
    [number, t, errorText],
  );

  useEffect(() => {
    if (!mounted) return;
    const known = orderPhone(number);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching the order the session already knows the phone for, once, when the page opens
    if (known) void load(known);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, [mounted, number]);

  /** The page that follows is shorter: without this the buyer is left at its footer, below the news. */
  function sent(o: PublicShopOrder) {
    setOrder(o);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }

  // Don't flash the phone prompt while restoring an order from this tab.
  if (!mounted || (!order && (busy || (!error && orderPhone(number))))) return <OrderSkeleton />;

  if (!order || !phone) {
    return (
      <div className="pb-16 lookup-page">
        <header className="perf-panel">
          <span className="only-ph perf-label"><Icon name="shield" />{t('nav.orders')}</span>
          <h1 className="disp page-h pt-4">{t('order.lookupTitle')}</h1>
          <p className="lead mb-4">{t('order.lookupIntro')}</p>
        </header>
        <OrderLookup number={number} onSubmit={(_n, p) => void load(p)} busy={busy} error={error} submitLabel={t('order.lookupSubmit')} />
      </div>
    );
  }

  if (order.paymentMethod === 'INSTAPAY' && order.status === 'AWAITING_PAYMENT' && config.instapay) {
    return <PayView order={order} phone={phone} config={config} onChange={sent} />;
  }
  return <StatusView order={order} config={config} onRefresh={() => void load(phone)} busy={busy} />;
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** The time left to pay (SHOP_HOLD_MINUTES from placing). Never says anything is held for the buyer (owner 2026-12-17). */
function HoldTimer({ until }: { until: string }) {
  const t = useTranslations('order');
  const locale = useLocale() as Locale;
  const now = useNow(true);
  const total = SHOP_HOLD_MINUTES * 60e3;
  const left = Math.max(0, new Date(until).getTime() - now);
  const dash = Math.round((left / total) * 170);
  return (
    <div className="card timer">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="bg" cx="32" cy="32" r="27" fill="none" strokeWidth="6" />
        <circle className="fg" cx="32" cy="32" r="27" fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${dash} 170`} transform="rotate(-90 32 32)" />
        <path className="hand" d="M32 18v14l9 6" fill="none" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <div>
        <b className="t num" role="timer">
          {countdown(until, now)}
        </b>
        <span>{left > 0 ? t('payBy', { time: formatDateTime(until, locale) }) : t('expiredHold')}</span>
      </div>
    </div>
  );
}

function OrderSummary({ order, config }: { order: PublicShopOrder; config: OrderConfig }) {
  const t = useTranslations('order');
  const tc = useTranslations('checkout');
  const locale = useLocale() as Locale;
  const gov = config.deliveryFees.find((f) => f.governorate === order.governorate);
  return (
    <div className="card">
      <h2 className="card-h">
        <Icon name="receipt" />
        {t('summary', { number: order.number })}
      </h2>
      <div className="sum m-0">
        {order.lines.map((l) => (
          <div key={l.productId}>
            <span>
              {productName(locale, l)}
              <bdi className="qx">{`×${l.qty}`}</bdi>
            </span>
            <Money amount={l.lineTotalEgp} />
          </div>
        ))}
        <div>
          <span>{t('delivery', { place: gov ? pick(locale, gov.nameEn, gov.nameAr) : order.city })}</span>
          {Number(order.deliveryFeeEgp) === 0 ? <span className="free">{tc('free')}</span> : <Money amount={order.deliveryFeeEgp} />}
        </div>
        <div className="tot">
          <span>{t('total')}</span>
          <Money amount={order.totalEgp} />
        </div>
      </div>
    </div>
  );
}

function HelpLink({ order, config }: { order: PublicShopOrder; config: OrderConfig }) {
  const t = useTranslations('order');
  const number = order.number;
  const wa = whatsappLink(config.whatsappNumber, t('helpMessage', { number }));
  if (!wa) return null;
  return (
    <a className="wa-q m-0" href={wa} target="_blank" rel="noopener noreferrer">
      <Icon name="whatsapp" />
      <div>
        <b>{aboutTransfer(order) ? t('helpTitle') : t('helpTitleOrder')}</b>
        <span>{t.rich('helpBody', { number, n: (c) => <bdi className="latin whitespace-nowrap">{c}</bdi> })}</span>
      </div>
      <span className="go">
        <Forward />
      </span>
    </a>
  );
}

function SafeBox({ order }: { order: PublicShopOrder }) {
  const t = useTranslations('order');
  const body = order.paymentMethod === 'COD' ? t('safeBodyCod') : aboutTransfer(order) ? t('safeBody') : t('safeBodyPaid');
  return (
    <div className="safe">
      <Icon name="shield" />
      <div>
        <b>{t('safeTitle')}</b>
        <span>{body}</span>
      </div>
    </div>
  );
}

function Steps({ order }: { order: PublicShopOrder }) {
  const t = useTranslations('order');
  const keys = stepsFrom(order);
  if (keys.length === 0) return null;
  return (
    <div className="card">
      <h2 className="card-h">
        <Icon name="path" />
        {order.status === 'AWAITING_PAYMENT' ? t('nextTitle') : t('whatNextTitle')}
      </h2>
      <ol className="steps">
        {keys.map((k, i) => (
          <li key={k}>
            <i>{i + 1}</i>
            <div>
              <b>{t(`${k}Title`)}</b>
              <span>{t(`${k}Body`)}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Trip({ order }: { order: PublicShopOrder }) {
  const t = useTranslations();
  const steps = order.paymentMethod === 'INSTAPAY' ? INSTAPAY_STEPS : COD_STEPS;
  return <TripMeter label={t('order.trip')} steps={['PLACED', ...steps].map((s) => t(`trip.${s}`))} current={tripIndex(order)} />;
}

function PayView({ order, phone, config, onChange }: { order: PublicShopOrder; phone: string; config: OrderConfig; onChange: (o: PublicShopOrder) => void }) {
  const t = useTranslations();
  const ip = config.instapay!;
  const timer = order.holdExpiresAt ? <HoldTimer until={order.holdExpiresAt} /> : null;
  return (
    <div className="pb-4 order-page">
      <header className="tracking-banner perf-panel">
        <Trip order={order} />
        <span className="only-ph perf-label"><Icon name="receipt" /><bdi>{order.number}</bdi></span>
        <h1 className="disp page-h">{t('order.placedTitle')}</h1>
      </header>
      <p className="lead">{t.rich('order.placedIntro', { number: order.number, b: (c) => <b className="latin text-fg">{c}</b> })}</p>
      {order.reason && order.proofsSent > 0 && (
        <p className="notice warn mt-3" role="status">
          <Icon name="warning" />
          <span>
            <b className="block">{t('order.notFoundPayment')}</b>
            {t('order.reasonLabel')}
            {': '}
            {order.reason}
          </span>
        </p>
      )}
      <div className="pay">
        <div className="pay-main">
          {timer && <div className="only-ph">{timer}</div>}
          <div className="card grid gap-3">
            <div className="amt">
              <span>{t('order.amountLabel')}</span>
              <Money amount={order.totalEgp} />
              <span className="exact">{t('order.exact')}</span>
              <CopyButton value={order.totalEgp} label={t('order.copyAmount')} />
            </div>
            <div className="kv">
              <div>
                <small>{t('order.address')}</small>
                <b>{ip.address}</b>
              </div>
              <CopyButton value={ip.address} />
            </div>
            {/* dir="auto" isolates a Latin account name inside the Arabic sentence, so the two never reorder each other. */}
            <p className="kv-foot">{t.rich('order.accountName', { name: ip.accountName, b: (c) => <b dir="auto">{c}</b> })}</p>
            <div className="kv note">
              <div>
                <small>{t('order.noteLabel')}</small>
                <b>{order.number}</b>
              </div>
              <CopyButton value={order.number} />
            </div>
            {(ip.qrUrl || ip.link) && (
              <div className="app-row">
                {ip.qrUrl && (
                  <div className="qr only-desk">
                    <Image src={ip.qrUrl} alt={t('order.qrAlt')} fill sizes="112px" className="object-contain p-[7px]" />
                  </div>
                )}
                {ip.qrUrl && <p className="only-desk text-sm leading-relaxed text-fg-2">{t('order.qrHint')}</p>}
                {ip.link && (
                  <a href={ip.link} className="btn btn-ghost only-ph w-full" target="_blank" rel="noopener noreferrer">
                    <Icon name="phone" />
                    {t('order.openApp')}
                  </a>
                )}
              </div>
            )}
          </div>
          <ProofUpload number={order.number} phone={phone} onSent={onChange} />
        </div>
        <div className="pay-side">
          {timer && <div className="only-desk">{timer}</div>}
          <Steps order={order} />
          <SafeBox order={order} />
          <HelpLink order={order} config={config} />
          <OrderSummary order={order} config={config} />
        </div>
      </div>
    </div>
  );
}

function StatusView({ order, config, onRefresh, busy }: { order: PublicShopOrder; config: OrderConfig; onRefresh: () => void; busy: boolean }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const ended = ENDED.includes(order.status);
  const final = FINAL.includes(order.status);
  const cod = order.paymentMethod === 'COD';
  const cur = locale === 'ar' ? 'ج.م' : 'EGP';
  const body =
    order.status === 'PAYMENT_SUBMITTED'
      ? t('order.proofSent')
      : order.status === 'SHIPPED'
        ? cod
          ? t('status.SHIPPEDBodyCod', { amount: `${formatAmount(order.totalEgp)} ${cur}` })
          : t('status.SHIPPEDBodyInstapay')
        : t(`status.${order.status}Body`);
  return (
    <div className="pb-4 order-page">
      <header className="tracking-banner perf-panel" data-ended={ended}>
        {!ended && <Trip order={order} />}
        <div className="order-reference">
          <h1 className="disp page-h pt-2">{t('order.statusTitle', { number: order.number })}</h1>
          <div className="only-ph"><CopyButton value={order.number} /></div>
        </div>
        <div className="only-ph tracking-title disp" aria-live="polite">
          {order.status === 'AWAITING_CONFIRMATION' ? t('performance.received') : t(`status.${order.status}`)}
          <Icon name={ended ? 'warning' : order.status === 'SHIPPED' ? 'truck' : order.status === 'DELIVERED' || order.status === 'AWAITING_CONFIRMATION' ? 'checkCircle' : 'box'} />
        </div>
        <div className="only-ph order-balance">
          <span>{t(`checkout.${order.paymentMethod}`)}</span>
          <Money amount={order.totalEgp} />
        </div>
      </header>
      <p className="lead">
        {t('order.statusLead', { date: formatDateTime(order.createdAt, locale) })}{' '}
        <span className="only-desk">{t('order.paidWith', { method: t(`checkout.${order.paymentMethod}`) })}</span>
      </p>
      <div className="pay">
        <div className="pay-main">
          <div className="card grid gap-3 status-card" data-testid="order-status">
            <p className={`flex items-center gap-2 text-lg font-extrabold ${order.status === 'AWAITING_CONFIRMATION' ? 'status-heading' : 'only-desk'}`}>
              <Icon name={ended ? 'warning' : order.status === 'DELIVERED' ? 'checkCircle' : 'box'} className={ended ? 'text-amb' : 'text-ok'} />
              {t(`status.${order.status}`)}
            </p>
            <p className={ended ? 'notice warn' : 'notice good'}>{body}</p>
            {order.reason && (
              <p className="text-sm text-fg-2">
                <b>{t('order.reasonLabel')}</b>
                {': '}
                {order.reason}
              </p>
            )}
            {!final && (
              <div>
                <button type="button" className="btn btn-ghost" onClick={onRefresh} disabled={busy} aria-busy={busy}>
                  <Icon name="refresh" />
                  {t('order.refresh')}
                </button>
              </div>
            )}
            {ended && (
              <div>
                <Link href="/products" className="btn btn-red">
                  {t('status.orderAgain')}
                </Link>
              </div>
            )}
          </div>
          <div className="card history-card">
            <h2 className="card-h">
              <Icon name="clock" />
              {t('order.timeline')}
            </h2>
            <ol className="hist">
              {[...order.timeline].reverse().map((e, i) => (
                <li key={`${e.status}-${e.at}-${i}`}>
                  <span>{t(`status.${e.status}`)}</span>
                  <time dateTime={e.at}>{formatDateTime(e.at, locale)}</time>
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="pay-side">
          {!final && <Steps order={order} />}
          <SafeBox order={order} />
          <HelpLink order={order} config={config} />
          <OrderSummary order={order} config={config} />
        </div>
      </div>
    </div>
  );
}
