'use client';

import { Suspense, useState, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/api-error';
import { useCan } from '@/lib/can';
import { listPriceOf, type ListPrices } from '@/lib/list-price';
import { localName } from '@/lib/localized-name';
import type { ProductContent } from '@/shared-contract/shop';
import { ENTITY_FORMS } from '../entities/entity-forms';
import { BackLink } from '../ui/back-link';
import { EmptyState } from '../ui/empty-state';
import { Eye, Edit } from '../ui/icons';
import { FormActions } from '../ui/fields';
import { Skeleton, SkeletonRegion } from '../ui/skeleton';
import { useToast } from '../ui/toast';
import { ValidatedForm } from '../ui/validated-form';
import { OnlineStoreSection, useOnlineStore } from './online-store';
import { ProductEditor } from './product-editor';

type ProductDetail = {
  id: string;
  sku: string;
  name: string;
  nameAr: string | null;
  description: string | null;
  descriptionAr: string | null;
  slug: string | null;
  websiteBadgeEn: string | null;
  websiteBadgeAr: string | null;
  category?: { id: string; name: string; nameAr: string | null; slug: string | null } | null;
  categoryId: string | null;
  barcode: string | null;
  minStock: number | string | null;
  listPrices?: ListPrices;
  websiteGalleryUrls?: unknown;
  content?: ProductContent | null;
};

function EditorSkeleton() {
  return (
    <SkeletonRegion className="mx-auto max-w-6xl space-y-5">
      <Skeleton className="h-10 w-24 rounded-lg" />
      <div className="flex justify-between gap-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-10 w-36 rounded-lg" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5 rounded-2xl border border-border bg-card p-5">
          <Skeleton className="h-12 rounded-xl" />
          <div className="grid grid-cols-2 gap-4">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
          <Skeleton className="h-16" />
          <Skeleton className="h-28" />
          <Skeleton className="h-44" />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-96 rounded-2xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
      </div>
    </SkeletonRegion>
  );
}

type Props = { productId?: string };

export function ProductEditorPage(props: Props) {
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <EditorScreen {...props} />
    </Suspense>
  );
}

function EditorScreen({ productId }: Props) {
  const t = useTranslations('products');
  const tc = useTranslations('common');
  const editor = useTranslations('productEditor');
  const [preview, setPreview] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const locale = useLocale();
  const canWrite = useCan(productId ? 'product.edit' : 'product.create');
  const router = useRouter();
  const params = useSearchParams();
  const query = params.toString();
  // The Website list's own filters came along in the address, and go back with the reader.
  const websiteFilters = new URLSearchParams(query);
  websiteFilters.delete('from');
  const destination =
    productId && params.get('from') === 'website'
      ? `/website${websiteFilters.size ? '?' + websiteFilters : ''}`
      : productId && params.get('from') === 'details'
      ? `/products/${productId}`
      : `/products${query ? '?' + query : ''}`;
  const { toast } = useToast();
  const apiError = useApiError();
  const client = useQueryClient();
  const { data, isLoading, error } = useQuery<ProductDetail>({
    queryKey: ['product', productId],
    queryFn: async () => {
      const response = await api.get(`/products/${productId}`);
      return response.data.data ?? response.data;
    },
    enabled: !!productId && canWrite,
  });
  const store = useOnlineStore({ productId, sku: data?.sku, enabled: canWrite });
  const save = useMutation({
    mutationFn: async (fd: FormData) => {
      const payload = ENTITY_FORMS.product.toPayload(fd);
      if (!productId) {
        await api.post('/products', payload);
        return;
      }
      await api.put(`/products/${productId}`, {
        ...payload,
        description: fd.get('description'),
        barcode: fd.get('barcode'),
        minStock: Number(fd.get('minStock') || 0),
      });
      await store.save();
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['products'] }),
        client.invalidateQueries({ queryKey: ['website'] }),
        client.invalidateQueries({ queryKey: ['product', productId] }),
      ]);
      toast(t(productId ? 'updateSuccess' : 'createSuccess'), 'success');
      router.replace(destination);
    },
    onError: (err) => {
      // Part of it may be saved: what the page compares with is read again, what was typed stays.
      void client.invalidateQueries({ queryKey: ['website', 'products'] });
      toast(apiError(err, t(productId ? 'updateFailed' : 'createFailed')), 'error');
    },
  });
  if (isLoading) return <EditorSkeleton />;
  if (!canWrite || (productId && !data)) {
    return (
      <EmptyState
        title={
          !canWrite ? editor('denied') : error ? apiError(error, t('notFoundTitle')) : t('notFoundTitle')
        }
        action={{ label: t('backToProducts'), href: '/products' }}
      />
    );
  }

  const record = data
    ? {
        ...data,
        description: data.description ?? '',
        category: data.category
          ? {
              id: data.category.id,
              name: data.category.name,
              nameAr: data.category.nameAr,
              slug: data.category.slug ?? '',
            }
          : null,
        b2cPrice: listPriceOf(data, 'B2C'),
      }
    : undefined;
  const formId = productId ? 'product-edit-form' : 'product-create-form';
  const cancel = () => {
    if (!save.isPending) router.replace(destination);
  };

  return (
    <div ref={page} className="mx-auto max-w-6xl space-y-4">
      <BackLink onClick={cancel} />
      <header className="flex flex-wrap items-center justify-between gap-3 pb-1">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            {t(productId ? 'edit' : 'create')}
          </h1>
          {record && (
            <p className="truncate text-sm text-muted-foreground">
              <bdi>{record.sku}</bdi> · <bdi>{localName(record, locale)}</bdi>
            </p>
          )}
        </div>
        <button
          type="button"
          aria-pressed={preview}
          aria-controls="listing-preview"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-bold hover:border-primary hover:text-primary"
          onClick={() => {
            setPreview(!preview);
            page.current?.scrollIntoView({ block: 'start' });
          }}
        >
          {preview ? <Edit className="size-4" /> : <Eye className="size-4" />}
          {editor(preview ? 'backToEdit' : 'preview')}
        </button>
      </header>
      <ValidatedForm
        id={formId}
        onInvalidCapture={() => setPreview(false)}
        onSubmit={(event) => {
          event.preventDefault();
          if (!store.valid) {
            setPreview(false);
            const form = event.currentTarget;
            requestAnimationFrame(() => form.querySelector<HTMLElement>('[data-store] [aria-invalid="true"]')?.focus());
            return;
          }
          if (!save.isPending) save.mutate(new FormData(event.currentTarget));
        }}
      >
        {productId && (
          <div data-store hidden={preview} className="mb-5">
            <OnlineStoreSection store={store} price={record?.b2cPrice} />
          </div>
        )}
        <ProductEditor
          key={productId ?? 'new'}
          record={record}
          preview={preview}
          prices={store.row && store.valid ? { price: store.values.price, old: store.values.old } : undefined}
        />
      </ValidatedForm>
      {/* Center on the editor column and reserve room for the final fields. */}
      <div className="flex h-16 justify-center print:hidden">
        <footer className="fixed bottom-[calc(5.25rem+var(--phone-bar-inset))] z-20 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-card p-2 shadow-lg md:bottom-2 [&_button]:flex-1 [&_button]:justify-center">
          <FormActions
            form={formId}
            onCancel={cancel}
            cancelLabel={tc('cancel')}
            submitLabel={tc(productId ? 'save' : 'create')}
            busy={save.isPending}
          />
        </footer>
      </div>
    </div>
  );
}
