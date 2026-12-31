import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CartView } from '@/components/shop/cart-view';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return { title: t('cartTitle'), robots: { index: false } };
}

export default async function CartPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('cart');
  const config = await api.config({ revalidate: 60 });
  return (
    <div className="wrap cart-page">
      <h1 className="disp page-h pt-4">{t('title')}</h1>
      <CartView config={config} />
    </div>
  );
}
