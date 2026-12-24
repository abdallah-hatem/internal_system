import { EGYPT_GOVERNORATES } from '@sf/shared';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Icon } from '@/components/ui/icons';
import { ActiveOrder, GuestLink, OrderList, SignOut } from '@/components/shop/account-actions';
import { SignIn } from '@/components/shop/sign-in';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { currentShopper, historyFor } from '@/lib/shop-auth';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<{ next?: string; error?: string }> };

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'account' });
  return { title: t('title'), robots: { index: false } };
}

export default async function Account({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('account');
  const perf = await getTranslations('performance');
  const query = await searchParams;
  const shopper = await currentShopper();
  const history = shopper && await historyFor(shopper);

  const delivery = history?.delivery;
  const area = EGYPT_GOVERNORATES.find(g => g.code === delivery?.governorate);
  const name = shopper?.name || delivery?.name || shopper?.email;
  return (
    <div className="wrap account-page">
      {shopper ? (
        <div className="member mx-auto grid max-w-3xl gap-5 py-8">
          <h1 className="only-ph disp page-h">{t('title')}</h1>
          {history && <ActiveOrder orders={history.orders} />}
          <div className="only-ph member-profile">
            <span className="initials">{name?.split(' ').filter(Boolean).slice(0,2).map(part => part[0]).join('').toUpperCase() || <Icon name="user" />}</span>
            <div><strong><bdi>{name}</bdi></strong><small>{t('signed', { provider: shopper.provider === 'apple' ? 'Apple' : 'Google' })}</small></div>
            <Icon name={shopper.provider} />
          </div>
          <div className="only-desk flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="disp page-h">{t('title')}</h1>
              <p className="lead break-all"><bdi>{shopper.email || shopper.name || t('signed', { provider: shopper.provider === 'apple' ? 'Apple' : 'Google' })}</bdi></p>
            </div>
            <SignOut />
          </div>
          <section className="card">
            <h2 className="card-h"><Icon name="box" />{t('orders')}</h2>
            {!history ? <p role="alert">{t('historyError')}</p> : history.orders.length ?
              <OrderList orders={history.orders} /> : <p className="lead">{t('empty')}</p>}
          </section>
          {delivery && <section className="only-ph card delivery-card">
            <h2><Icon name="pin" />{perf('last')}</h2>
            <p><bdi>{[delivery.line, delivery.city, area?.[locale]].filter(Boolean).join(locale === 'ar' ? '، ' : ', ')}</bdi></p>
            {delivery.email && <><h2><Icon name="info" />{perf('updates')}</h2><p><bdi>{delivery.email}</bdi></p></>}
          </section>}
          <div className="only-ph"><SignOut /></div>
          <Link href="/products" className="btn btn-red justify-self-start">{t('browse')}</Link>
        </div>
      ) : (
        <section className="account-panel card perf-panel">
          <div className="account-mark"><Icon name="user" /></div>
          <h1 className="disp page-h">{t('signIn')}</h1>
          <p className="lead mb-6">{t('lead')}</p>
          {query.error === 'login' && <p role="alert" className="mb-4 text-red-tx">{t('failed')}</p>}
          <SignIn checkout={query.next === 'checkout'} />
          <div className="mt-5 border-t border-line pt-5"><GuestLink checkout={query.next === 'checkout'} /></div>
        </section>
      )}
      <Link className="mx-auto mb-10 flex min-h-11 w-fit items-center gap-2 font-bold text-fg-2 hover:text-red-tx" href="/track">
        <Icon name="truck" />{t(shopper ? 'trackOther' : 'track')}
      </Link>
    </div>
  );
}
