import type { ShopProduct } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick, productName } from '@/lib/localise';
import { AddToCartButton } from './add-to-cart';
import { OfferTag, Price } from './offer';
import { ProductVisual } from './product-visual';
import { StockBand } from './stock-band';

/** One product on the timing board: P1…P6 on the home page, plain in the catalogue. */
export function ProductCard({ product, position }: { product: ShopProduct; position?: number }) {
  const locale = useLocale() as Locale;
  const t = useTranslations('common');
  const name = productName(locale, product);
  const out = product.stockBand === 'OUT_OF_STOCK';
  const sub = pick(locale, product.description ?? '', product.descriptionAr);
  return (
    <article className={`pc${position ? ' has-pos' : ''}${out ? ' is-out' : ''}`}>
      {position ? (
        <span className="pos" aria-label={t('position', { n: position })}>
          {`P${position}`}
        </span>
      ) : null}
      <OfferTag product={product} />
      <div className="pc-art">
        <ProductVisual src={product.images[0]} label={name} />
      </div>
      <div className="pc-info">
        <h3>
          <Link href={`/p/${product.slug}`}>{name}</Link>
        </h3>
        {sub ? <p>{sub}</p> : null}
        <StockBand band={product.stockBand} />
      </div>
      <div className="pc-buy">
        <Price product={product} />
        <AddToCartButton product={product} soldOut={out} />
      </div>
    </article>
  );
}
