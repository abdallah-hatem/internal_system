'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Checkbox } from '@/components/ui/checkbox';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { NoMatch } from '@/components/ui/no-match';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { Check, Loader2 } from '@/components/ui/icons';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { localName } from '@/lib/localized-name';
import { cn } from '@/lib/utils';
import { CMS_INPUT } from './cms-field';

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
  websiteFeatured: boolean;
  websiteSortOrder: number;
  websiteBadgeEn: string | null;
  websiteBadgeAr: string | null;
  /** B2B: whether the wholesale price shows. Hidden from the UI (§24, the shop shows its retail price); sent back unchanged. */
  websitePriceVisibility: 'INHERIT' | 'SHOW' | 'HIDE';
  websiteGalleryUrls: string[];
  stockBand: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

/** The API's rule for an address (SLUG_INVALID): lowercase words joined by single hyphens, at most 80. */
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const validSlug = (s: string) => SLUG_RE.test(s) && s.length <= 80;

type Change = Partial<Pick<CmsProduct, 'publishedOnWebsite' | 'websiteFeatured' | 'slug'>>;

const STOCK_TONE: Record<CmsProduct['stockBand'], string> = {
  IN_STOCK: 'bg-success/15 text-success',
  LOW_STOCK: 'bg-warning/15 text-warning',
  OUT_OF_STOCK: 'bg-muted text-muted-foreground',
};

/** One product's shop address, saved on its own. */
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
  const name = product.name;
  const cleaned = value.trim().toLowerCase();
  const changed = cleaned !== (product.slug ?? '');
  const invalid = cleaned !== '' && !validSlug(cleaned);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && !invalid && cleaned) onSave(cleaned);
      }}
      className="flex min-w-0 items-start gap-1.5"
    >
      <div className="min-w-0 flex-1">
        <input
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
      <button
        type="submit"
        disabled={!changed || invalid || !cleaned || pending}
        aria-label={t('slugSave')}
        title={t('slugSave')}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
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
  const locale = useLocale();
  const qc = useQueryClient();
  const apiError = useApiError();
  const [search, setSearch] = useState('');
  const [published, setPublished] = useState<'all' | 'true' | 'false'>('all');

  const products = useQuery({
    queryKey: ['website', 'products', search, published],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (search.trim()) params.search = search.trim();
      if (published !== 'all') params.published = published;
      return (await api.get('/website/products', { params })).data.data as CmsProduct[];
    },
  });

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
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['website', 'products'] });
      toast.success(t('catalog.saved'));
    },
    onError: (err) => toast.error(apiError(err, t('site.saveFailed'))),
  });
  const pendingId = update.isPending ? update.variables?.p.id : undefined;

  const rows = products.data ?? [];
  return (
    <div className="space-y-4">
      <ListToolbar search={{ value: search, onChange: setSearch, placeholder: t('catalog.search') }}>
        <Select
          value={published}
          onChange={(v) => setPublished(v as 'all' | 'true' | 'false')}
          className="w-48"
          placeholder={t('catalog.all')}
          options={[
            { value: 'all', label: t('catalog.all') },
            { value: 'true', label: t('catalog.published') },
            { value: 'false', label: t('catalog.hidden') },
          ]}
        />
      </ListToolbar>

      <div className="scrollbar-clean overflow-x-auto rounded-[10px] border border-border bg-card">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="border-b border-border bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-start font-medium">{t('catalog.product')}</th>
              <th className="px-3 py-3 text-start font-medium">{t('catalog.stock')}</th>
              <th className="w-24 px-3 py-3 text-start font-medium">{t('catalog.publish')}</th>
              <th className="w-24 px-3 py-3 text-start font-medium">{t('catalog.feature')}</th>
              <th className="w-72 px-3 py-3 text-start font-medium">{t('catalog.slug')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((p) => {
              const name = localName(p, locale);
              const category = locale === 'ar' && p.categoryNameAr ? p.categoryNameAr : p.categoryName;
              return (
                <tr key={p.id} data-testid="cms-product-row" className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <div className="font-bold text-foreground">{name}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {p.sku}
                      {category ? ` · ${category}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold', STOCK_TONE[p.stockBand])}>
                      {t(`stock.${p.stockBand}`)}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <Checkbox
                      label={null}
                      checked={p.publishedOnWebsite}
                      disabled={pendingId === p.id}
                      onChange={(e) => update.mutate({ p, change: { publishedOnWebsite: e.target.checked } })}
                      aria-label={t('catalog.publishOne', { name })}
                    />
                  </td>
                  <td className="px-3 py-3">
                    <Checkbox
                      label={null}
                      checked={p.websiteFeatured}
                      disabled={pendingId === p.id}
                      onChange={(e) => update.mutate({ p, change: { websiteFeatured: e.target.checked } })}
                      aria-label={t('catalog.featureOne', { name })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <SlugEditor
                      key={p.slug ?? ''}
                      product={p}
                      pending={pendingId === p.id}
                      onSave={(slug) => update.mutate({ p, change: { slug } })}
                    />
                  </td>
                </tr>
              );
            })}
            {!products.isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                  {search.trim() || published !== 'all' ? (
                    <NoMatch
                      filtered={published !== 'all'}
                      onClear={() => {
                        setSearch('');
                        setPublished('all');
                      }}
                    />
                  ) : (
                    t('catalog.noProducts')
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
