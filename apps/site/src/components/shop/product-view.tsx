import { ProductDetails } from '@/components/shop/product-details';
import { productSpecs } from '@/lib/product-specs';
import { SHOP_DELIVERY_DAYS } from '@sf/shared';
import type { ShopConfig, ShopProductDraft, ShopStockBand } from '@sf/shared';
import { BuyBox } from '@/components/shop/buy-box';
import { Gallery } from '@/components/shop/gallery';
import { Money } from '@/components/shop/money';
import { StockBand } from '@/components/shop/stock-band';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { deliveryGroups } from '@/lib/delivery-groups';
import { pick, productName, siteUrl, whatsappLink } from '@/lib/localise';
import { fromPiastres } from '@/lib/money';

import { useLocale, useTranslations } from 'next-intl';

export type ProductViewData = ShopProductDraft & { stockBand?: ShopStockBand };

export function ProductView({ product: p, config, preview = false }: {
  product: ProductViewData;
  preview?: boolean;
  config: Pick<ShopConfig, 'whatsappNumber' | 'deliveryFees' | 'freeDeliveryFromEgp' | 'codEnabled'>;
}) {
  const locale = useLocale() as Locale;
  const t = useTranslations();
  const name = productName(locale, p);
  const desc = pick(locale, p.description ?? '', p.descriptionAr);
  const [lead] = desc.split('\n');
  const highlights = productSpecs(p.content, locale).slice(0, 3);
  const facts = highlights.length > 0 && (
    <dl className="product-facts">
      {highlights.map(({label, value}, index) => (
        <div key={index}><dt><bdi>{label}</bdi></dt><dd><bdi>{value}</bdi></dd></div>
      ))}
    </dl>
  );
  const soldOut = p.stockBand === 'OUT_OF_STOCK';
  const wa = whatsappLink(config.whatsappNumber, t('product.waMessage', { name, url: `${siteUrl()}/${locale}/p/${p.slug}` }));
  const [cheapest] = deliveryGroups(config.deliveryFees);
  const tag = pick(locale, p.badgeEn ?? '', p.badgeAr) || null;
  return (
    <div className="wrap">
      <nav className="crumbs only-desk" aria-label={t('nav.breadcrumbs')}>
        <Link href="/">{t('product.home')}</Link>
        <Forward />
        {p.category ? (
          <>
            <Link href={`/c/${p.category.slug}`}>{pick(locale, p.category.name, p.category.nameAr)}</Link>
            <Forward />
          </>
        ) : null}
        <span aria-current="page">{name}</span>
      </nav>
      <div className="pdp performance-product">
        <div className="pdp-first">
          <div className="only-ph perf-panel">
            <div className="perf-label">{p.category ? pick(locale, p.category.name, p.category.nameAr) : p.sku}</div>
            <h1 className="disp"><bdi>{name}</bdi></h1>
            {p.stockBand && <StockBand band={p.stockBand} />}
            {facts}
          </div>
          <Gallery name={name} images={p.images} tag={tag} />
        </div>
        <div className="pdp-info">
          <h1 className="disp p-name only-desk">{name}</h1>
          {lead ? <p className="p-sub only-desk">{lead}</p> : null}
          {facts && <div className="only-desk">{facts}</div>}
          <div className="p-price">
            <div>
              <small className="only-ph">{t('performance.unit')}</small>
              {p.priceEgp && <Money amount={p.priceEgp} />}
              <p className="p-note">{t('product.priceNote')}</p>
            </div>
            {p.stockBand && <StockBand band={p.stockBand} />}
          </div>
          {p.priceEgp && p.stockBand && <BuyBox preview={preview} key={p.id} price={p.priceEgp} product={{ id: p.id, slug: p.slug }} soldOut={soldOut} />}
          <ul className="promises">
            {config.codEnabled && <li><Icon name="cash" />{t('product.promiseCash')}</li>}
            <li><Icon name="truck" /><span>{cheapest && <>{t.rich('product.promiseFrom', { amount: () => <Money amount={fromPiastres(cheapest.piastres)} /> })} </>}{t('product.promiseDays', { min: SHOP_DELIVERY_DAYS.cairo.min, max: SHOP_DELIVERY_DAYS.cairo.max, min2: SHOP_DELIVERY_DAYS.elsewhere.min, max2: SHOP_DELIVERY_DAYS.elsewhere.max })}</span></li>
            {config.freeDeliveryFromEgp !== null && <li><Icon name="seal" /><span>{t.rich('product.promiseFree', { amount: () => <Money amount={config.freeDeliveryFromEgp!} /> })}</span></li>}
            <li><Icon name="shield" /><Link href="/delivery-returns">{t('product.promiseWarranty')}</Link></li>
          </ul>
          {wa && (
            <a className="wa-q" href={wa} target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" />
              <div>
                <b>{t('product.waTitle', { name })}</b>
                <span>{t('product.waBody')}</span>
              </div>
              <span className="go">
                <Forward />
              </span>
            </a>
          )}
        </div>
      </div>
      <ProductDetails key={p.slug} description={desc} content={p.content} sku={p.sku} fees={config.deliveryFees} freeFrom={config.freeDeliveryFromEgp} />
    </div>
  );
}
