import type { ShopCategory, ShopConfig } from '@sf/shared';
import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { BootScript } from '@/components/layout/boot-script';
import { Footer } from '@/components/layout/footer';
import { SearchProvider } from '@/components/layout/header-search';
import { Header } from '@/components/layout/header';
import { MaintenanceGate } from '@/components/layout/maintenance-gate';
import { ClosedBand, MaintenancePage, ShopDown } from '@/components/layout/closed';
import { NoticeToast } from '@/components/shop/notice-toast';
import { htmlAttrs, isLocale, LOCALES } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE } from '@/lib/api';
import { fontVariables } from '@/lib/fonts';
import { pick, siteUrl } from '@/lib/localise';

export const revalidate = 60;

export function generateStaticParams() {
  // Rendered on first request and then cached (ISR), so a build never needs the API to be up.
  return [];
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#05060a' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: t('title'), template: `%s · ${t('siteName')}` },
    description: t('description'),
    alternates: { canonical: `/${locale}`, languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}`])) },
    openGraph: { siteName: t('siteName'), locale: locale === 'ar' ? 'ar_EG' : 'en_US', type: 'website' },
  };
}

async function loadShell(): Promise<{ config: ShopConfig; categories: ShopCategory[] } | null> {
  try {
    const [config, categories] = await Promise.all([
      api.config({ revalidate: 60 }),
      api.categories({ revalidate: CATALOGUE_REVALIDATE }).catch(() => [] as ShopCategory[]),
    ]);
    return { config, categories };
  } catch {
    return null;
  }
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const shell = await loadShell();
  const brand = shell ? pick(locale, shell.config.brandNameEn, shell.config.brandNameAr) : 'S&F';

  return (
    <html {...htmlAttrs(locale)} className={fontVariables} data-theme="dark" suppressHydrationWarning>
      <head>
        <BootScript />
      </head>
      <body>
        <NextIntlClientProvider>
          {!shell ? (
            <ShopDown />
          ) : shell.config.maintenanceMode ? (
            <>
              <Header categories={[]} brand={brand} minimal />
              <MaintenanceGate closed={<MaintenancePage whatsapp={shell.config.whatsappNumber} />}>
                <ClosedBand maintenance />
                <main id="main">{children}</main>
                <NoticeToast />
              </MaintenanceGate>
            </>
          ) : (
            <SearchProvider>
              <Header categories={shell.categories} brand={brand} />
              {!shell.config.ordersOpen && <ClosedBand />}
              <main id="main">{children}</main>
              <Footer address={shell.config.addressEn} addressAr={shell.config.addressAr} whatsapp={shell.config.whatsappNumber} />
              <NoticeToast />
            </SearchProvider>
          )}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
