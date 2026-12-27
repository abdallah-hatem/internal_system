import type { ShopProduct } from '@sf/shared';
import { useLocale } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick, productName } from '@/lib/localise';
import { AddToCartButton } from './add-to-cart';
import { OfferTag, Price } from './offer';
import { ProductVisual } from './product-visual';
import { StockBand } from './stock-band';

/** One product: a row on a phone, a card on a desktop. The same on the home page and in the catalogue. */
export function ProductCard({ product }: { product: ShopProduct }) {
  const locale = useLocale() as Locale;
  const name = productName(locale, product);
  const out = product.stockBand === 'OUT_OF_STOCK';
  const sub = pick(locale, product.description ?? '', product.descriptionAr);
  return (
    <article className={`pc${out ? ' is-out' : ''}`}>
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
