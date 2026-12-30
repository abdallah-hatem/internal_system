'use client';

import { PhoneCluster, PhoneSheet } from '@/components/layout/phone-cluster';
import { ExternalProductImage, firstGalleryPhoto, ProductEmptyImage } from '@/components/products/product-image';
import { NoMatch } from '@/components/ui/no-match';
import { FilterPicker } from '@/components/ui/select';
import { Money } from '@/components/ui/money';
import { AuthedImage } from '@/components/ui/authed-image';
import { Link } from '@/i18n/navigation';

import { useTranslations } from 'next-intl';
import { ProductsSummary } from '@/components/summary/tab-summaries';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useParams, useSearchParams } from 'next/navigation';
import { Pagination } from '@/components/ui/pagination';
import { useServerList } from '@/lib/server-list';
import { Plus, Edit } from '@/components/ui/icons';

import { namedOption } from '@/components/entities/entity-forms';
import { EmptyState } from '@/components/ui/empty-state';
import { useCan, useDrawnRole } from '@/lib/can';
import { localName, otherName } from '@/lib/localized-name';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useNumberFormat } from '@/lib/numbers';
import { FilterChoices, FilterGroup, ListToolbar, listSort } from '@/components/ui/list-toolbar';
import { listPriceOf, type ListPrice, type ListPrices } from '@/lib/list-price';
import { AverageCostLine, type AverageCost } from '@/components/products/average-cost';
import { ComingLine, type ComingFirst } from '@/components/products/coming-orders';
import { DefaultPriceTag } from '@/components/products/default-price-hint';

/** The status filter: Active by default (§3, 2026-10-14). */
const STATUS_FILTERS = ['ACTIVE', 'INACTIVE', 'ALL'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];
/** The stock filter: all by default; `in`/`out` are the API's own values (owner 2026-12-01). */
const STOCK_FILTERS = ['all', 'in', 'out'] as const;

// ─── Types ────────────────────────────────────────────────────────────
interface ProductRaw {
  id: string;
  sku: string;
  name: string;
  nameAr?: string | null;
  descriptionAr?: string | null;
  category?: { name: string; nameAr?: string | null } | string | null;
  categoryId?: string;
  description?: string;
  barcode?: string;
  minStock?: number | string;
  onHand?: number;
  status?: string;
  listPrices?: ListPrices | null;
  averageCost?: AverageCost | null;
  coming?: ComingFirst | null;
  primaryImageKey?: string | null;
  websiteGalleryUrls?: unknown;
}

interface Product {
  id: string;
  sku: string;
  name: string;
  nameAr?: string | null;
  displayName: string;
  secondaryName: string | null;
  descriptionAr?: string | null;
  categoryName: string;
  categoryLabel: string;
  categoryId?: string;
  description?: string;
  barcode?: string;
  minStock: number;
  onHand: number | null;
  status?: string;
  isActive: boolean;
  b2bPrice: ListPrice | null;
  b2cPrice: ListPrice | null;
  averageCost?: AverageCost | null;
  coming?: ComingFirst | null;
  primaryImageKey: string | null;
  websiteImageUrl: string | null;
}

// ─── Price inline helpers (Option C open single-line pricing) ─────────
function PrimaryPrice({ price }: { price: ListPrice | null }) {
  if (!price) return <span className="text-sm font-semibold text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <Money value={Number(price.amount)} currency={price.currency} className="text-base font-extrabold tracking-tight text-foreground" />
      <DefaultPriceTag price={price} />
    </span>
  );
}

function SecondaryPrice({ label, price }: { label: string; price: ListPrice | null }) {
  if (!price) return null;
  return (
    <span className="inline-flex items-baseline gap-1 text-xs font-semibold text-muted-foreground">
      <span>{label}:</span>
      <Money value={Number(price.amount)} currency={price.currency} className="font-bold text-foreground/80" />
      <DefaultPriceTag price={price} />
    </span>
  );
}

