import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { ShopProduct } from '@sf/shared';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { productName } from '@/lib/localise';
import { Money } from '@/components/shop/money';
import { ProductVisual } from '@/components/shop/product-visual';

export function ProductSuggestions({ term }: { term: string }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [products, setProducts] = useState<ShopProduct[] | 'error' | null>(null);

  // The parent keys this panel by term. Reuse the request if React replays the effect.
  const request = useRef<ReturnType<typeof api.products> | null>(null);
  useEffect(() => {
    let active = true;
    request.current ??= api.products({ search: term, pageSize: 6 });
    request.current.then(
      ({ data }) => { if (active) setProducts(data); },
      () => { if (active) setProducts('error'); },
    );
    return () => { active = false; };
  }, [term]);

  return (
    <div id="home-matches" className="home-matches scrollbar-clean" {...(Array.isArray(products) && { 'data-found': products.length, 'data-found-for': term })} aria-live="polite" aria-busy={!products}>
      {products === null ? (
        <div aria-hidden="true" className="match-loading" />
      ) : products === 'error' ? (
        <p>{t('error.title')}</p>
      ) : products.length === 0 ? (
        <p>{t('products.emptySearch', { q: term })}</p>
      ) : products.map(product => {
        const name = productName(locale, product);
        return (
          <Link key={product.id} href={`/p/${product.slug}`} prefetch={false}>
            <span className="match-art" aria-hidden="true">
              <ProductVisual src={product.images[0]} label={name} sizes="54px" />
            </span>
            <span className="match-copy">
              <bdi>{name}</bdi>
              <Money amount={product.priceEgp} />
            </span>
          </Link>
        );
      })}
    </div>
  );
}
