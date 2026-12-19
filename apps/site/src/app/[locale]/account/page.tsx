import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Icon } from '@/components/ui/icons';
import { GuestLink, OrderList, SignOut } from '@/components/shop/account-actions';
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
  const query = await searchParams;
  const shopper = await currentShopper();
  const history = shopper && await historyFor(shopper);

  return (
    <div className="wrap">
      {shopper ? (
        <div className="mx-auto grid max-w-3xl gap-5 py-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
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
          <Link href="/products" className="btn btn-red justify-self-start">{t('browse')}</Link>
        </div>
      ) : (
        <section className="account-panel card">
          <div className="account-mark"><Icon name="user" /></div>
          <h1 className="disp page-h">{t('signIn')}</h1>
          <p className="lead mb-6">{t('lead')}</p>
          {query.error === 'login' && <p role="alert" className="mb-4 text-red-tx">{t('failed')}</p>}
          <SignIn checkout={query.next === 'checkout'} />
          <div className="mt-5 border-t border-line pt-5"><GuestLink checkout={query.next === 'checkout'} /></div>
        </section>
      )}
      <Link className="mx-auto mb-10 flex min-h-11 w-fit items-center gap-2 font-bold text-fg-2 hover:text-red-tx" href="/track">
        <Icon name="truck" />{t('track')}
      </Link>
    </div>
  );
}
