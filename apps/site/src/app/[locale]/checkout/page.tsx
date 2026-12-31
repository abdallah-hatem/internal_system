import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CheckoutForm } from '@/components/shop/checkout-form';
import { TripMeter } from '@/components/shop/trip-meter';
import type { Locale } from '@/i18n/routing';
import { currentShopper, historyFor } from '@/lib/shop-auth';
import { Link } from '@/i18n/navigation';
import { SignOut } from '@/components/shop/account-actions';
import { Icon } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { noOrders } from '@/lib/checkout-rules';

type Props = { params: Promise<{ locale: Locale }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return { title: t('checkoutTitle'), robots: { index: false } };
}

export default async function CheckoutPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('checkout');
  // Fresh every time: whether orders are open and which methods exist must not come from a cached page.
  const a = await getTranslations('account');
  const [config, shopper] = await Promise.all([api.config(), currentShopper()]);
  const history = shopper && await historyFor(shopper);
  const { pin, ...delivery } = history?.delivery ?? {};
  const initial = shopper ? {
    name: shopper.name,
    ...delivery,
    email: shopper.email || delivery.email || '',
  } : undefined;
  // A shop nobody can order from says so before anything else (checkout-form.tsx).
  const taking = !noOrders(config);
  return (
    <div className="wrap checkout-page">
      {taking && <TripMeter label={t('progress')} steps={[t('stepCart'), t('stepPay'), t('stepReceive')]} current={0} />}
      <h1 className="disp page-h">{t('title')}</h1>
      {taking && <aside className="checkout-identity">
        <div className="flex min-w-0 items-center gap-3">
          <Icon name="user" className="shrink-0 text-3xl text-red-tx" />
          <div className="min-w-0">
            <strong>{shopper ? <bdi>{shopper.email || a('title')}</bdi> : <><span className="only-desk">{a('checkout')}</span><span className="only-ph">{a('asGuest')}</span></>}</strong>
            <p className="text-sm text-mut">{!shopper ? a('checkoutLead') : history?.delivery ? a(history.kept ? 'savedMine' : 'saved') :
              a('signed', { provider: shopper.provider === 'apple' ? 'Apple' : 'Google' })}</p>
          </div>
        </div>
        {shopper ? <SignOut checkout /> : (
          <Link href="/account?next=checkout" className="btn btn-ghost">{a('signIn')}</Link>
        )}
      </aside>}
      <CheckoutForm key={shopper?.sid ?? 'guest'} config={config} initial={initial} initialPin={pin} sid={shopper?.sid} />
    </div>
  );
}
