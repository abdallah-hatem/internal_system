'use client';

import { SHOP_MAX_LINES } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { useCart } from '@/lib/cart';
import { useNotice } from '@/lib/notice';
import { productName } from '@/lib/localise';
import { fromPiastres } from '@/lib/money';
import type { PricedLine } from '@/lib/use-cart-products';
import { Money } from './money';
import { ProductVisual } from './product-visual';
import { QtyStepper } from './qty-stepper';
import { RecentOrders } from './recent-orders';
import { StockBand } from './stock-band';

/** The cart's lines: picture, name, stock in words, line total, quantity and remove. */
export function CartLines({ items }: { items: PricedLine[] }) {
  const locale = useLocale() as Locale;
  const t = useTranslations('cart');
  const setQty = useCart((s) => s.setQty);
  const { remove, restore } = useCart.getState();
  const show = useNotice((s) => s.show);
  const takeOut = (productId: string, name: string) => {
    const taken = remove(productId);
    if (!taken) return;
    const undo = () => { if (!restore(taken)) show('cart.full', 'warn', { max: SHOP_MAX_LINES }); };
    show('cart.removed', 'good', { name }, { key: 'cart.undo', run: undo });
  };
  return (
    <div>
      {items.map(({ line, product, lineTotal }) => {
        const name = productName(locale, product);
        const out = product.stockBand === 'OUT_OF_STOCK';
        return (
          <div className="line" key={line.productId} data-out={out} data-testid="cart-line">
            <div className="pc-art">
              <ProductVisual src={product.images[0]} label={name} sizes="60px" />
            </div>
            <div className="min-w-0">
              <h3>
                <Link href={`/p/${product.slug}`}>{name}</Link>
              </h3>
              <StockBand band={product.stockBand} />
              {out && <p className="warn-s">{t('outOfStockLine')}</p>}
              <button type="button" className="rm" onClick={() => takeOut(line.productId, name)} aria-label={t('remove', { name })}>
                {t('remove', { name: '' }).trim()}
              </button>
            </div>
            <div className="end">
              <Money amount={fromPiastres(lineTotal)} />
              {!out && <QtyStepper size="sm" value={line.qty} onChange={(n) => setQty(line.productId, n)} label={t('qty', { name })} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function EmptyCart() {
  const t = useTranslations('cart');
  return (
    <>
      <div className="card shop-empty mt-4">
        <Icon name="cart" />
        <h2>{t('empty')}</h2>
        <Link href="/products" className="btn btn-red">{t('emptyCta')}</Link>
      </div>
      <RecentOrders most={1} className="mt-3.5" />
    </>
  );
}

export function LinesSkeleton({ count }: { count: number }) {
  return (
    <div className="shop-loading" aria-hidden="true">
      {Array.from({ length: Math.max(1, count) }, (_, i) => (
        <div className="line" key={i}>
          <div className="pc-art placeholder" />
          <div className="grid gap-2">
            <span className="h-4 w-3/4 placeholder" />
            <span className="h-3 w-1/3 placeholder" />
          </div>
          <div className="end">
            <span className="h-6 w-20 placeholder" />
            <span className="h-9 w-24 placeholder" />
          </div>
        </div>
      ))}
    </div>
  );
}
