import { useLocale, useTranslations } from 'next-intl';
import { GUIDES } from '@/content/guides';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import './guides.css';

/** Under a category's products: the guides that help to choose among them. Nothing where there is none. */
export function GuideHint({ category }: { category: string }) {
  const t = useTranslations('guides');
  const locale = useLocale() as Locale;
  const guides = GUIDES.filter((g) => g.category === category);
  if (!guides.length) return null;
  return (
    <aside className="wrap guide-hint" aria-labelledby="guide-hint">
      <p id="guide-hint">{t('unsure')}</p>
      <ul>
        {guides.map((g) => <li key={g.slug}><Link href={`/guides/${g.slug}`}>{g.title[locale]}</Link></li>)}
      </ul>
    </aside>
  );
}
