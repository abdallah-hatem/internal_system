'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, usePathname } from '@/i18n/navigation';

/** The same page in the other language. */
export function LangSwitch() {
  const t = useTranslations('nav');
  const locale = useLocale();
  const pathname = usePathname();
  const params = useSearchParams();
  const other = locale === 'ar' ? 'en' : 'ar';
  const query = Object.fromEntries(params.entries());
  return (
    <Link href={{ pathname, query }} locale={other} className="lang" hrefLang={other} lang={other} aria-label={t('otherLanguageLabel')}>
      {t('otherLanguage')}
    </Link>
  );
}
