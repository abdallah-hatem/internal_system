import type { ShopCategory } from '@sf/shared';
import { useLocale } from 'next-intl';
import type { CSSProperties } from 'react';
import { Icon, type IconName } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick } from '@/lib/localise';
import { CategoryPhoto } from './category-photo';
import './category-card.css';

function iconFor(c: ShopCategory): IconName {
  const s = `${c.slug} ${c.name}`.toLowerCase();
  if (/head|intercom|audio/.test(s)) return 'headset';
  if (/bag/.test(s)) return 'bag';
  if (/screw|tool|bolt/.test(s)) return 'wrench';
  return 'motorcycle';
}

/**
 * The home page's categories, "Big product" (owner 2026-12-25, option A of three): red and light grey panels in turn,
 * each with a product so big that it comes out of the top. How they share the rows is in category-card.css.
 */
export function CategoryCards({ categories }: { categories: ShopCategory[] }) {
  const locale = useLocale() as Locale;
  return (
    <div className="cats">
      {categories.map((c) => {
        const name = pick(locale, c.name, c.nameAr);
        return (
          // The name is as big as fits on one line, so its length is what sets its size.
          <Link key={c.id} href={`/c/${c.slug}`} className="cat" style={{ '--chars': [...name].length } as CSSProperties}>
            <CategoryPhoto src={c.imageUrl} cutOut={c.imageCutOut} icon={<Icon name={iconFor(c)} />} />
            <b>{name}</b>
          </Link>
        );
      })}
    </div>
  );
}
