import Link from 'next/link';
import { fontVariables } from '@/lib/fonts';
import { DEFAULT_THEME } from '@/lib/theme';

/** Outside any language (the proxy sends almost everything to /ar first): a bilingual 404. */
export default function RootNotFound() {
  return (
    <html lang="ar" dir="rtl" data-theme={DEFAULT_THEME} className={fontVariables}>
      <body>
        <main className="wrap center-page min-h-dvh">
          <span className="big" aria-hidden="true">
            {'404'}
          </span>
          <Link className="btn btn-red" href="/ar">
            {'العودة إلى المتجر'}
          </Link>
          <Link className="btn btn-ghost" href="/en" lang="en" dir="ltr">
            {'Back to the shop'}
          </Link>
        </main>
      </body>
    </html>
  );
}
