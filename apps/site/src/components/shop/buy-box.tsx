'use client';

import { SHOP_MAX_QTY_PER_LINE } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { useCart } from '@/lib/cart';
import { useNotice } from '@/lib/notice';
import { fromPiastres, toPiastres } from '@/lib/money';
import { offerOf } from '@/lib/offer';
import { Money } from './money';
import { OldPrice } from './offer';
import { AddToCartButton } from './add-to-cart';
import { QtyStepper } from './qty-stepper';

/** Quantity, Add to cart, Buy now. Sold out: only the disabled "Sold out" button — nothing that offers to buy. */
export function BuyBox({ product, soldOut, price, oldPrice, preview = false }: { preview?: boolean; price?: string; oldPrice?: string | null; product: { id: string; slug: string }; soldOut: boolean }) {
  const t = useTranslations();
  const [qty, setQty] = useState(1);
  const add = useCart((s) => s.add);
  const show = useNotice((s) => s.show);
  const router = useRouter();
  const offer = offerOf({ priceEgp: price, oldPriceEgp: oldPrice });
  const action = (
    <div className="buy-action">
      {price && <div className="only-ph"><small>{t('performance.subtotal')}{offer && <> <OldPrice amount={fromPiastres(toPiastres(offer.old) * qty)} /></>}</small><Money amount={fromPiastres(toPiastres(price) * qty)} /></div>}
      <AddToCartButton preview={preview} product={product} soldOut={soldOut} variant="page" qty={qty} />
    </div>
  );
  if (soldOut) {
    return (
      <div className="p-buy sold">
        {action}
      </div>
    );
  }
  return (
    <>
      <div className="p-buy">
        <QtyStepper value={qty} onChange={setQty} label={t('product.qty')} />
        {action}
        <button
          type="button"
          className="btn btn-ghost"
          data-stat="buy_now"
          aria-disabled={preview || undefined}
          onClick={() => {
            if (preview) return;
            const r = add(product, qty);
            if (r === 'full') {
              show('cart.full', 'warn', { max: 20 });
              return;
            }
            router.push('/checkout');
          }}
        >
          {t('common.buyNow')}
        </button>
      </div>
      <p className="p-max">{t('product.maxNote', { max: SHOP_MAX_QTY_PER_LINE })}</p>
    </>
  );
}
