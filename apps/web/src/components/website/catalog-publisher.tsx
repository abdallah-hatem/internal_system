'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { PAGE_SIZE } from '@/components/ui/pagination';
import { Link } from '@/i18n/navigation';
import { AuthedImage } from '@/components/ui/authed-image';
import { ExternalProductImage, firstGalleryPhoto, ProductEmptyImage } from '../products/product-image';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChoices, FilterGroup, ListToolbar } from '@/components/ui/list-toolbar';
import { NoMatch } from '@/components/ui/no-match';
import { toast } from '@/components/ui/toast';
import { Check, Loader2, Edit, Globe, Star, X } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { localName } from '@/lib/localized-name';
import { formatNumber } from '@/lib/numbers';
import { cn } from '@/lib/utils';
import { CMS_INPUT, SwitchTrack } from './cms-field';
import { KeepBack } from './keep-back';
import { Offer, type OfferPrices } from './offer';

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

/** The API's rule for an address (SLUG_INVALID): lowercase words joined by single hyphens, at most 80. */
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const validSlug = (s: string) => SLUG_RE.test(s) && s.length <= 80;

type Change = Partial<Pick<CmsProduct, 'publishedOnWebsite' | 'websiteFeatured' | 'slug' | 'websiteKeepBack'>>;

const STOCK_TONE: Record<CmsProduct['stockBand'], string> = {
  IN_STOCK: 'bg-success/15 text-success',
  LOW_STOCK: 'bg-warning/15 text-warning',
  OUT_OF_STOCK: 'bg-destructive/12 text-destructive',
};

function StockPill({ band }: { band: CmsProduct['stockBand'] }) {
  const t = useTranslations('website');
  return (
    <span className={cn('inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold', STOCK_TONE[band])}>
      {t(`stock.${band}`)}
    </span>
  );
}

/** One product's shop address, saved on its own; only while the product is hidden. */
function SlugEditor({
  product,
  pending,
  onSave,
}: {
  product: CmsProduct;
  pending: boolean;
  onSave: (slug: string) => void;
}) {
  const t = useTranslations('website.catalog');
  const [value, setValue] = useState(product.slug ?? '');
  const locale = useLocale();
  const name = localName(product, locale);
  const [editing, setEditing] = useState(false);
  const cancel = t('cancelAddress');
  const close = () => {
    setValue(product.slug ?? '');
    setEditing(false);
  };
  // In the store it stays as it is (SLUG_LOCKED): links people shared and Google both know it.
  if (product.publishedOnWebsite && product.slug) return (
    <p className="flex min-h-10 w-full items-center gap-2 rounded-lg bg-muted/60 px-3 text-xs text-muted-foreground">
      <Globe className="size-4 shrink-0" />
      <span className="flex-1 truncate text-start font-mono" dir="ltr" title={product.slug}>{`/p/${product.slug}`}</span>
    </p>
  );
  if (!editing) return (
    <button
      type="button"
      aria-label={t('slugFor', { name })}
      title={product.slug || t('slug')}
      onClick={() => setEditing(true)}
      className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg bg-muted/60 px-3 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <Globe className="size-4 shrink-0" />
      <span className="flex-1 truncate text-start font-mono" dir="ltr">{product.slug ? `/p/${product.slug}` : t('slug')}</span>
      <Edit className="size-4 shrink-0" />
    </button>
  );
  const cleaned = value.trim().toLowerCase();
  const changed = cleaned !== (product.slug ?? '');
  const invalid = cleaned !== '' && !validSlug(cleaned);
  return (
    <form
      noValidate
      onKeyDown={(e) => { if (e.key === 'Escape' && !pending) close(); }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending && changed && !invalid && cleaned) onSave(cleaned);
      }}
      className="flex min-w-0 items-start gap-1.5"
    >
      <div className="min-w-0 flex-1">
        <input
          autoFocus
          disabled={pending}
          value={value}
          dir="ltr"
          onChange={(e) => setValue(e.target.value)}
          aria-label={t('slugFor', { name })}
          aria-invalid={invalid || undefined}
          placeholder={t('slugPlaceholder')}
          className={cn(CMS_INPUT, 'py-1.5 font-mono text-xs md:text-xs')}
        />
        {invalid && <p className="mt-1 text-xs text-destructive">{t('slugInvalid')}</p>}
      </div>
      <button type="button" aria-label={cancel} disabled={pending} onClick={close} className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-muted">
        <X className="size-4" />
      </button>
      <button
        type="submit"
        disabled={!changed || invalid || !cleaned || pending}
        aria-label={t('slugSave')}
        title={t('slugSave')}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
      </button>
    </form>
  );
}

