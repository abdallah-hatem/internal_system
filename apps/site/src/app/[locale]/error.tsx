'use client';

import { useTranslations } from 'next-intl';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations();
  return (
    <div className="wrap center-page">
      <h1 className="disp page-h">{t('error.title')}</h1>
      <p className="lead max-w-[48ch]">{t('error.body')}</p>
      <button type="button" className="btn btn-red" onClick={reset}>
        {t('common.retry')}
      </button>
    </div>
  );
}
