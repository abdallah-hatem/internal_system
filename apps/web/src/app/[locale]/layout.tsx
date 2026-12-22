import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { routing } from '../../i18n/routing';
import { cookies } from 'next/headers';
import { AuthProvider } from '../../lib/auth-context';
import { ThemeProvider } from '../../lib/theme-context';
import { SESSION_COOKIE, decodeSessionUser } from '../../lib/session-cookie';
import { QueryProvider } from '../../lib/query-provider';
import { AppShell } from '../../components/layout/app-shell';
import { fontVariables } from '../../lib/fonts';
import '../globals.css';

// Fonts: lib/fonts.ts (self-hosted, so the build fetches nothing).

export const metadata: Metadata = {
  title: 'S&F Office',
  description: 'Motorcycle Parts & Accessories Business Management System',
  icons: {
    icon: [
      { url: '/icons/favicon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/sf-moto.svg', type: 'image/svg+xml', sizes: 'any' },
    ],
    apple: '/icons/sf-apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    // On a phone the header is dark in both themes; the first match wins.
    { media: '(max-width: 767px)', color: '#14161B' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#272b33' },
  ],
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('sf-theme');var d=t==='dark';if(d){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark';}}catch(e){}})();`;

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  setRequestLocale(locale);
  const messages = await getMessages({ locale });
  const initialUser = decodeSessionUser((await cookies()).get(SESSION_COOKIE)?.value);

  return (
    <html
      lang={locale}
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      suppressHydrationWarning
      className={`scrollbar-clean ${fontVariables}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-background text-foreground font-sans antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ThemeProvider>
            <QueryProvider>
              <AuthProvider initialUser={initialUser}>
                <AppShell>{children}</AppShell>
              </AuthProvider>
            </QueryProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