// ─── Status badge ─────────────────────────────────────────────────────
function StatusBadge({ active }: { active: boolean }) {
  const t = useTranslations('products');
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-sm ${
        active
          ? 'border border-success/30 bg-success/15 text-success'
          : 'border border-border bg-card/90 text-muted-foreground'
      }`}
    >
      {active ? t('active') : t('inactive')}
    </span>
  );
}

function ProductImageStage({ product }: { product: Product }) {
  const empty = <ProductEmptyImage />;

  return (
    <div className="relative aspect-[2/1] w-full overflow-hidden border-b border-border/70 bg-background">
      {product.primaryImageKey ? (
        <AuthedImage
          objectKey={product.primaryImageKey}
          alt={product.displayName}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          fallback={empty}
        />
      ) : product.websiteImageUrl ? (
        <ExternalProductImage src={product.websiteImageUrl} alt={product.displayName} fallback={empty} />
      ) : (
        empty
      )}
      {!product.isActive && (
        <div className="pointer-events-none absolute end-2.5 top-2.5">
          <StatusBadge active={false} />
        </div>
      )}
    </div>
  );
}

// ─── Skeletons ────────────────────────────────────────────────────────
/**
 * A product card that has not arrived, traced box for box from the card below
 * (TC-SKEL-02): the 2:1 image stage with its hairline, the eyebrow (11px
 * text, a 16.5px line), the name (15.5px, leading-snug), the price line under
 * its 4px, and the telemetry strip. It traces a card whose product has no
 * name in the other language; one that has grows by that line.
 */
function ProductCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="flex flex-col overflow-hidden rounded-[10px] border border-border border-s-4 border-s-muted bg-card"
    >
      <Skeleton className="aspect-[2/1] w-full rounded-none border-b border-border/70" />
      <div className="flex flex-1 flex-col gap-2 px-4 pb-3.5 pt-3.5">
        <div className="flex h-[16.5px] items-center justify-between gap-2">
          <Skeleton className="h-3 w-24 rounded" />
          <Skeleton className="h-3 w-16 rounded" />
        </div>
        <div className="flex items-center" style={{ height: 'calc(15.5px * 1.375)' }}>
          <Skeleton className="h-3.5 w-3/4 rounded" />
        </div>
        <div className="mt-1 flex h-6 items-center gap-3.5">
          <Skeleton className="h-4 w-24 rounded" />
          <Skeleton className="h-3 w-20 rounded" />
        </div>
        <SkeletonText size="xs" className="w-32" />
        <div>
          <SkeletonText className="w-40" />
          <SkeletonText size="xs" className="w-48" />
        </div>
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 bg-background px-4 py-2.5">
        <Skeleton className="h-4 w-20 rounded" />
        <Skeleton className="size-7 rounded-[6px]" />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function ProductsPage() {
  const t = useTranslations('products');
  const { formatNumber } = useNumberFormat();
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const may = {
    create: useCan('product.create'),
    edit: useCan('product.edit'),
  };
  const { locale } = useParams();

  const filters = useSearchParams().toString();
  const suffix = filters ? `?${filters}` : '';
  const createHref = `/products/new${suffix}`;

  const list = useServerList<ProductRaw>({
    queryKey: 'products',
    path: '/products',
    filters: {
      category: 'categoryId',
      status: { param: 'status', toApi: (v) => (v === 'ALL' ? '' : v === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE') },
      stock: { param: 'stock', toApi: (v) => (v === 'in' || v === 'out' ? v : '') },
    },
    defaults: { status: 'ACTIVE', stock: 'all' },
    fixed: { sort: 'oldest' },
    pageSize: 9,
  });
  const { rows: products, isLoading, reloading } = list;
  const byName = locale === 'ar' ? 'nameAr' : 'name';
  const role = useDrawnRole();
  const categoryFilter = list.get('category');
  const rawStatus = list.get('status');
  const statusFilter: StatusFilter = (STATUS_FILTERS as readonly string[]).includes(rawStatus)
    ? (rawStatus as StatusFilter)
    : 'ACTIVE';
  const rawStock = list.get('stock');
  const stockFilter = (STOCK_FILTERS as readonly string[]).includes(rawStock) ? rawStock : 'all';
  const cardFilters = Object.fromEntries(
    Object.entries(list.exportParams).filter(([name]) => name !== 'sort'),
  );

  const { data: categories = [] } = useQuery<{ id: string; name?: string; label?: string; nameAr?: string | null }[]>({
    queryKey: ['categories'],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? r.data),
  });

  const mapProduct = (raw: ProductRaw): Product => {
    return {
      id: raw.id,
      sku: raw.sku,
      name: raw.name,
      nameAr: raw.nameAr ?? null,
      displayName: localName(raw, String(locale)),
      secondaryName: otherName(raw, String(locale)),
      descriptionAr: raw.descriptionAr ?? null,
      categoryName: typeof raw.category === 'object' ? raw.category?.name ?? '' : raw.category ?? '',
      categoryLabel:
        typeof raw.category === 'object' ? localName(raw.category, String(locale)) : raw.category ?? '',
      categoryId: raw.categoryId,
      description: raw.description,
      barcode: raw.barcode,
      minStock: Number(raw.minStock ?? 0),
      onHand: raw.onHand == null ? null : Number(raw.onHand),
      status: raw.status,
      isActive: raw.status === 'ACTIVE',
      b2bPrice: listPriceOf(raw, 'B2B'),
      b2cPrice: listPriceOf(raw, 'B2C'),
      averageCost: raw.averageCost,
      coming: raw.coming,
      primaryImageKey: raw.primaryImageKey ?? null,
      websiteImageUrl: firstGalleryPhoto(raw.websiteGalleryUrls) ?? null,
    };
  };

  const productList: Product[] = products.map(mapProduct);
  const categoryList: { id: string; name: string; nameAr?: string | null }[] = Array.isArray(categories)
    ? categories.map((c) => ({ id: c.id, name: c.name ?? c.label ?? '', nameAr: c.nameAr ?? null }))
    : [];

  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={may.create ? { label: t('create'), href: createHref } : undefined}
      />
    ) : (
      <NoMatch
        filtered={!!categoryFilter || statusFilter !== 'ACTIVE' || stockFilter !== 'all'}
        onClear={list.clear}
      />
    );

  return (
    <div className="space-y-6">
      <PhoneCluster>
      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{t('title')}</h1>
        {may.create && (
          <Link
            href={createHref}
            data-testid="create-action"
            className="main-button inline-flex cursor-pointer justify-center items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('create')}
          </Link>
        )}
      </div>

      {/* Summary KPI cards */}
      <ProductsSummary filters={cardFilters} />
      </PhoneCluster>
      <PhoneSheet>
      <ListToolbar
        {...list.toolbar}
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        note={statusFilter === 'ALL' ? undefined : t(statusFilter === 'ACTIVE' ? 'active' : 'inactive')}
        filters={
          <>
            <FilterGroup label={tc('filterBy.category')} testId="products-category-filter">
              <FilterPicker
                kind="category"
                value={categoryFilter}
                onChange={(id) => list.set('category', id || null)}
                placeholder={tph('allCategories')}
                searchPlaceholder={tph('searchCategories')}
                options={categoryList.map((cat) => namedOption(cat, String(locale)))}
              />
            </FilterGroup>
            <FilterGroup label={tc('filterBy.status')}>
              <FilterChoices
                label={tc('filterBy.status')}
                testId="products-status-filter"
                value={statusFilter}
                onChange={(v) => list.set('status', v)}
                options={STATUS_FILTERS.map((key) => ({
                  value: key,
                  label: key === 'ACTIVE' ? t('active') : key === 'INACTIVE' ? t('inactive') : t('filterAll'),
                }))}
              />
            </FilterGroup>
            <FilterGroup label={tc('filterBy.stock')}>
              <FilterChoices
                label={tc('filterBy.stock')}
                testId="products-stock-filter"
                value={stockFilter as string}
                onChange={(v) => list.set('stock', v)}
                options={STOCK_FILTERS.map((key) => ({
                  value: key as string,
                  label: key === 'in' ? t('stockIn') : key === 'out' ? t('stockOut') : t('stockAll'),
                }))}
              />
            </FilterGroup>
          </>
        }
        sort={listSort(
          // A link sorted by the name in the other language still sorts by name.
          { ...list, sort: list.sort.startsWith('name') ? byName : list.sort },
          {
            oldest: tc('sorts.oldest'),
            newest: tc('sorts.newest'),
            [byName]: tc('sorts.name'),
            // An investor sees no stock, and the API tells him none (§8).
            ...(role === 'TEMP_INVESTOR' ? {} : { stock: tc('sorts.stock') }),
          },
        )}
      />

      {/* Loading */}
      {isLoading && (
        <>
          <LoadingStatus />
          <SkeletonGroup className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {repeat(list.pageSize, (i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </SkeletonGroup>
        </>
      )}

      {/* Product Cards Grid */}
      <div>
      {!isLoading &&
        (productList.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card">{emptyList}</div>
        ) : (
          <div
            data-testid="products-card-grid"
            aria-busy={reloading}
            className="grid grid-cols-1 gap-4  md:grid-cols-2 xl:grid-cols-3"
          >
            {productList.map((product) => {
              const lowStock =
                product.onHand != null &&
                ((product.minStock > 0 && product.onHand <= product.minStock) || product.onHand === 0);
              const railClass = !product.isActive
                ? 'border-s-muted-foreground/40'
                : lowStock
                  ? 'border-s-primary'
                  : 'border-s-success';

              return (
                <article
                  key={product.id}
                  data-testid="product-card"
                  className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-[10px] border border-border border-s-4 bg-card transition-colors hover:border-primary/45 ${railClass}`}
                >
                  <Link
                    href={`/products/${product.id}`}
                    aria-label={product.displayName}
                    className="absolute inset-0 z-10 rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                  <ProductImageStage product={product} />

                  <div className="flex flex-1 flex-col gap-2 px-4 pb-3.5 pt-3.5">
                    {/* Eyebrow: Category (crimson) + SKU (mono) */}
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="truncate text-[11px] font-extrabold uppercase tracking-wider text-primary"
                        title={product.categoryLabel || undefined}
                      >
                        {product.categoryLabel || '—'}
                      </span>
                      <span dir="ltr" className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">
                        {product.sku}
                      </span>
                    </div>

                    {/* Title + Secondary language name */}
                    <div>
                      <h3
                        data-testid="product-card-name"
                        className="text-[15.5px] font-extrabold leading-snug text-card-foreground transition-colors group-hover:text-primary"
                      >
                        {product.displayName}
                      </h3>
                      {product.secondaryName && (
                        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={product.secondaryName}>
                          <bdi>{product.secondaryName}</bdi>
                        </p>
                      )}
                    </div>

                    {/* Open single-line pricing */}
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-3.5 gap-y-1 tabular-nums">
                      <PrimaryPrice price={product.b2bPrice} />
                      <SecondaryPrice label={t('b2cPrice')} price={product.b2cPrice} />
                    </div>
                    <AverageCostLine cost={product.averageCost} />
                    {/* Two lines tall even with nothing on the way, as the loading card traces it. */}
                    <ComingLine coming={product.coming} className="min-h-9" />
                  </div>

                  {/* Bottom Telemetry Strip */}
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 bg-background px-4 py-2.5">
                    <div className="text-xs font-extrabold tabular-nums">
                      {product.onHand == null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span
                          data-testid="product-on-hand"
                          className={`inline-flex items-center gap-1.5 ${
                            lowStock ? 'text-destructive' : 'text-success'
                          }`}
                        >
                          <span
                            className={`size-2 rounded-full ${lowStock ? 'bg-destructive' : 'bg-success'}`}
                            aria-hidden="true"
                          />
                          {formatNumber(product.onHand, { maximumFractionDigits: 3 })} {t('inStock')}
                        </span>
                      )}
                    </div>

                    {may.edit && (
                      <Link
                        href={`/products/${product.id}/edit${suffix}`}
                        data-testid="edit-action"
                        className="relative z-20 inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] border border-border bg-card text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                        title={tc('edit')}
                      >
                        <Edit className="size-3.5" />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ))}
      </div>

      {/* Pagination */}
      {!isLoading && list.total > 0 && (
        <Pagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.setPage}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}
      </PhoneSheet>
    </div>
  );
}
