'use client';

import { NoMatch } from '@/components/ui/no-match';
import { Select } from '@/components/ui/select';
import { Money } from '@/components/ui/money';
import { AuthedImage } from '@/components/ui/authed-image';
import { Link } from '@/i18n/navigation';

import { useTranslations } from 'next-intl';
import { ProductsSummary } from '@/components/summary/tab-summaries';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Pagination } from '@/components/ui/pagination';
import { useServerList } from '@/lib/server-list';
import { Plus, Edit, Package } from '@/components/ui/icons';

import { useApiError } from '@/lib/api-error';
import { ENTITY_FORMS, namedOption } from '@/components/entities/entity-forms';
import { ValidatedForm } from '@/components/ui/validated-form';
import { Dialog } from '@/components/ui/dialog';
import { FormActions } from '@/components/ui/fields';
import { EmptyState } from '@/components/ui/empty-state';
import { useCan } from '@/lib/can';
import { localName, otherName } from '@/lib/localized-name';
import { LoadingStatus, Skeleton, SkeletonGroup, SkeletonText, repeat } from '@/components/ui/skeleton';
import { useNumberFormat } from '@/lib/numbers';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { listPriceOf, type ListPrice, type ListPrices } from '@/lib/list-price';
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
  category?: any;
  categoryId?: string;
  description?: string;
  barcode?: string;
  minStock?: number | string;
  onHand?: number;
  status?: string;
  prices?: any[];
  listPrices?: ListPrices | null;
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

// ─── Option C: Compact 2:1 Banner + Default Empty-State Image ─────────
function ProductEmptyImage({ label }: { label: string }) {
  return (
    <div
      data-testid="product-empty-image"
      className="flex h-full w-full flex-col items-center justify-center gap-2 bg-background"
      style={{
        backgroundImage:
          'radial-gradient(color-mix(in srgb, var(--foreground) 9%, transparent) 1px, transparent 1px)',
        backgroundSize: '14px 14px',
      }}
    >
      <div className="relative inline-flex size-11 items-center justify-center rounded-[10px] border border-border bg-card text-muted-foreground">
        <span aria-hidden="true" className="absolute inset-x-2 -top-px h-[3px] rounded-b bg-primary/75" />
        <Package className="size-5" />
      </div>
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
    </div>
  );
}

