'use client';

import { AverageCostLine, type AverageCost } from '../products/average-cost';
import { ComingLine, type ComingFirst } from '../products/coming-orders';
import { useLocale, useTranslations } from 'next-intl';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { PAGE_SIZE } from '@/components/ui/pagination';
import { Link } from '@/i18n/navigation';
import { AuthedImage } from '@/components/ui/authed-image';
import { ExternalProductImage, firstGalleryPhoto, ProductEmptyImage } from '../products/product-image';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChoices, FilterGroup, ListToolbar } from '@/components/ui/list-toolbar';
import { NoMatch } from '@/components/ui/no-match';
import { Star } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { oneOf, useListAddress } from '@/lib/list-address';
import { localName } from '@/lib/localized-name';
import { formatNumber } from '@/lib/numbers';
import { cn } from '@/lib/utils';

export interface CmsProduct {
  id: string;
  sku: string;
  /** The product's address on the shop (`/p/<slug>`), §24. */
  slug: string | null;
  name: string;
  nameAr: string | null;
  categoryName: string | null;
  categoryNameAr: string | null;
  publishedOnWebsite: boolean;
  /** The shop really lists it: published, with a retail price. */
  inShop: boolean;
  websiteFeatured: boolean;
  websiteSortOrder: number;
  /** Units the store never sells, kept for merchants (§24). */
  websiteKeepBack: number;
  /** The store's price, and the one before an offer (§24); `onOffer`: the store shows it crossed out. */
  storePriceEgp: string | null;
  oldPriceEgp: string | null;
  onOffer: boolean;
  averageCost?: AverageCost | null;
  coming?: ComingFirst | null;
  /** What a sale can draw now, and how much of it the store may sell. */
  onShelf: number;
  storeCanSell: number;
  websiteBadgeEn: string | null;
  websiteBadgeAr: string | null;
  /** B2B: whether the wholesale price shows. Hidden from the UI (§24, the shop shows its retail price); sent back unchanged. */
  websitePriceVisibility: 'INHERIT' | 'SHOW' | 'HIDE';
  websiteGalleryUrls: string[];
  primaryImageKey?: string | null;
  stockBand: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

const STOCK_TONE: Record<CmsProduct['stockBand'], string> = {
  IN_STOCK: 'bg-success/15 text-success',
  LOW_STOCK: 'bg-warning/15 text-warning',
  OUT_OF_STOCK: 'bg-destructive/12 text-destructive',
};

/** The stock filter's words in the address, and the tags each one asks for. */
type StockChoice = 'in-low' | 'in' | 'low' | 'out';
const STOCK_ASKED: Record<StockChoice, string> = {
  'in-low': 'IN_STOCK,LOW_STOCK',
  in: 'IN_STOCK',
  low: 'LOW_STOCK',
  out: 'OUT_OF_STOCK',
};

function StockPill({ band }: { band: CmsProduct['stockBand'] }) {
  const t = useTranslations('website');
  return (
    <span className={cn('inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold', STOCK_TONE[band])}>
      {t(`stock.${band}`)}
    </span>
  );
}

/**
 * Every product and how it stands in the online store (Website → Products), for reading only: its card opens the
 * product's details, where all of it is changed (owner 2026-12-29).
 */
export function CatalogPublisher() {
  const t = useTranslations('website');
  // In the address, as every list's (owner 2026-12-30): a refresh, and coming back from a product, keep them.
  const list = useListAddress({
    filters: {
      published: oneOf('published', ['true', 'false']),
      featured: oneOf('featured', ['true', 'false']),
      stock: { param: 'stock', toApi: (v) => STOCK_ASKED[v as StockChoice] ?? null },
    },
  });
  const chosen = (name: string) => list.get(name) || 'all';
  const choose = (name: string) => (value: string) => list.set(name, value === 'all' ? null : value);

  const products = useQuery({
    queryKey: ['website', 'products', list.sent],
    queryFn: async () => (await api.get('/website/products', { params: list.sent })).data.data as CmsProduct[],
    // The cards stay while the next answer comes. A tap sends the search still being typed, and a card taken away under
    // the finger loses that tap.
    placeholderData: keepPreviousData,
  });

  const rows = products.data ?? [];
  const empty =
    list.search.trim() || list.filtered ? (
      <NoMatch filtered={list.activeFilters > 0} onClear={list.clear} />
    ) : (
      <EmptyState title={t('catalog.noProducts')} />
    );
  return (
    <div className="space-y-4">
      <ListToolbar
        {...list.toolbar}
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('catalog.search') }}
        total={products.data?.length}
        busy={products.isLoading || products.isPlaceholderData}
        filters={
          <>
            <FilterGroup label={t('catalog.filter')}>
              <FilterChoices
                label={t('catalog.filter')}
                testId="cms-published-filter"
                value={chosen('published')}
                onChange={choose('published')}
                options={[
                  { value: 'all', label: t('catalog.all') },
                  { value: 'true', label: t('catalog.published') },
                  { value: 'false', label: t('catalog.hidden') },
                ]}
              />
            </FilterGroup>
            <FilterGroup label={t('catalog.feature')}>
              <FilterChoices
                label={t('catalog.feature')}
                testId="cms-featured-filter"
                value={chosen('featured')}
                onChange={choose('featured')}
                options={[
                  { value: 'all', label: t('catalog.all') },
                  { value: 'true', label: t('catalog.feature') },
                  { value: 'false', label: t('catalog.notFeatured') },
                ]}
              />
            </FilterGroup>
            <FilterGroup label={t('catalog.stock')}>
              <FilterChoices
                label={t('catalog.stock')}
                testId="cms-stock-filter"
                value={chosen('stock')}
                onChange={choose('stock')}
                options={[
                  { value: 'all', label: t('catalog.all') },
                  { value: 'in-low', label: t('catalog.inAndLowStock') },
                  { value: 'in', label: t('stock.IN_STOCK') },
                  { value: 'low', label: t('stock.LOW_STOCK') },
                  { value: 'out', label: t('stock.OUT_OF_STOCK') },
                ]}
              />
            </FilterGroup>
          </>
        }
      />


