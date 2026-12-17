import type { ShopCategory } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { Icon, type IconName } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick } from '@/lib/localise';

function iconFor(c: ShopCategory): IconName {
  const s = `${c.slug} ${c.name}`.toLowerCase();
  if (/head|intercom|audio/.test(s)) return 'headset';
  if (/bag/.test(s)) return 'bag';
  if (/screw|tool|bolt/.test(s)) return 'wrench';
  return 'motorcycle';
}

/** A category as an instrument mode on the dash. */
export function CategoryTile({ category }: { category: ShopCategory }) {
  const locale = useLocale() as Locale;
  const t = useTranslations('home');
  return (
    <Link href={`/c/${category.slug}`} className="cat">
      <span className="cat-ic">
        <Icon name={iconFor(category)} />
      </span>
      <b>{pick(locale, category.name, category.nameAr)}</b>
      <em>{t('categoryCount', { count: category.productCount })}</em>
    </Link>
  );
}
