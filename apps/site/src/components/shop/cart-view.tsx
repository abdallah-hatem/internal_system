'use client';

import type { ShopConfig } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { freeDeliveryGap } from '@/lib/checkout-rules';
import { currencyLabel, formatAmount, fromPiastres } from '@/lib/money';
import { useCartProducts } from '@/lib/use-cart-products';
import { CartLines, LinesSkeleton } from './cart-lines';
import { Money } from './money';

export function CartView({ config }: { config: Pick<ShopConfig, 'freeDeliveryFromEgp'> }) {
  const t = useTranslations('cart');
  const locale = useLocale() as Locale;
  const { lines, priced, subtotal, soldOut, loading, failed, refresh } = useCartProducts();
  const gap = freeDeliveryGap(config, subtotal);

  if (!loading && lines.length === 0) {
    return (
      <div className="card mt-4 flex flex-col items-start gap-4">
        <p className="lead flex items-center gap-2">
          <Icon name="cart" /> {t('empty')}
        </p>
        <Link href="/products" className="btn btn-red">
          {t('emptyCta')}
        </Link>
      </div>
    );
  }
  return (
    <div className="co cart-view">
      <div className="card">
        <div className="card-h">
          <Icon name="cart" />
          {t('lines', { count: lines.length })}
        </div>
        {failed ? (
          <div className="notice bad">
            <Icon name="warning" />
            <span className="flex-1">{t('loadFailed')}</span>
            <button type="button" className="copy" onClick={refresh}>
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
          {soldOut.length > 0 && (
            <p className="notice warn mt-3">
              <Icon name="warning" />
              {t('outOfStockBlock')}
            </p>
          )}
          {soldOut.length > 0 || loading || failed ? (
            <button type="button" className="btn btn-red place" disabled>
              {t('continue')}
            </button>
          ) : (
            <Link href="/checkout" className="btn btn-red place">
              {t('continue')}
              <Forward />
            </Link>
          )}
          <Link href="/products" className="btn btn-ghost mt-2.5 w-full">
            {t('keepShopping')}
          </Link>
        </div>
      </aside>
    </div>
  );
}
