import type { ShopProduct } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import type { Locale } from '@/i18n/routing';
import { currencyLabel } from '@/lib/money';
import { offerOf, plainAmount } from '@/lib/offer';
import { Money } from './money';

type Priced = Pick<ShopProduct, 'priceEgp' | 'oldPriceEgp'>;

/** The price before the offer, crossed out, and said as such to a screen reader. */
export function OldPrice({ amount }: { amount: string }) {
  const t = useTranslations('offer');
  return (
    <s className="was">
      <span className="sr-only">{t('was')} </span>
      <bdi dir="ltr">{plainAmount(amount)}</bdi>
    </s>
  );
}

/** "−19%": on the picture's corner on a desktop, on the card's own corner on a phone, never over a phone's small picture (owner 2026-12-27). */
export function OfferTag({ product }: { product: Priced }) {
  const offer = offerOf(product);
  if (!offer?.percent) return null;
  // The direction is on the figure alone: on the tag it would swap the card's corner in Arabic.
  return <span className="offer-tag"><bdi dir="ltr">{`−${offer.percent}%`}</bdi></span>;
}

/** A product's price, with the old one beside it while it is on offer. `full` adds what is saved. */
export function Price({ product, full = false }: { product: Priced; full?: boolean }) {
  const t = useTranslations('offer');
  const locale = useLocale() as Locale;
  const offer = offerOf(product);
  return (
    <div className={offer ? 'price on-offer' : 'price'}>
      <Money amount={product.priceEgp} />
      {offer && <OldPrice amount={offer.old} />}
      {offer && full && (
        <span className="save">
          <OfferTag product={product} />
          {t('save', { amount: `${plainAmount(offer.saved)} ${currencyLabel(locale)}` })}
        </span>
      )}
    </div>
  );
}
