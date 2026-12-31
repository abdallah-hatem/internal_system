import type { ShopCategory, ShopConfig, ShopProduct } from '@sf/shared';
import { GUIDES } from '@/content/guides';
import type { Locale } from '@/i18n/routing';
import { pick, siteUrl } from './localise';
import { offerOf, plainAmount } from './offer';
import { cut } from './product-feed';
import { categoryNames, delivering, infoText, paying, productInFull, SHOP_NAME, trackText, type InfoPage, type SearchWords } from './search-text';

/**
 * /llms.txt: what the shop is and where its pages are, for an AI assistant that reads one plain file (llmstxt.org; owner
 * 2026-12-31, §24). Markdown: a title, what the shop is, then lists of links. Every word and figure is one the pages say.
 */
const TOLD = 300;

/** Text the office typed, on one line and unable to end the link it stands in. */
const plain = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[[\]]/g, '\\$&');

type Said = Pick<ShopConfig, 'instapay' | 'codEnabled' | 'codMaxTotalEgp' | 'deliveryFees' | 'ordersOpen'>;
export interface ShopRead { config: Said; categories: ShopCategory[]; products: ShopProduct[] }

export function llmsText(words: Record<Locale, SearchWords>, { config, categories, products }: ShopRead): string {
  const link = (locale: Locale, path: string, name: string, about: string) =>
    `- [${plain(name)}](${siteUrl()}/${locale}${path})${about ? `: ${plain(about)}` : ''}`;

  const inLanguage = (locale: Locale): string[] => {
    const t = words[locale];
    const names = categoryNames(locale, categories);
    const section = (heading: string, rows: string[]) => (rows.length ? ['', `## ${t(`llms.${heading}`)}`, '', ...rows] : []);
    const product = (p: ShopProduct) => {
      const { title, description } = productInFull(t, locale, p);
      const offer = offerOf(p);
      const price = plainAmount(p.priceEgp);
      return link(locale, `/p/${p.slug}`, title, [
        offer ? t('llms.offer', { price, old: plainAmount(offer.old) }) : t('llms.price', { price }),
        t(p.stockBand === 'OUT_OF_STOCK' ? 'llms.soldOut' : 'llms.inStock'),
        cut(description, TOLD),
      ].join(' '));
    };
    const page = (name: InfoPage) => {
      const { title, description } = infoText(t, name);
      return link(locale, `/${name}`, title, description);
    };
    return [
      `> ${plain(names.length ? t('homeLead', { list: names.join(locale === 'ar' ? '، ' : ', ') }) : t('homeLeadPlain'))}`,
      '',
      ...[t('imported'), delivering(t, config), paying(t, config), t('promise'), t('llms.fresh'), config.ordersOpen ? '' : t('llms.closed')]
        .filter(Boolean).map((s) => `- ${s}`),
      ...section('products', products.map(product)),
      ...section('categories', [
        link(locale, '/products', t('llms.allProducts'), ''),
        ...categories.filter((c) => c.productCount > 0).map((c) => link(locale, `/c/${c.slug}`, pick(locale, c.name, c.nameAr), '')),
      ]),
      ...section('guides', GUIDES.map((g) => link(locale, `/guides/${g.slug}`, g.title[locale], g.description[locale]))),
      ...section('pages', [
        page('about'), page('delivery-returns'), page('terms'), page('privacy'),
        link(locale, '/track', t('trackTitle'), trackText(t).description),
      ]),
    ];
  };
  return [`# ${SHOP_NAME}`, '', ...inLanguage('en'), '', '---', '', ...inLanguage('ar'), ''].join('\n');
}
