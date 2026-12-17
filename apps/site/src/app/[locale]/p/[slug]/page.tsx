import type { ShopConfig, ShopProduct } from '@sf/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { BuyBox } from '@/components/shop/buy-box';
import { Gallery } from '@/components/shop/gallery';
import { Money } from '@/components/shop/money';
import { artKind, artViews } from '@/components/shop/product-art';
import { StockBand } from '@/components/shop/stock-band';
import { Forward, Icon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { api, CATALOGUE_REVALIDATE, isNotFound } from '@/lib/api';
import { formatAmount, toPiastres } from '@/lib/money';
import { pick, productName, siteUrl, whatsappLink } from '@/lib/localise';
import { alternates } from '@/lib/seo';

export const revalidate = 120;

type Props = { params: Promise<{ locale: Locale; slug: string }> };

async function load(slug: string): Promise<ShopProduct | null> {
  try {
    return await api.product(decodeURIComponent(slug), { revalidate: CATALOGUE_REVALIDATE });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const p = await load(slug).catch(() => null);
  if (!p) return {};
  const name = productName(locale, p);
  const description = pick(locale, p.description ?? '', p.descriptionAr) || undefined;
  return {
    title: name,
    description,
    alternates: alternates(locale, `/p/${p.slug}`),
    openGraph: { title: name, description, images: p.images.slice(0, 1) },
  };
}

function jsonLd(p: ShopProduct, locale: Locale) {
  const availability = { IN_STOCK: 'InStock', LOW_STOCK: 'LimitedAvailability', OUT_OF_STOCK: 'OutOfStock' }[p.stockBand];
  const url = `${siteUrl()}/${locale}/p/${p.slug}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: productName(locale, p),
    sku: p.sku,
    description: pick(locale, p.description ?? '', p.descriptionAr) || undefined,
    image: p.images.length ? p.images : undefined,
    category: p.category ? pick(locale, p.category.name, p.category.nameAr) : undefined,
    brand: { '@type': 'Brand', name: 'S&F' },
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'EGP',
      price: p.priceEgp,
      availability: `https://schema.org/${availability}`,
      itemCondition: 'https://schema.org/NewCondition',
    },
  };
}

function minFee(config: ShopConfig): string | null {
  if (config.deliveryFees.length === 0) return null;
  return config.deliveryFees.reduce((m, f) => (toPiastres(f.feeEgp) < toPiastres(m) ? f.feeEgp : m), config.deliveryFees[0]!.feeEgp);
}

export default async function ProductPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const [p, config] = await Promise.all([load(slug), api.config({ revalidate: 60 })]);
  if (!p) notFound();
  const t = await getTranslations();
  const name = productName(locale, p);
  const desc = pick(locale, p.description ?? '', p.descriptionAr);
  const [lead, ...rest] = desc.split('\n');
  const soldOut = p.stockBand === 'OUT_OF_STOCK';
  const kind = artKind(p);
  const wa = whatsappLink(config.whatsappNumber, t('product.waMessage', { name, url: `${siteUrl()}/${locale}/p/${p.slug}` }));
  const fee = minFee(config);
  const methods = (config.instapay ? 1 : 0) + (config.codEnabled ? 1 : 0);
  const tag = pick(locale, p.badgeEn ?? '', p.badgeAr) || null;
  const bandClass = { IN_STOCK: 's-in', LOW_STOCK: 's-few', OUT_OF_STOCK: 's-out' }[p.stockBand];

  return (
    <div className="wrap">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(p, locale)).replace(/</g, '\\u003c') }} />
      <nav className="crumbs" aria-label={t('nav.breadcrumbs')}>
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
      <div className="pdp">
        <Gallery name={name} images={p.images} views={artViews(kind)} tag={tag} />
        <div className="pdp-info">
          <h1 className="disp p-name">{name}</h1>
          {lead ? <p className="p-sub">{lead}</p> : null}
          <div className="p-price">
            <div>
              <Money amount={p.priceEgp} />
              <p className="p-note">{t('product.priceNote')}</p>
            </div>
            <StockBand band={p.stockBand} />
          </div>
          <BuyBox product={{ id: p.id, slug: p.slug }} soldOut={soldOut} />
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
          <div className="gauges">
            <div className="gg">
              <div className={`bars ${bandClass}`} aria-hidden="true">
                {Array.from({ length: 12 }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
              <div className="val text-[22px]!">
                <StockBand band={p.stockBand} lamps={false} className="text-base" />
              </div>
              <div className="lbl">{t('product.gaugeStock')}</div>
            </div>
            {fee && (
              <div className="gg">
                <svg className="arc" viewBox="0 0 64 40" aria-hidden="true">
                  <path className="bg" d="M6 36 A26 26 0 0 1 58 36" fill="none" strokeWidth="6" strokeLinecap="round" />
                  <path className="fg" d="M6 36 A26 26 0 0 1 58 36" fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray="30 100" />
                </svg>
                <div className="val">
                  <bdi className="num">{formatAmount(fee).replace(/\.00$/, '')}</bdi>
                  <small>{locale === 'ar' ? 'ج.م' : 'EGP'}</small>
                </div>
                <div className="lbl">{t('product.gaugeDelivery')}</div>
              </div>
            )}
            <div className="gg">
              <div className="pips" aria-hidden="true">
                {config.instapay && <Icon name="phone" />}
                {config.codEnabled && <Icon name="cash" />}
              </div>
              <div className="val">
                <bdi className="num">{methods}</bdi>
              </div>
              <div className="lbl">{t('product.gaugePay')}</div>
            </div>
            <div className="gg">
              <div className="pips" aria-hidden="true">
                <Icon name="clock" />
              </div>
              <div className="val">
                <bdi className="num">{config.holdMinutes}</bdi>
                <small>{t('product.minutesUnit')}</small>
              </div>
              <div className="lbl">{t('product.gaugePayTime')}</div>
            </div>
          </div>
          {rest.length > 0 && <p className="p-desc">{rest.join('\n').trim()}</p>}
        </div>
      </div>
    </div>
  );
}
