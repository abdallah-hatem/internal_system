import { setRequestLocale } from 'next-intl/server';
import { api, isNotFound } from '@/lib/api';
import type { Locale } from '@/i18n/routing';
import { DraftProduct } from './draft-product';

export const metadata = { robots: { index: false, follow: false } };

export default async function ProductPreview({ params, searchParams }: {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{ slug?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { slug } = await searchParams;
  const [config, product] = await Promise.all([
    api.config({ revalidate: 60 }),
    slug && typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug)
      ? api.product(slug).catch(err => {
          if (isNotFound(err)) return null;
          throw err;
        })
      : null,
  ]);
  return <DraftProduct published={product} config={{
    whatsappNumber: config.whatsappNumber,
    deliveryFees: config.deliveryFees,
    freeDeliveryFromEgp: config.freeDeliveryFromEgp,
  }} />;
}
