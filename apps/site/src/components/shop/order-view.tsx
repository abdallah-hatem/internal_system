'use client';

import { SHOP_HOLD_MINUTES, type PublicShopOrder, type ShopConfig, type ShopOrderStatus } from '@sf/shared';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, isNotFound } from '@/lib/api';
import { countdown, formatDateTime } from '@/lib/dates';
import { formatAmount } from '@/lib/money';
import { ContactLinks, type ContactDetails } from '@/components/layout/contact';
import { pick, productName, whatsappLink } from '@/lib/localise';
import { keepOrderPhone, rememberOrder } from '@/lib/recent-orders';
import { rememberOrderPhone, orderPhone } from '@/lib/session';
import { useErrorText } from '@/lib/use-error-text';
import { useMounted } from '@/lib/use-mounted';
import { CopyButton } from './copy-button';
import { Money } from './money';
import { OrderSkeleton } from './shop-skeletons';
import { OrderLookup } from './order-lookup';
import { OrderNo } from './order-no';
import { ProofUpload } from './proof-upload';
import { TripMeter } from './trip-meter';

export type OrderConfig = Pick<ShopConfig, 'instapay' | 'deliveryFees'> & Omit<ContactDetails, 'social'>;

const INSTAPAY_STEPS: ShopOrderStatus[] = ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAID', 'SHIPPED', 'DELIVERED'];
const COD_STEPS: ShopOrderStatus[] = ['AWAITING_CONFIRMATION', 'CONFIRMED', 'SHIPPED', 'DELIVERED'];
const ENDED: ShopOrderStatus[] = ['CANCELLED', 'EXPIRED', 'RETURNED'];
/** Nothing more will happen to these: no Refresh, no "what happens next". */
const FINAL: ShopOrderStatus[] = [...ENDED, 'DELIVERED'];

/**
 * Before the money is in our account, an InstaPay buyer is still dealing with a transfer; after it, nobody is. One whose
 * time ran out may have sent it (2026-12-24).
 */
function aboutTransfer(o: Pick<PublicShopOrder, 'status' | 'paymentMethod'>): boolean {
  return o.paymentMethod === 'INSTAPAY' && ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'EXPIRED'].includes(o.status);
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
  /** The shop's clock less this phone's: a phone an hour out must neither hide the InstaPay details nor give more time. */
  const [skew, setSkew] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (p: string) => {
      setBusy(true);
      setError(null);
      try {
        const o = await api.order(number, p);
        rememberOrderPhone(number, p);
        rememberOrder(o.number, Date.parse(o.createdAt), Date.now());
        keepOrderPhone(o.number, p, { known: true });
        setPhone(p);
        setOrder(o);
        setSkew(skewOf(o));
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
    setSkew(skewOf(o));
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
    return <PayView order={order} phone={phone} config={config} skew={skew} onChange={sent} />;
  }
  return <StatusView order={order} phone={phone} config={config} skew={skew} onSent={sent} onRefresh={() => void load(phone)} busy={busy} />;
}

function skewOf(o: PublicShopOrder): number {
  const skew = Date.parse(o.readAt) - Date.now();
  return Number.isFinite(skew) ? skew : 0;
}

function useNow(skew: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now + skew;
}

/** True from the moment the time to pay is over, while the page is open too. Read each second: a timeout sleeps with the phone. */
function useTimeOver(until: string | null, skew: number) {
  const over = () => until !== null && Date.now() + skew >= Date.parse(until);
  const [isOver, setIsOver] = useState(over);
  useEffect(() => {
    const id = setInterval(() => setIsOver(over()), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `over` is these two
  }, [until, skew]);
  return isOver;
}

/** The time left to pay (SHOP_HOLD_MINUTES from placing). Never says anything is held for the buyer (owner 2026-12-17). */
function HoldTimer({ until, skew }: { until: string; skew: number }) {
  const t = useTranslations('order');
  const locale = useLocale() as Locale;
  const now = useNow(skew);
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
        <span>
          {left > 0 ? t('payBy', { time: formatDateTime(until, locale) }) : t('expiredHold')}
          {left > 0 && <i className="only-desk not-italic">{` ${t('payAfter')}`}</i>}
        </span>
      </div>
    </div>
  );
}

