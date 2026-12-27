import type { ShopProduct } from '@sf/shared';
import { formatAmount, fromPiastres, toPiastres } from './money';

type Priced = Partial<Pick<ShopProduct, 'priceEgp' | 'oldPriceEgp'>>;

/** What an offer takes off, or null when the old price is not above the price: no saving is ever claimed that is not there. */
export function offerOf({ priceEgp, oldPriceEgp }: Priced) {
  const now = toPiastres(priceEgp ?? '0');
  const old = toPiastres(oldPriceEgp ?? '0');
  if (now <= 0 || old <= now) return null;
  return {
    old: oldPriceEgp!,
    saved: fromPiastres(old - now),
    // Rounded down, so it never says more than it is. 0 is not worth a tag.
    percent: Math.floor(((old - now) * 100) / old),
  };
}

/** "1,200", with its piastres only when it has some. */
export const plainAmount = (amount: string) => formatAmount(amount).replace(/\.00$/, '');
