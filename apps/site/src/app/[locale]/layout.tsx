import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { Suspense, type ReactNode } from 'react';
import { BootScript } from '@/components/layout/boot-script';
import { FontsAhead } from '@/components/layout/fonts';
import { Footer } from '@/components/layout/footer';
import { SearchProvider } from '@/components/layout/header-search';
import { Header } from '@/components/layout/header';
import { MaintenanceGate } from '@/components/layout/maintenance-gate';
import { ClosedBand, MaintenancePage } from '@/components/layout/closed';
import { TapFeedback } from '@/components/layout/tap-feedback';
import { VisitCounter } from '@/components/layout/visit-counter';
import { NoticeToast } from '@/components/shop/notice-toast';
import { htmlAttrs, isLocale } from '@/i18n/routing';
import { fontsAhead } from '@/lib/fonts';
import { api } from '@/lib/api';
import { DEFAULT_THEME } from '@/lib/theme';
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
  // Dark like the page it opens on (--carbon, the phone header), whatever the system is set to.
  themeColor: '#1e2127',
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    icons: { icon: '/sf-moto.svg', apple: '/images/sf-email-avatar.png' },
    metadataBase: new URL(siteUrl()),
    // A page for the public says all of its own (pageMeta in lib/seo.ts), its address too. What stands here is for the rest,
    // and names no address: an address here would send a search engine from every page that forgot its own to the home page.
    title: { default: t('siteName'), template: `%s | ${t('siteName')}` },
    // Sign-in and sign-out are taken only from the shop's own pages. Without this a page under a stricter rule (the live
    // gateway's) sends its own forms as from nowhere, and they are refused. Other sites are still told nothing.
    referrer: 'same-origin',
  };
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  // It fails when the API does not answer, and the page is then a 500 (app/global-error.tsx), never a 200 that says so.
  const config = await api.config({ revalidate: 60 });
  // The words for search engines are read on the server only (lib/search-text.ts): no page carries them all.
  const messages = Object.fromEntries(Object.entries(await getMessages()).filter(([part]) => part !== 'search'));
  const brand = pick(locale, config.brandNameEn, config.brandNameAr);

  return (
    <html {...htmlAttrs(locale)} data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        <BootScript />
        <FontsAhead files={fontsAhead.every(locale)} />
      </head>
      <body>
        <NextIntlClientProvider messages={messages}>
          <TapFeedback />
          <Suspense>
            <VisitCounter />
          </Suspense>
          {config.maintenanceMode ? (
            <>
              <Header brand={brand} minimal />
              <MaintenanceGate closed={<MaintenancePage whatsapp={config.whatsappNumber} />}>
                <ClosedBand maintenance />
                <main id="main">{children}</main>
                <NoticeToast />
              </MaintenanceGate>
            </>
          ) : (
            <SearchProvider>
              <Header whatsapp={config.whatsappNumber} brand={brand} />
              {!config.ordersOpen && <ClosedBand opensAt={config.opensAt} />}
              <main id="main">{children}</main>
              <Footer config={config} />
              <NoticeToast />
            </SearchProvider>
          )}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