export function OrderSummary({ order, config }: { order: PublicShopOrder; config: OrderConfig }) {
  const t = useTranslations('order');
  const tc = useTranslations('checkout');
  const locale = useLocale() as Locale;
  const gov = config.deliveryFees.find((f) => f.governorate === order.governorate);
  return (
    <div className="card">
      <h2 className="card-h">
        <Icon name="receipt" />
        <span>{t.rich('summary', { number: order.number, n: (c) => <OrderNo>{c}</OrderNo> })}</span>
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
          <span>{t.rich('delivery', { place: gov ? pick(locale, gov.nameEn, gov.nameAr) : order.city, b: (c) => <bdi>{c}</bdi> })}</span>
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

/** WhatsApp with the order's number already written; the phone and the email under it. */
export function Help({ order, config }: { order: PublicShopOrder; config: OrderConfig }) {
  const t = useTranslations('order');
  const number = order.number;
  const wa = whatsappLink(config.whatsappNumber, t('helpMessage', { number }));
  const others = !!(config.phoneNumber.trim() || config.contactEmail);
  if (!wa && !others) return null;
  return (
    <div>
      {wa && (
        <a className="wa-q m-0" href={wa} target="_blank" rel="noopener noreferrer">
          <Icon name="whatsapp" />
          <div>
            <b>{aboutTransfer(order) ? t('helpTitle') : t('helpTitleOrder')}</b>
            <span>{t.rich('helpBody', { number, n: (c) => <OrderNo className="latin">{c}</OrderNo> })}</span>
          </div>
          <span className="go">
            <Forward />
          </span>
        </a>
      )}
      {others && (
        <div className="page-contact mt-2" data-testid="order-contact">
          <div>
            <ContactLinks config={{ ...config, whatsappNumber: '' }} />
          </div>
        </div>
      )}
    </div>
  );
}

/** After the picture's form, and quieter than it: whoever has paid must not take it for the next step (2026-12-24). */
function NotPaid() {
  const t = useTranslations();
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-fg-2">
      {t('order.notPaid')}
      <Link href="/products" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">
        {t('status.orderAgain')}
      </Link>
    </p>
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

/** The address may part before its "@" when it cannot fit a line, and only then inside a word. */
function addressParts(address: string) {
  const [name, ...bank] = address.split(/(?=@)/);
  return <>{name}{bank.map((part, i) => <Fragment key={i}><wbr />{part}</Fragment>)}</>;
}

/**
 * Where to transfer, how much, and by when. The moment the time is over the address, the amount and the QR code go: money
 * sent then would arrive for an order that has ended. The picture can still be sent (2026-12-24), so the form stays, with
 * whatever was already chosen in it.
 */
function PayView({ order, phone, config, skew, onChange }: { order: PublicShopOrder; phone: string; config: OrderConfig; skew: number; onChange: (o: PublicShopOrder) => void }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const ip = config.instapay!;
  const over = useTimeOver(order.holdExpiresAt, skew);
  const timer = order.holdExpiresAt ? <HoldTimer until={order.holdExpiresAt} skew={skew} /> : null;
  return (
    <div className="pb-4 order-page">
      <header className="tracking-banner perf-panel">
        <Trip order={order} />
        <span className="only-ph perf-label"><Icon name="receipt" /><OrderNo>{order.number}</OrderNo></span>
        <h1 className="disp page-h">{t(over ? 'order.timeOverTitle' : 'order.placedTitle')}</h1>
      </header>
      {over ? (
        <p className="notice warn mt-3" role="status" data-testid="time-over">
          <Icon name="warning" />
          <span>{t('order.timeOverBody')}</span>
        </p>
      ) : (
        <p className="lead">{t.rich('order.placedIntro', { number: order.number, b: (c) => <OrderNo className="latin font-bold text-fg">{c}</OrderNo> })}</p>
      )}
      {order.reason && order.proofsSent > 0 && (
        <p className="notice warn mt-3" role="status">
          <Icon name="warning" />
          <span>
            <b className="block">
              {over || !order.holdExpiresAt ? t('order.notFoundLate') : t('order.notFoundPayment', { time: formatDateTime(order.holdExpiresAt, locale) })}
            </b>
            {t('order.reasonLabel')}
            {': '}
            <bdi>{order.reason}</bdi>
          </span>
        </p>
      )}
      <div className="pay">
        <div className="pay-main">
          {timer && !over && <div className="only-ph">{timer}</div>}
          {!over && <div className="card pay-slip" data-testid="instapay-details">
            <div className="amt">
              <span>{t('order.amountLabel')}</span>
              <Money amount={order.totalEgp} />
              <span className="exact">{t('order.exact')}</span>
              <CopyButton value={order.totalEgp} name={t('order.copyAmount')} stat="copy_instapay" full />
            </div>
            <div className="kv">
              <div>
                <small>{t('order.address')}</small>
                <b>{addressParts(ip.address)}</b>
              </div>
              <CopyButton value={ip.address} name={t('order.copyAddress')} stat="copy_instapay" />
            </div>
            {/* dir="auto" isolates a Latin account name inside the Arabic sentence, so the two never reorder each other. */}
            <p className="kv-foot">{t.rich('order.accountName', { name: ip.accountName, b: (c) => <b dir="auto">{c}</b> })}</p>
            <div className="kv note">
              <div>
                <small>{t('order.noteLabel')}</small>
                <b><OrderNo>{order.number}</OrderNo></b>
              </div>
              <CopyButton value={order.number} name={t('order.copyNumber')} />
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
          </div>}
          <ProofUpload number={order.number} phone={phone} onSent={onChange} />
          {over && <NotPaid />}
        </div>
        <div className="pay-side">
          {timer && <div className="only-desk">{timer}</div>}
          <Steps order={order} />
          <Help order={order} config={config} />
          <OrderSummary order={order} config={config} />
        </div>
      </div>
    </div>
  );
}

/** What the status means for the buyer, in a sentence or two. */
function useStatusBody(order: PublicShopOrder): string {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const amount = `${formatAmount(order.totalEgp)} ${locale === 'ar' ? 'ج.م' : 'EGP'}`;
  switch (order.status) {
    case 'PAYMENT_SUBMITTED':
      return t(order.paidLate ? 'order.proofSentLate' : 'order.proofSent');
    case 'SHIPPED':
      return order.paymentMethod === 'COD'
        ? t('status.SHIPPEDBodyCod', { amount })
        : t('status.SHIPPEDBodyInstapay');
    case 'EXPIRED':
      // The money may have been sent all the same: where the picture goes, or, once it is not taken here, who to write to.
      if (order.paymentMethod === 'COD') return t('status.EXPIREDBody');
      if (!order.lateProofUntil) return t('status.EXPIREDBodyWrite');
      // A picture already looked at and not found: which to send now, not the same request again.
      return t(order.reason ? 'order.notFoundPayment' : 'status.EXPIREDBodySend', { time: formatDateTime(order.lateProofUntil, locale) });
    case 'CANCELLED':
      // Their money first: sent back, or how to have it sent back. A cash order had none to send.
      return order.cancelMoney ? t(`status.CANCELLEDBody${order.cancelMoney}`, { amount }) : t('status.CANCELLEDBody');
    case 'RETURNED':
      // Paid for, or handed over: "nothing was charged" is only true of a cash order refused at the door.
      if (order.returnedAs === 'LOST') return t(Number(order.cameBack?.sentBackEgp ?? 0) > 0 ? 'status.LOSTBodyPaid' : 'status.LOSTBody');
      if (order.returnedAs === 'RETURNED') return t('status.RETURNEDBodyAfter');
      return order.refusedFeePaid ? t('status.RETURNEDBodyFee', { fee: `${formatAmount(order.deliveryFeeEgp)} ${locale === 'ar' ? 'ج.م' : 'EGP'}` }) : t('status.RETURNEDBody');
    default:
      return t(`status.${order.status}Body`);
  }
}

/** The status in the buyer's words. A parcel the courier lost is not "returned" to anybody. */
function useStatusName(order: PublicShopOrder) {
  const t = useTranslations('status');
  return (status: ShopOrderStatus) => t(status === 'RETURNED' && order.returnedAs === 'LOST' ? 'LOST' : status);
}

/**
 * What came back of the order and what was sent back for it (2026-12-27), whether the shop pressed Return or recorded it
 * on the sale. Not the list of a parcel nobody received: that is the whole order, already said above it.
 */
function CameBack({ order }: { order: PublicShopOrder }) {
  const t = useTranslations('order');
  const locale = useLocale() as Locale;
  const back = order.cameBack;
  if (!back) return null;
  const never = order.returnedAs === 'REFUSED' || order.returnedAs === 'LOST';
  const paid = Number(back.sentBackEgp) > 0;
  if (never && !paid) return null;
  return (
    <div className="grid gap-2 text-sm" data-testid="came-back">
      {!never && back.lines.length > 0 && (
        <>
          <b>{t('cameBack')}</b>
          <ul className="grid gap-1">
            {back.lines.map((l, i) => (
              <li key={i}>
                {productName(locale, l)} <bdi className="qx">{`×${l.qty}`}</bdi>
              </li>
            ))}
          </ul>
        </>
      )}
      {paid && (
        <p>
          {t.rich(back.feeSentBack ? 'sentBackWithFee' : 'sentBack', { amount: () => <b><Money amount={back.sentBackEgp} /></b> })}
        </p>
      )}
    </div>
  );
}

function StatusView({ order: read, phone, config, skew, onSent, onRefresh, busy }: { order: PublicShopOrder; phone: string; config: OrderConfig; skew: number; onSent: (o: PublicShopOrder) => void; onRefresh: () => void; busy: boolean }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  // The days to send a late picture can end with the page open too: from then on nothing here asks for it.
  const tooLate = useTimeOver(read.lateProofUntil, skew);
  const order = tooLate ? { ...read, lateProofUntil: null } : read;
  const ended = ENDED.includes(order.status);
  const final = FINAL.includes(order.status);
  const body = useStatusBody(order);
  const statusName = useStatusName(order);
  const late = order.status === 'EXPIRED' && !!order.lateProofUntil;
  return (
    <div className="pb-4 order-page">
      <header className="tracking-banner perf-panel" data-ended={ended} data-done={order.status === 'DELIVERED'}>
        {!ended && <Trip order={order} />}
        <div className="order-reference">
          <h1 className="disp page-h pt-2">{t.rich('order.statusTitle', { number: order.number, n: (c) => <OrderNo>{c}</OrderNo> })}</h1>
          <div className="only-ph"><CopyButton value={order.number} name={t('order.copyNumber')} /></div>
        </div>
        <div className="only-ph tracking-title disp" aria-live="polite">
          {order.status === 'AWAITING_CONFIRMATION' ? t('performance.received') : statusName(order.status)}
          <Icon name={ended ? 'warning' : order.status === 'SHIPPED' ? 'truck' : order.status === 'DELIVERED' || order.status === 'AWAITING_CONFIRMATION' ? 'checkCircle' : 'box'} />
        </div>
        <div className="only-ph order-balance">
          <span>{t(`checkout.${order.paymentMethod}`)}</span>
          <Money amount={order.totalEgp} />
        </div>
      </header>
      <p className={late ? 'lead only-desk' : 'lead'}>
        {t('order.statusLead', { date: formatDateTime(order.createdAt, locale) })}{' '}
        <span className="only-desk">{t('order.paidWith', { method: t(`checkout.${order.paymentMethod}`) })}</span>
      </p>
      <div className="pay">
        <div className="pay-main">
          <div className="card grid gap-3 status-card" data-testid="order-status">
            <p className={`flex items-center gap-2 text-lg font-extrabold ${order.status === 'AWAITING_CONFIRMATION' ? 'status-heading' : 'only-desk'}`}>
              <Icon name={ended ? 'warning' : order.status === 'DELIVERED' ? 'checkCircle' : 'box'} className={ended ? 'text-amb' : 'text-ok'} />
              {statusName(order.status)}
            </p>
            <p className={ended ? 'notice warn' : 'notice good'}>{body}</p>
            <CameBack order={order} />
            {order.reason && (
              <p className="text-sm text-fg-2">
                <b>{t('order.reasonLabel')}</b>
                {': '}
                <bdi>{order.reason}</bdi>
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
            {ended && !late && (
              <div>
                <Link href="/products" className="btn btn-red">
                  {t('status.orderAgain')}
                </Link>
              </div>
            )}
          </div>
          {late && <ProofUpload number={order.number} phone={phone} onSent={onSent} />}
          {late && <NotPaid />}
          <div className="card history-card" data-done={order.status === 'DELIVERED'}>
            <h2 className="card-h">
              <Icon name="clock" />
              {t('order.timeline')}
            </h2>
            <ol className="hist">
              {[...order.timeline].reverse().map((e, i) => (
                <li key={`${e.status}-${e.at}-${i}`}>
                  <span>{statusName(e.status)}</span>
                  <time dateTime={e.at}>{formatDateTime(e.at, locale)}</time>
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="pay-side">
          {!final && <Steps order={order} />}
          <Help order={order} config={config} />
          <OrderSummary order={order} config={config} />
        </div>
      </div>
    </div>
  );
}
