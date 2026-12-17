'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { cartCount, useCart } from '@/lib/cart';
import { useMounted } from '@/lib/use-mounted';

export function CartButton() {
  const t = useTranslations('nav');
  const mounted = useMounted();
  const count = useCart((s) => cartCount(s.lines));
  const shown = mounted ? count : 0;
  const [bump, setBump] = useState(0);
  const last = useRef(shown);
  useEffect(() => {
    if (mounted && shown > last.current) setBump((b) => b + 1);
    last.current = shown;
  }, [shown, mounted]);
  return (
    <Link href="/cart" className="ib" aria-label={t('cart', { count: shown })} data-testid="cart-link">
      <Icon name="cart" />
      {shown > 0 && (
        <span key={bump} className={bump ? 'badge bump' : 'badge'} data-testid="cart-count">
          {shown}
        </span>
      )}
    </Link>
  );
}
