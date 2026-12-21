'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Loader2, Trash2, Check } from '@/components/ui/icons';

import { ExternalProductImage, firstGalleryPhoto, ProductEmptyImage } from './product-image';
import { api } from '../../lib/api';
import { useApiError } from '../../lib/api-error';
import { useToast } from '../ui/toast';
import { AuthedImage } from '../ui/authed-image';
import { useCan } from '../../lib/can';

interface Asset {
  id: string;
  objectKey: string;
  isPrimary?: boolean;
  derivatives: { variant: string; objectKey: string }[];
}

export function useProductPhotos(productId?: string) {
  return useQuery<Asset[]>({
    queryKey: ['product-photos', productId],
    queryFn: () => api.get(`/files/products/${productId}`).then((r) => r.data.data ?? r.data),
    enabled: !!productId,
  });
}

export function ProductPhotos({ productId, galleryUrls }: { productId: string; galleryUrls?: unknown }) {
  const t = useTranslations('products');
  const tc = useTranslations('common');
  const toast = useToast();
  const apiError = useApiError();
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const mayAdd = useCan('product.addPhoto');
  const mayDelete = useCan('product.deletePhoto');

  const galleryPhoto = firstGalleryPhoto(galleryUrls);
  const { data: photos = [], isPending, isError } = useProductPhotos(productId);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api.post(`/files/products/${productId}`, form);
    },
    onSuccess: () => {
      toast.success(tc('success'));
      void queryClient.invalidateQueries({ queryKey: ['product-photos', productId] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e) => toast.error(apiError(e, tc('error'))),
  });

  const setPrimary = useMutation({
    mutationFn: (id: string) => api.put(`/files/${id}/primary`),
    onSuccess: () => {
      toast.success(tc('success'));
      void queryClient.invalidateQueries({ queryKey: ['product-photos', productId] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e) => toast.error(apiError(e, tc('error'))),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/files/${id}`),
    onSuccess: () => {
      toast.success(tc('success'));
      void queryClient.invalidateQueries({ queryKey: ['product-photos', productId] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (e) => toast.error(apiError(e, tc('error'))),
  });

  /** Each file its own attempt, so one failure does not take the rest with it. */
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      await upload.mutateAsync(file).catch(() => {});
    }
    setUploading(false);
    if (fileInput.current) fileInput.current.value = '';
  };

  const primaryPhoto = photos.find((p) => p.isPrimary) ?? photos[0] ?? null;
  const spotlightKey = primaryPhoto
    ? primaryPhoto.derivatives.find((d) => d.variant === 'FULL')?.objectKey ??
      primaryPhoto.derivatives.find((d) => d.variant === 'CARD')?.objectKey ??
      primaryPhoto.objectKey
    : null;

  return (
    <section className="rounded-[10px] border border-border bg-card p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="apex-heading flex items-center gap-2 text-base font-extrabold text-card-foreground">
          <ImagePlus className="size-4 text-primary" />
          {t('photos')}
        </h2>
        {mayAdd && (
          <>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => onFiles(e.target.files)}
            />
            <button
              type="button"
              data-testid="add-photo-action"
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5" />
              )}
              {t('addPhoto')}
            </button>
          </>
        )}
      </div>

      {isPending ? (
        <div aria-label={tc('loading')} className="aspect-[16/7] animate-pulse rounded-lg bg-muted" />
      ) : isError ? (
        <p role="alert">{tc('error')}</p>
      ) : photos.length === 0 ? (
        <div className="aspect-[16/7] overflow-hidden rounded-lg border border-border/70">
          {galleryPhoto ? (
            <ExternalProductImage src={galleryPhoto} alt={t('mainPhoto')} fallback={<ProductEmptyImage />} />
          ) : (
            <ProductEmptyImage />
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* 16:9 Main Photo Spotlight */}
          {spotlightKey && (
            <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[8px] border border-border bg-[#14161B]">
              <AuthedImage
                key={spotlightKey}
                objectKey={spotlightKey}
                fallback={<ProductEmptyImage />}
                className="h-full w-full object-contain"
              />
              <span
                data-testid="main-photo-badge"
                className="absolute start-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-extrabold text-primary-foreground shadow-sm"
              >
                <Check className="size-3" />
                {t('mainPhoto')}
              </span>
            </div>
          )}

          {/* 4-column Thumbnail Strip */}
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {photos.map((photo) => {
              const card =
                photo.derivatives.find((d) => d.variant === 'CARD')?.objectKey ?? photo.objectKey;
              const isMain = photo.id === primaryPhoto?.id;
              return (
                <li
                  key={photo.id}
                  className={`group relative overflow-hidden rounded-[8px] border-2 bg-background transition-colors ${
                    isMain ? 'border-primary' : 'border-border hover:border-primary/50'
                  }`}
                >
                  <AuthedImage
                    objectKey={card}
                    className="aspect-[4/3] w-full object-contain"
                  />
                  {!isMain && mayAdd && (
                    <button
                      type="button"
                      data-testid="set-main-photo-action"
                      disabled={setPrimary.isPending}
                      onClick={() => setPrimary.mutate(photo.id)}
                      className="absolute inset-x-1.5 bottom-1.5 cursor-pointer rounded-[5px] border border-border bg-card/92 px-2 py-1 text-center text-[10.5px] font-extrabold text-foreground opacity-0 [@media(hover:none)]:opacity-100 shadow-sm backdrop-blur-sm transition-opacity hover:border-primary hover:text-primary focus:opacity-100 group-hover:opacity-100 disabled:opacity-50"
                    >
                      {t('setAsMain')}
                    </button>
                  )}
                  {mayDelete && (
                    <button
                      type="button"
                      data-testid="delete-photo-action"
                      onClick={() => remove.mutate(photo.id)}
                      aria-label={tc('delete')}
                      className="absolute end-1.5 top-1.5 cursor-pointer rounded-md border border-border bg-card/90 p-1 text-muted-foreground opacity-0 [@media(hover:none)]:opacity-100 shadow-sm backdrop-blur-sm transition-opacity hover:text-destructive focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {mayAdd && <p className="mt-3 text-xs text-muted-foreground">{t('photosHint')}</p>}
    </section>
  );
}