/**
 * Which products the shop shows (Website → Products): published, featured,
 * and each one's address. The wholesale price columns of the B2B site are gone
 * from here (§24: the shop sells at the retail price); their values are sent
 * back as they were, so nothing about them changes by saving.
 */
export function CatalogPublisher() {
  const t = useTranslations('website');
  const [search, setSearch] = useState('');
  const [published, setPublished] = useState<'all' | 'true' | 'false'>('all');
  const [featured, setFeatured] = useState<'all' | 'true' | 'false'>('all');
  const [stock, setStock] = useState<'all' | CmsProduct['stockBand']>('all');

  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), search.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [search]);

  const products = useQuery({
    queryKey: ['website', 'products', term, published, featured, stock],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (term) params.search = term;
      if (published !== 'all') params.published = published;
      if (featured !== 'all') params.featured = featured;
      if (stock !== 'all') params.stock = stock;
      return (await api.get('/website/products', { params })).data.data as CmsProduct[];
    },
  });

  const rows = products.data ?? [];
  const activeFilters = [published, featured, stock].filter((f) => f !== 'all').length;
  const clearFilters = () => {
    setPublished('all');
    setFeatured('all');
    setStock('all');
  };
  const clear = () => {
    setSearch('');
    clearFilters();
  };
  const empty =
    search.trim() || activeFilters ? (
      <NoMatch
        filtered={activeFilters > 0}
        onClear={clear}
      />
    ) : (
      <EmptyState title={t('catalog.noProducts')} />
    );
  return (
    <div className="space-y-4">
      <ListToolbar
        search={{ value: search, onChange: setSearch, placeholder: t('catalog.search') }}
        total={products.data?.length}
        busy={products.isFetching && !products.data}
        activeFilters={activeFilters}
        onClear={search.trim() || activeFilters ? clear : undefined}
        onClearFilters={activeFilters ? clearFilters : undefined}
        filters={
          <>
            <FilterGroup label={t('catalog.filter')}>
              <FilterChoices
                label={t('catalog.filter')}
                testId="cms-published-filter"
                value={published}
                onChange={setPublished}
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
                value={featured}
                onChange={setFeatured}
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
                value={stock}
                onChange={setStock}
                options={[
                  { value: 'all', label: t('catalog.all') },
                  { value: 'IN_STOCK', label: t('stock.IN_STOCK') },
                  { value: 'LOW_STOCK', label: t('stock.LOW_STOCK') },
                  { value: 'OUT_OF_STOCK', label: t('stock.OUT_OF_STOCK') },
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
                  <div className="flex gap-3 p-4">
                    <Skeleton className="size-24 shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <SkeletonText size="xs" className="w-2/3" />
                      <SkeletonText size="base" className="w-4/5" />
                      <SkeletonText size="xs" className="w-1/2" />
                      <Skeleton className="mt-2 h-5 w-20 rounded-full" />
                    </div>
                  </div>
                  <div className="mx-4 mb-4"><Skeleton className="h-10 rounded-lg" /></div>
                  <div className="flex justify-between border-t border-border px-4 py-4">
                    <Skeleton className="h-5 w-24" /><Skeleton className="h-5 w-20" />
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
            {rows.map((p) => <Listing key={p.id} p={p} />)}
          </div>
        ) : (
          <div className="rounded-[10px] border border-border bg-card p-5">{empty}</div>
        )}
      </div>
    </div>
  );
}

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-4';
// Every card of a row is as tall as the tallest, its switch and star level with the others' (owner 2026-12-27).
const CARD = 'flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-border bg-card shadow-sm';

