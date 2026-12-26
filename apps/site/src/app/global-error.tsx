'use client';

import './globals.css';
import { useSyncExternalStore } from 'react';
import { BootScript } from '@/components/layout/boot-script';
import { WORDMARK } from '@/lib/drawn-words';
import { DEFAULT_THEME } from '@/lib/theme';

/** The messages are part of what failed, so these few words are here. The same as `error` and `common.retry` in them (a test holds them equal). */
export const SAID = {
  ar: { dir: 'rtl', title: 'تعذّر تحميل المتجر', body: 'حدثت مشكلة لدينا. حاول مرة أخرى بعد قليل.', retry: 'حاول مرة أخرى' },
  en: { dir: 'ltr', title: 'The shop did not answer', body: 'Something went wrong on our side. Try again in a moment.', retry: 'Try again' },
} as const;

const never = () => () => undefined;
const inEnglish = () => /^\/en(\/|$)/.test(window.location.pathname);

/**
 * The shop's API did not answer, so there is no page to draw. It answers 500: with 200, as it was, a search engine took
 * "the shop did not answer" for what every page of the shop says.
 */
export default function ShopDown() {
  const locale = useSyncExternalStore(never, inEnglish, () => false) ? 'en' : 'ar';
  const { dir, title, body, retry } = SAID[locale];
  return (
    <html lang={locale} dir={dir} data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        <title>{title}</title>
        <BootScript />
      </head>
      <body>
        <main id="main" className="wrap center-page min-h-dvh">
          <span className="brand" aria-hidden="true">
            <span className="brand-bars" />
            <span className="brand-word">{WORDMARK}</span>
          </span>
          <h1 className="disp page-h">{title}</h1>
          <p className="lead max-w-[44ch]">{body}</p>
          <button type="button" className="btn btn-red" onClick={() => window.location.reload()}>
            {retry}
          </button>
        </main>
      </body>
    </html>
  );
}
