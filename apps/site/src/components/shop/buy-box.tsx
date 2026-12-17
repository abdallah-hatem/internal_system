'use client';

import { SHOP_MAX_QTY_PER_LINE } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { useCart } from '@/lib/cart';
import { useNotice } from '@/lib/notice';
import { AddToCartButton } from './add-to-cart';
import { QtyStepper } from './qty-stepper';

export function BuyBox({ product, soldOut }: { product: { id: string; slug: string }; soldOut: boolean }) {
  const t = useTranslations();
  const [qty, setQty] = useState(1);
  const add = useCart((s) => s.add);
  const show = useNotice((s) => s.show);
  const router = useRouter();
  return (
    <>
      <div className="p-buy">
        <QtyStepper value={qty} onChange={setQty} label={t('product.qty')} />
        <AddToCartButton product={product} soldOut={soldOut} variant="page" qty={qty} />
        <button
          type="button"
          className="btn btn-ghost"
          disabled={soldOut}
          onClick={() => {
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
