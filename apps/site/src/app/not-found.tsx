import Link from 'next/link';
import { BootScript } from '@/components/layout/boot-script';
import { DEFAULT_THEME } from '@/lib/theme';

/** Outside any language (the proxy sends almost everything to a language first): a bilingual 404. */
export default function RootNotFound() {
  return (
    <html lang="en" dir="ltr" data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        <BootScript />
      </head>
      <body>
        <main className="wrap center-page min-h-dvh">
          <span className="big" aria-hidden="true">
            {'404'}
          </span>
          <Link className="btn btn-red" href="/en">
            {'Back to the shop'}
          </Link>
          <Link className="btn btn-ghost" href="/ar" lang="ar" dir="rtl">
            {'العودة إلى المتجر'}
          </Link>
        </main>
      </body>
    </html>
  );
}