      <div data-testid="cms-product-cards">
        {products.isLoading ? (
          <>
            <LoadingStatus />
            <SkeletonGroup className={GRID} testId="catalog-cards-skeleton">
              {repeat(PAGE_SIZE, (i) => (
                <div key={i} className={CARD}>
                  <Skeleton className="h-40 shrink-0 rounded-none" />
                  <div className="min-w-0 flex-1 p-4 pt-7">
                    <SkeletonText size="base" className="w-4/5" />
                    <Skeleton className="mt-2 h-5 w-32 rounded-full" />
                    <Skeleton className="mt-6 h-5 w-full" />
                  </div>
                </div>
              ))}
            </SkeletonGroup>
          </>
        ) : products.isError ? (
          <div role="alert" className="rounded-lg border border-border bg-card p-6 text-center text-sm">
            {t('catalog.loadError')}
            <button className="ms-3 cursor-pointer font-bold text-primary" onClick={() => void products.refetch()}>{t('catalog.retry')}</button>
          </div>
        ) : rows.length ? (
          <div className={GRID}>
            {rows.map((p) => <Listing key={p.id} p={p} back={list.urlKey} />)}
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card p-5">{empty}</div>
        )}
      </div>
    </div>
  );
}

// Every card is as tall as the tallest, on every row (owner 2026-12-27: "need all same height").
const GRID = 'grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4';
const CARD = 'flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-border bg-card shadow-sm';

const figure = (amount: string) => formatNumber(Number(amount), { maximumFractionDigits: 2 });

