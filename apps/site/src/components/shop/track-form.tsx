'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { api, isNotFound } from '@/lib/api';
import { rememberOrderPhone } from '@/lib/session';
import { useErrorText } from '@/lib/use-error-text';
import { OrderLookup } from './order-lookup';

/** Track: checks number + phone with the API, then opens the order page with the phone kept for this session only. */
export function TrackForm() {
  const t = useTranslations();
  const router = useRouter();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <OrderLookup
      busy={busy}
      error={error}
      submitLabel={t('track.submit')}
      onSubmit={async (number, phone) => {
        setBusy(true);
        setError(null);
        try {
          const o = await api.order(number, phone);
          rememberOrderPhone(o.number, phone);
          router.push(`/order/${encodeURIComponent(o.number)}`);
        } catch (err) {
          setError(isNotFound(err) ? t('order.notFound') : errorText(err));
          setBusy(false);
        }
      }}
    />
  );
}
