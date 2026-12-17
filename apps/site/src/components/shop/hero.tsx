import type { ShopProduct } from '@sf/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import type { CSSProperties } from 'react';
import { Suspense } from 'react';
import { SearchBox } from '@/components/layout/header-search';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { pick, productName } from '@/lib/localise';
import { AddToCartButton } from './add-to-cart';
import { HeroMotion } from './hero-motion';
import { Money } from './money';
import { ProductVisual } from './product-visual';
import { StockBand } from './stock-band';
import { Tach } from './tach';

const STREAKS = [-170, -150, -128, -100, -62, -35, -14, 12, 30, 152, 168, 190, 205];

/** The featured product's code, big and hollow behind the dash ("Q58"). */
function ghostText(p: ShopProduct): string {
  const m = /\b([A-Z]{1,3}\d{1,3})\b/.exec(`${p.name} ${p.sku}`);
  return m ? m[1]! : 'S&F';
}

/**
 * The dashboard at night: sky, road grid, speed streaks, ghost code, and the
 * featured product in the rev counter with its price where the speed reads.
 */
export async function Hero({ product, title, lead, governorates }: { product: ShopProduct | null; title: string; lead: string; governorates: number }) {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const name = product ? productName(locale, product) : '';
  return (
    <section className="hero-band relative overflow-hidden" aria-labelledby="hero-title">
      <HeroMotion>
        <div className="h-sky" aria-hidden="true" />
        <div className="h-road" aria-hidden="true">
          <i />
        </div>
        <div className="h-streaks" aria-hidden="true">
          {STREAKS.map((a, i) => (
            <span key={a} style={{ transform: `rotate(${a}deg)`, '--d': `${1.4 + (i % 4) * 0.35}s`, '--dl': `-${(i * 0.37).toFixed(2)}s` } as CSSProperties} />
          ))}
        </div>
        {product && (
          <div className="h-ghost" aria-hidden="true">
            {ghostText(product)}
          </div>
        )}
        <div className="h-txt">
          <h1 id="hero-title" className="disp">
            {title}
          </h1>
          <p>{lead}</p>
        </div>
        {product && (
          <div className="h-dash" data-dash>
            <Tach rest={3.4} unit={t('home.tachUnit')} />
            <div className="h-art">
              <ProductVisual product={product} label={name} sizes="(min-width: 900px) 320px, 180px" priority />
            </div>
            <div className="h-read">
              <span className="nm">{name}</span>
              <Money amount={product.priceEgp} />
              <br />
              <StockBand band={product.stockBand} />
            </div>
            <div className="callout c1" aria-hidden="true">
              <b>{t('home.calloutDelivery', { count: governorates })}</b>
              {t('home.calloutDeliverySub')}
            </div>
            <div className="callout c2" aria-hidden="true">
              <b>{t('home.calloutOriginal')}</b>
              {t('home.calloutOriginalSub')}
            </div>
          </div>
        )}
        {product && (
          <div className="h-buy">
            <AddToCartButton product={product} soldOut={product.stockBand === 'OUT_OF_STOCK'} variant="hero" />
            <Link href={`/p/${product.slug}`} className="btn btn-ghost">
              {t('common.viewDetails')}
            </Link>
          </div>
        )}
        <Suspense fallback={null}>
          <SearchBox variant="hero" />
        </Suspense>
        <span className="sr-only">{product ? t('home.featuredLabel', { name: pick(locale, product.name, product.nameAr) }) : ''}</span>
      </HeroMotion>
    </section>
  );
}