function Listing({ p }: { p: CmsProduct }) {
  const t = useTranslations('website');
  const locale = useLocale();
  const name = localName(p, locale);
  const category = locale === 'ar' && p.categoryNameAr ? p.categoryNameAr : p.categoryName;
  const gallery = firstGalleryPhoto(p.websiteGalleryUrls);
  const empty = <ProductEmptyImage />;
  const qc = useQueryClient();
  const apiError = useApiError();
  const update = useMutation({
    mutationFn: async ({ p, change }: { p: CmsProduct; change: Change }) =>
      (
        await api.put(`/website/products/${p.id}`, {
          publishedOnWebsite: p.publishedOnWebsite,
          websiteFeatured: p.websiteFeatured,
          websiteSortOrder: p.websiteSortOrder,
          websiteBadgeEn: p.websiteBadgeEn,
          websiteBadgeAr: p.websiteBadgeAr,
          websitePriceVisibility: p.websitePriceVisibility,
          websiteGalleryUrls: p.websiteGalleryUrls,
          ...change,
        })
      ).data.data,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['website', 'products'] }),
        // Publishing brings its category onto the shop, or takes it off.
        qc.invalidateQueries({ queryKey: ['website', 'categories'] }),
      ]);
      toast.success(t('catalog.saved'));
    },
    onError: (err) => toast.error(apiError(err, t('site.saveFailed'))),
  });

  const offer = useMutation({
    mutationFn: async (prices: OfferPrices) => (await api.put(`/website/products/${p.id}/offer`, prices)).data.data,
    onSuccess: async () => {
      // Its price changed, everywhere the office shows one.
      await Promise.all(['website', 'products', 'product'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
      toast.success(t('catalog.saved'));
    },
    onError: (err) => toast.error(apiError(err, t('site.saveFailed'))),
  });
  const pending = update.isPending || offer.isPending;
  const change = (fields: Change) => update.mutate({ p, change: fields });
  return (
    <article data-testid="cms-product-card" className={CARD} aria-busy={pending}>
      <Link
        href={`/products/${p.id}/edit?from=website`}
        aria-label={t('catalog.editProduct', { name })}
        className="group flex items-start gap-3 p-4 hover:bg-muted/30"
      >
        <div className="size-24 shrink-0 overflow-hidden rounded-lg border border-border bg-background [&_img]:object-contain">
          {p.primaryImageKey ? (
            <AuthedImage objectKey={p.primaryImageKey} alt="" className="size-full object-contain" fallback={empty} />
          ) : gallery ? <ExternalProductImage src={gallery} alt="" fallback={empty} /> : empty}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <LatinText className="font-mono">{p.sku}</LatinText>
            <Edit className="size-4 group-hover:text-primary" />
          </div>
          <h3 title={name} className="mt-1 line-clamp-2 min-h-10 text-base font-bold leading-5 text-card-foreground group-hover:text-primary [overflow-wrap:anywhere]">{name}</h3>
          <div className="mt-2 flex items-center gap-2">
            <StockPill band={p.stockBand} />
            {/* What is on the shelf, units kept for merchants too: the box below says how many the store may sell. */}
            <bdi data-testid="cms-units" className="shrink-0 text-xs font-bold tabular-nums text-foreground">
              {t('catalog.units', { n: formatNumber(p.onShelf) })}
            </bdi>
            {category && <span className="truncate text-xs text-muted-foreground" title={category}>{category}</span>}
          </div>
        </div>
      </Link>
      <div className="mx-4 mb-4 space-y-2">
        <SlugEditor key={p.slug ?? ''} product={p} pending={pending} onSave={(slug) => change({ slug })} />
        <Offer
          key={`${p.oldPriceEgp}/${p.storePriceEgp}`}
          name={name} price={p.storePriceEgp} old={p.oldPriceEgp} live={p.onOffer}
          pending={pending} onSave={(prices) => offer.mutate(prices)}
        />
        <KeepBack
          key={p.websiteKeepBack}
          name={name} kept={p.websiteKeepBack} onShelf={p.onShelf} canSell={p.storeCanSell}
          pending={pending} onSave={(websiteKeepBack) => change({ websiteKeepBack })}
        />
      </div>
      {p.publishedOnWebsite && !p.inShop && (
        <p data-testid="cms-needs-price" className="mx-4 mb-4 text-xs font-semibold text-warning">{t('catalog.needsPrice')}</p>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 border-t border-border px-4 py-1">
        <button
          type="button" role="switch" aria-checked={p.publishedOnWebsite}
          aria-label={t('catalog.publishOne', { name })} disabled={pending}
          onClick={() => change({ publishedOnWebsite: !p.publishedOnWebsite })}
          className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold disabled:cursor-wait"
        >
          <SwitchTrack on={p.publishedOnWebsite} />
          {t(p.publishedOnWebsite ? 'catalog.published' : 'catalog.hidden')}
        </button>
        <button
          type="button" aria-pressed={p.websiteFeatured} disabled={pending}
          aria-label={t('catalog.featureOne', { name })}
          onClick={() => change({ websiteFeatured: !p.websiteFeatured })}
          className="flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground disabled:cursor-wait aria-pressed:text-warning"
        >
          <Star className={cn('size-5', p.websiteFeatured && '[&_path]:opacity-100')} />
          {t('catalog.feature')}
        </button>
      </div>
    </article>
  );
}
