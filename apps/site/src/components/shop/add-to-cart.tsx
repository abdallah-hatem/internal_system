'use client';

import { SHOP_MAX_LINES, SHOP_MAX_QTY_PER_LINE } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import { useCart } from '@/lib/cart';
import { useNotice } from '@/lib/notice';

/** "Add" on a card or the hero. Sold out: disabled and says so. */
export function AddToCartButton({
  product,
  soldOut,
  variant = 'card',
  qty = 1,
  preview = false,
}: {
  product: { id: string; slug: string };
  soldOut: boolean;
  variant?: 'card' | 'hero' | 'page';
  qty?: number;
  preview?: boolean;
}) {
  const t = useTranslations('common');
  const add = useCart((s) => s.add);
  const show = useNotice((s) => s.show);
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onClick = () => {
    if (preview) return;
    const result = add(product, qty);
    if (result === 'full') {
      show('cart.full', 'warn', { max: SHOP_MAX_LINES });
      return;
    }
    if (result !== 'added') show('cart.capped', 'warn', { max: SHOP_MAX_QTY_PER_LINE });
    if (timer.current) clearTimeout(timer.current);
    // Green only when something went in.
    setDone(result !== 'atMost');
    timer.current = setTimeout(() => setDone(false), 1400);
  };

  if (variant === 'card') {
    return soldOut ? (
      <button type="button" className="add" disabled>
        {t('soldOut')}
      </button>
    ) : (
      <button type="button" className={done ? 'add done' : 'add'} data-stat="add_to_cart" onClick={onClick}>
        <Icon name={done ? 'check' : 'plus'} weight="bold" />
        <span>{done ? t('added') : t('add')}</span>
      </button>
    );
  }
  return (
    <button type="button" className={done ? 'btn btn-red done' : 'btn btn-red'} data-stat="add_to_cart" onClick={onClick} disabled={soldOut} aria-disabled={preview || undefined}>
      {!soldOut && <Icon name={done ? 'check' : 'cart'} />}
      <span>{soldOut ? t('soldOut') : done ? t('added') : t('addToCart')}</span>
    </button>
  );
}
