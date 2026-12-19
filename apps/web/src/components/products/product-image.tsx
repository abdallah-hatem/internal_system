'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ImagePlus } from '@/components/ui/icons';

export function ProductEmptyImage() {
  const t = useTranslations('products');
  return (
    <div
      data-testid="product-empty-image"
      className="flex h-full w-full flex-col items-center justify-center gap-2 bg-background text-xs font-semibold text-muted-foreground"
    >
      <ImagePlus aria-hidden="true" className="size-7" />
      {t('noPhoto')}
    </div>
  );
}

export function firstGalleryPhoto(urls: unknown): string | undefined {
  return Array.isArray(urls) ? urls.find((url) => typeof url === 'string' && url.trim()) : undefined;
}

export function ExternalProductImage({
  src,
  alt,
  fallback,
}: {
  src: string;
  alt: string;
  fallback: React.ReactNode;
}) {
  const [failed, setFailed] = useState<string>();
  if (failed === src) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(src)}
      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}
