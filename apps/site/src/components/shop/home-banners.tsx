import type { ShopConfig } from '@sf/shared';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { API_URL } from '@/lib/api';
import { pick } from '@/lib/localise';
import { Forward } from '@/components/ui/icons';
import { Money } from './money';
import './home-banners.css';

export function HomeBanners({
  banners,
  first = false,
  swipe = false,
}: {
  banners: NonNullable<ShopConfig['banners']>;
  first?: boolean;
  /** Phones: every banner in one row that swipes, so the products come right after it. The grids are then for wider screens. */
  swipe?: boolean;
}) {
  const t = useTranslations('promos');
  const locale = useLocale() as Locale;
  if (!banners.length) return null;
  return (
    <div className={['wrap promos', first && 'promos-first', swipe ? 'promos-swipe only-ph' : 'only-desk'].filter(Boolean).join(' ')}
      {...(swipe && { role: 'region', 'aria-label': t('heading') })}>
      {first && (
        <div className="sec-h">
          <h2 className="disp" id="promo-heading">
            {t('heading')}
          </h2>
          <Link href="/products">
            {t('all')} <Forward />
          </Link>
        </div>
      )}
      <div className="promo-grid">
        {banners.map((banner) => {
          const product = banner.kind === 'product';
          const title = pick(locale, banner.titleEn, banner.titleAr);
          return (
            <Link
              key={banner.id}
              className="promo"
              data-tone={banner.tone}
              href={banner.slug ? `/${product ? 'p' : 'c'}/${encodeURIComponent(banner.slug)}` : '/products'}
            >
              <Image
                src={process.env.NEXT_PUBLIC_MEDIA_URL
                  ? `${process.env.NEXT_PUBLIC_MEDIA_URL}/banners/${banner.imageId}.webp`
                  : `${API_URL}/public/shop/banners/${banner.imageId}`}
                alt=""
                fill
                unoptimized
                loading="lazy"
              />
              <div className="promo-content">
                <small>{product ? t('product') : t('category')}</small>
                <strong className="disp" data-long={title.length > 12}>
                  <bdi>{title}</bdi>
                </strong>
                {banner.priceEgp && <Money amount={banner.priceEgp} />}
                <span className="promo-action">
                  {product ? t('view') : t('browse')} <Forward />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
