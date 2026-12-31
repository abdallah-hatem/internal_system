'use client';

import type { ShopConfig } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useRef } from 'react';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { cartCount } from '@/lib/cart';
import { freeDeliveryGap } from '@/lib/checkout-rules';
import { currencyLabel, formatAmount, fromPiastres } from '@/lib/money';
import { useCartProducts } from '@/lib/use-cart-products';
import { wasRefused } from '@/lib/visit-stats';
import { CartLines, EmptyCart, LinesSkeleton } from './cart-lines';
import { Money } from './money';

export function CartView({ config }: { config: Pick<ShopConfig, 'freeDeliveryFromEgp'> }) {
  const t = useTranslations('cart');
  const perf = useTranslations('performance');
  const common = useTranslations('common');
  const locale = useLocale() as Locale;
  const { lines, priced, subtotal, soldOut, loading, failed, refresh } = useCartProducts();
  const gap = freeDeliveryGap(config, subtotal);

  const list = useRef<HTMLDivElement>(null);

  if (!loading && lines.length === 0) return <EmptyCart />;

  const toSoldOut = () => {
    wasRefused('SOLD_OUT');
    const line = list.current?.querySelector('[data-out="true"]');
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    line?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    line?.querySelector<HTMLElement>('.rm')?.focus({ preventScroll: true });
  };

  return (
    <div className="co cart-view" data-loading={loading || undefined}>
      <div className="card" ref={list}>
        <div className="card-h">
          <Icon name="cart" />
          {t('pieces', { count: cartCount(lines) })}
        </div>
        {failed ? (
          <div className="notice bad">
            <Icon name="warning" />
            <span className="flex-1">{t('loadFailed')}</span>
            <button type="button" className="copy" onClick={refresh} aria-label={common('retry')}>
              <Icon name="refresh" />
            </button>
          </div>
        ) : loading ? (
          <LinesSkeleton count={lines.length} />
        ) : (
          <CartLines items={priced} />
        )}
      </div>
      <aside className="co-side">
        <div className="card">
          <div className="sum mt-0">
            <div>
              <span>{t('subtotal')}</span>
              <Money amount={fromPiastres(subtotal)} />
            </div>
            <div>
              <span>{t('deliveryLater')}</span>
              <span className="text-sm text-mut">{t('deliveryLaterValue')}</span>
            </div>
          </div>
          {gap !== null && !loading && <p className="hint">{t('freeGap', { amount: `${formatAmount(fromPiastres(gap))} ${currencyLabel(locale)}` })}</p>}
          {gap === null && config.freeDeliveryFromEgp !== null && subtotal > 0 && <p className="hint text-ok!">{t('freeReached')}</p>}
          {/* On a phone this is the bar above the tabs, as on a product page and at checkout. */}
          <div className="buy-action cart-action">
            <div className="only-ph">
              <small>{perf('subtotal')}</small>
              {loading || failed ? <span className="money">—</span> : <Money amount={fromPiastres(subtotal)} />}
            </div>
            {soldOut.length > 0 && !loading && !failed ? (
              <button type="button" className="btn btn-off place" onClick={toSoldOut}>
                {t('removeSoldOut', { count: soldOut.length })}
              </button>
            ) : loading || failed ? (
              <button type="button" className="btn btn-red place" disabled>
                {t('continue')}
              </button>
            ) : (
              <Link href="/checkout" className="btn btn-red place">
                {t('continue')}
                <Forward className="only-desk" />
              </Link>
            )}
          </div>
          <Link href="/products" className="btn btn-ghost mt-2.5 w-full">
            {t('keepShopping')}
          </Link>
        </div>
      </aside>
    </div>
  );
}
