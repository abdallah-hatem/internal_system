'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Link, usePathname } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { LANGUAGE_NAMES } from '@/lib/drawn-words';

function LanguageLink({ locale, label }: { locale: Locale; label: string }) {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const params = useSearchParams();
  const query = Object.fromEntries(Array.from(params.keys(), key => [key, params.getAll(key)]));
  return (
    <Link href={{ pathname, query }} locale={locale} hrefLang={locale} lang={locale} aria-label={t('otherLanguageLabel')}>
      {label}
    </Link>
  );
}

/** Keep the languages in a fixed order as the surrounding header mirrors. */
export function LangSwitch() {
  const current = useLocale();
  return (
    <div className="lang" dir="ltr">
      {(['en', 'ar'] as const).map(locale => {
        const label = LANGUAGE_NAMES[locale];
        return current === locale ? (
          <span key={locale} lang={locale} aria-current="true">{label}</span>
        ) : (
          <Suspense key={locale} fallback={<span lang={locale}>{label}</span>}>
            <LanguageLink locale={locale} label={label} />
          </Suspense>
        );
      })}
    </div>
  );
}
