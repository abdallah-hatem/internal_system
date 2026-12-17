import type { ShopProduct } from '@sf/shared';
import Image from 'next/image';
import { ProductArt, artKind } from './product-art';

/** A product's main picture: its photo on the stage when it has one, else the drawn art. */
export function ProductVisual({
  product,
  label,
  sizes = '(min-width: 900px) 30vw, 72px',
  priority,
}: {
  product: Pick<ShopProduct, 'name' | 'sku' | 'images' | 'category'>;
  label: string;
  sizes?: string;
  priority?: boolean;
}) {
  const src = product.images[0];
  if (src) return <Image src={src} alt={label} fill sizes={sizes} priority={priority} />;
  return <ProductArt kind={artKind(product)} label={label} />;
}