function ExternalProductImage({
  src,
  alt,
  fallback,
}: {
  src: string;
  alt: string;
  fallback: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}

function ProductImageStage({
  product,
  emptyLabel,
}: {
  product: Product;
  emptyLabel: string;
}) {
  const empty = <ProductEmptyImage label={emptyLabel} />;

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
function ProductCardSkeleton() {
  return (
    <div
      data-testid="skeleton-row"
      className="overflow-hidden rounded-[10px] border border-border border-s-4 border-s-muted bg-card"
    >
      <Skeleton className="aspect-[2/1] w-full rounded-none" />
      <div className="space-y-2.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-3.5 w-24 rounded" />
          <Skeleton className="h-3.5 w-16 rounded" />
        </div>
        <SkeletonText size="base" className="w-3/4" />
        <div className="flex items-center gap-3 pt-1">
          <SkeletonText className="w-24" />
          <SkeletonText size="xs" className="w-20" />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-border/70 bg-background px-4 py-2.5">
        <Skeleton className="h-4 w-20 rounded" />
        <Skeleton className="size-7 rounded-[6px]" />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────
export default function ProductsPage() {
  const apiError = useApiError();
  const t = useTranslations('products');
  const { formatNumber } = useNumberFormat();
  const tc = useTranslations('common');
  const tph = useTranslations('placeholders');
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const may = {
    create: useCan('product.create'),
    edit: useCan('product.edit'),
  };
  const { locale } = useParams();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const listTopRef = useRef<HTMLDivElement>(null);

  const openCreate = () => setShowCreateModal(true);
  const closeCreate = () => setShowCreateModal(false);
  const openEditProduct = (product: Product) => setEditingProduct(product);
  const closeEditProduct = () => setEditingProduct(null);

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

  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? r.data),
  });

  const createMutation = useMutation({
    mutationFn: (data: Partial<Product>) => api.post('/products', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      closeCreate();
      toast(t('createSuccess'), 'success');
    },
    onError: (error: any) => {
      toast(apiError(error, t('createFailed')), 'error');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, ...data }: Partial<Product> & { id: string }) =>
      api.put(`/products/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      closeEditProduct();
      toast(t('updateSuccess'), 'success');
    },
    onError: (error: any) => {
      toast(apiError(error, t('updateFailed')), 'error');
    },
  });

  const mapProduct = (raw: ProductRaw): Product => {
    const gallery = Array.isArray(raw.websiteGalleryUrls)
      ? raw.websiteGalleryUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];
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
      primaryImageKey: raw.primaryImageKey ?? null,
      websiteImageUrl: gallery[0] ?? null,
    };
  };

  const productList: Product[] = products.map(mapProduct);
  const categoryList: { id: string; name: string; nameAr?: string | null }[] = Array.isArray(categories)
    ? categories.map((c: any) => ({ id: c.id, name: c.name ?? c.label ?? '', nameAr: c.nameAr ?? null }))
    : [];

  const emptyList =
    list.total === 0 && !list.filtered ? (
      <EmptyState
        title={t('emptyTitle')}
        description={t('emptyHint')}
        action={may.create ? { label: t('create'), onClick: openCreate } : undefined}
      />
    ) : (
      <NoMatch
        filtered={!!categoryFilter || statusFilter !== 'ACTIVE' || stockFilter !== 'all'}
        onClear={list.clear}
      />
    );

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    createMutation.mutate(ENTITY_FORMS.product.toPayload(fd) as any);
  };

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingProduct) return;
    const fd = new FormData(e.currentTarget);
    updateMutation.mutate({
      ...(ENTITY_FORMS.product.toPayload(fd) as Partial<Product>),
      id: editingProduct.id,
      name: fd.get('name') as string,
      categoryId: (fd.get('category') as string) || undefined,
      description: fd.get('description') as string,
      barcode: fd.get('barcode') as string,
      minStock: Number(fd.get('minStock') || 0),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">{t('title')}</h1>
        {may.create && (
          <button
            type="button"
            data-testid="create-action"
            onClick={() => openCreate()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('create')}
          </button>
        )}
      </div>

      {/* Summary KPI cards */}
      <ProductsSummary filters={cardFilters} />

      {/* Search + Filters */}
      <ListToolbar
        search={{ value: list.search, onChange: list.setSearch, placeholder: t('search') }}
        searchClassName="sm:min-w-44 sm:grow sm:basis-44"
        onClear={list.filtered ? list.clear : undefined}
      >
        <Select
          id="category-filter"
          className="w-full sm:w-56"
          value={categoryFilter}
          onChange={(id) => list.set('category', id || null)}
          clearable
          placeholder={tph('allCategories')}
          searchPlaceholder={tph('searchCategories')}
          options={categoryList.map((cat) => namedOption(cat, String(locale)))}
        />
        <Select
          id="status-filter"
          className="w-full sm:w-40"
          value={statusFilter}
          onChange={(v) => list.set('status', v)}
          placeholder={tph('allStatuses')}
          options={STATUS_FILTERS.map((key) => ({
            value: key,
            label: key === 'ACTIVE' ? t('active') : key === 'INACTIVE' ? t('inactive') : t('filterAll'),
          }))}
        />
        <Select
          id="stock-filter"
          className="w-full sm:w-40"
          value={stockFilter}
          onChange={(v) => list.set('stock', v)}
          placeholder={tph('allStockLevels')}
          options={STOCK_FILTERS.map((key) => ({
            value: key,
            label: key === 'in' ? t('stockIn') : key === 'out' ? t('stockOut') : t('stockAll'),
          }))}
        />
      </ListToolbar>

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
      <div ref={listTopRef} className="scroll-mt-24">
      {!isLoading &&
        (productList.length === 0 ? (
          <div className="rounded-[10px] border border-border bg-card">{emptyList}</div>
        ) : (
          <div
            data-testid="products-card-grid"
            className={`grid grid-cols-1 gap-4 transition-opacity md:grid-cols-2 xl:grid-cols-3 ${
              reloading ? 'opacity-60' : ''
            }`}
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
                  <ProductImageStage product={product} emptyLabel={t('noPhotoYet')} />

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
                      <h3 className="text-[15.5px] font-extrabold leading-snug text-card-foreground transition-colors group-hover:text-primary">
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
                      <button
                        type="button"
                        data-testid="edit-action"
                        onClick={() => openEditProduct(product)}
                        className="relative z-20 inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] border border-border bg-card text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                        title={tc('edit')}
                      >
                        <Edit className="size-3.5" />
                      </button>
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
          onPageChange={(nextPage) => {
            list.setPage(nextPage);
            listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          totalItems={list.total}
          pageSize={list.pageSize}
        />
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <Dialog
          title={t('create')}
          onClose={() => closeCreate()}
          busy={createMutation.isPending}
          footer={
            <FormActions
              form="product-create-form"
              onCancel={() => closeCreate()}
              cancelLabel={tc('cancel')}
              submitLabel={tc('create')}
              busy={createMutation.isPending}
            />
          }
        >
          <ValidatedForm id="product-create-form" onSubmit={handleCreate} className="space-y-4">
            <ENTITY_FORMS.product.Fields />
          </ValidatedForm>
        </Dialog>
      )}

      {/* Edit Modal */}
      {editingProduct && (
        <Dialog
          title={t('edit')}
          onClose={() => closeEditProduct()}
          busy={updateMutation.isPending}
          footer={
            <FormActions
              form="product-edit-form"
              onCancel={() => closeEditProduct()}
              cancelLabel={tc('cancel')}
              submitLabel={tc('save')}
              busy={updateMutation.isPending}
            />
          }
        >
          <ValidatedForm id="product-edit-form" onSubmit={handleUpdate} className="space-y-4">
            <ENTITY_FORMS.product.Fields record={editingProduct} />
          </ValidatedForm>
        </Dialog>
      )}
    </div>
  );
}
