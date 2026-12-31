import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { RecentOrders } from '@/components/shop/recent-orders';
import { TrackForm } from '@/components/shop/track-form';
import { FontsAhead } from '@/components/layout/fonts';
import { fontsAhead } from '@/lib/fonts';
import type { Locale } from '@/i18n/routing';
import { trackText } from '@/lib/search-text';
import { pageMeta } from '@/lib/seo';
import { pageCard } from '@/lib/share-picture';

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const text = trackText(await getTranslations({ locale, namespace: 'search' }));
  return pageMeta({ locale, path: '/track', text, picture: pageCard('track', locale, text.title) });
}

export default async function TrackPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  return (
    <div className="wrap pb-16 lookup-page">
      <FontsAhead files={fontsAhead.title(locale)} />
      <header className="perf-panel">
        <span className="only-ph perf-label"><Icon name="truck" />{t('nav.orders')}</span>
        <h1 className="disp page-h pt-4">{t('track.title')}</h1>
        <p className="lead">{t('track.intro')}</p>
      </header>
      <RecentOrders most={3} className="mb-3.5 max-w-xl" />
      <TrackForm />
      <div className="only-ph lookup-help">
        <Icon name="receipt" /><p>{t('performance.numberHint')}</p>
      </div>
      <Link className="only-ph lookup-account" href="/account"><Icon name="user" />{t('account.title')}</Link>
    </div>
  );
}