/** Design D, picked 2026-12-29 (owner: "i dont like the side picture"): the photo on top, the price a tag hanging on its edge. */
function Listing({ p, back }: { p: CmsProduct; back: string }) {
  const t = useTranslations('website');
  const locale = useLocale();
  const name = localName(p, locale);
  const category = locale === 'ar' && p.categoryNameAr ? p.categoryNameAr : p.categoryName;
  const gallery = firstGalleryPhoto(p.websiteGalleryUrls);
  const empty = <ProductEmptyImage />;
  const place = !p.publishedOnWebsite ? 'hidden' : p.inShop ? 'inStore' : 'needsPrice';
  return (
    <Link
      // The filters go along, so leaving the product returns to this same list.
      href={`/products/${p.id}/edit?from=website${back && `&${back}`}`}
      aria-label={t('catalog.editProduct', { name })}
      data-testid="cms-product-card"
      className={cn(CARD, 'group transition-colors hover:border-muted-foreground')}
    >
      {/* White in the dark theme too: the photos are cut on white. */}
      <div className="relative h-40 shrink-0 border-b border-border" style={p.primaryImageKey || gallery ? { backgroundColor: 'white' } : undefined}>
        <div className="absolute inset-0 grid grid-rows-[100%] place-items-center overflow-hidden [&_img]:size-full [&_img]:object-contain [&_img]:p-2.5 [&_img]:pb-5">
          {p.primaryImageKey ? (
            <AuthedImage objectKey={p.primaryImageKey} alt="" className="size-full object-contain" fallback={empty} />
          ) : gallery ? <ExternalProductImage src={gallery} alt="" fallback={empty} /> : empty}
        </div>
        {p.websiteFeatured && (
          <span role="img" aria-label={t('catalog.feature')} title={t('catalog.feature')} className="absolute end-2.5 top-2.5 text-chip-warning">
            <Star className="size-5 [&_path]:opacity-100" />
          </span>
        )}
        {/* Half on the photo, half under it; dark in both themes. */}
        <p
          data-testid="cms-price"
          className={cn(
            'absolute start-3.5 top-full flex max-w-[calc(100%-1.75rem)] -translate-y-1/2 items-baseline gap-x-1.5 whitespace-nowrap rounded-lg px-3 py-1',
            p.storePriceEgp ? 'bg-toast text-night-text' : 'bg-warning text-card',
          )}
        >
          {p.storePriceEgp ? (
            <>
              <span className="text-xl font-extrabold leading-7 tabular-nums">
                {figure(p.storePriceEgp)} <span className="text-xs font-semibold opacity-75">EGP</span>
              </span>
              {p.onOffer && p.oldPriceEgp && (
                <>
                  <s className="text-sm tabular-nums opacity-75">{figure(p.oldPriceEgp)}</s>
                  <span className="text-xs font-bold text-toast-error">{t('catalog.offer')}</span>
                </>
              )}
            </>
          ) : (
            <span className="text-sm font-bold leading-7">{t('catalog.noPrice')}</span>
          )}
        </p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-4 pt-7">
        <h3 title={name} className="line-clamp-2 text-base font-bold leading-5 text-card-foreground group-hover:text-primary [overflow-wrap:anywhere]">{name}</h3>
        <div className="mt-1.5 flex items-center gap-2">
          <StockPill band={p.stockBand} />
          {/* What is on the shelf, units kept for merchants too: the line below says how many the store may sell. */}
          <bdi data-testid="cms-units" className="shrink-0 text-xs font-bold tabular-nums text-foreground">
            {t('catalog.units', { n: formatNumber(p.onShelf) })}
          </bdi>
        </div>
        {p.websiteKeepBack > 0 && (
          <p data-testid="cms-kept" className="mt-1.5 text-xs text-muted-foreground">
            {t('catalog.kept', { n: formatNumber(p.storeCanSell), kept: formatNumber(p.websiteKeepBack) })}
          </p>
        )}
        <ComingLine coming={p.coming} className="mt-2" />
        <AverageCostLine cost={p.averageCost} className="mt-1.5" />
        <div className="mt-auto pt-3">
          <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5 text-xs">
            <span data-testid="cms-place" className={cn('inline-flex shrink-0 items-center gap-1.5 font-bold', PLACE_TEXT[place])}>
              <span aria-hidden="true" className={cn('size-2.5 rounded-full', PLACE_DOT[place])} />
              {t(`catalog.${place}`)}
            </span>
            {category && <span className="truncate text-muted-foreground" title={category}>{category}</span>}
          </div>
        </div>
      </div>
    </Link>
  );
}

const PLACE_TEXT = { inStore: 'text-foreground', hidden: 'text-muted-foreground', needsPrice: 'text-warning' };
const PLACE_DOT = { inStore: 'bg-success', hidden: 'border-2 border-muted-foreground', needsPrice: 'bg-warning' };
