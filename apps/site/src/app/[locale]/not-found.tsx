import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('search');
  return { title: t('notFoundTitle') };
}

export default function NotFound() {
  const t = useTranslations('notFound');
  return (
    <div className="wrap center-page">
      <span className="big" aria-hidden="true">
        {'404'}
      </span>
      <h1 className="disp page-h">{t('title')}</h1>
      <p className="lead max-w-[48ch]">{t('body')}</p>
      <Link href="/" className="btn btn-red">
        {t('cta')}
      </Link>
    </div>
  );
}
