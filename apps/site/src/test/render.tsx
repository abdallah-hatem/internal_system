import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import ar from '../../messages/ar.json';
import en from '../../messages/en.json';

export const push = vi.fn();
export const refresh = vi.fn();

/** Renders inside the real message files, so a test reads the words a buyer reads. */
export function renderIntl(ui: ReactElement, locale: 'ar' | 'en' = 'ar') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      {ui}
    </NextIntlClientProvider>,
  );
}

export const messages = { ar, en };
