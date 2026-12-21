'use client';

import { useEffect, useState } from 'react';

import { api } from '../../lib/api';
import { Skeleton } from './skeleton';

/**
 * An image that lives behind the login.
 *
 * `/files/download` needs the bearer token and a plain `<img src>` sends no
 * headers, so it 401s and renders a broken icon. The bytes come through the
 * axios client, which attaches the token, and show from an object URL that is
 * revoked when the component goes away — without that, every thumbnail somebody
 * scrolls past stays in memory until the tab closes.
 *
 * Extracted from the product photo grid rather than copied into the second
 * screen that needed it. The storefront has its own copy because it is a
 * different app with a different client; these two are not.
 */
/**
 * The bytes at an address behind the login, as an object URL and its type —
 * fetched through the axios client, which attaches the token, and revoked when
 * the caller goes away or asks for another address. `src` is null until it
 * lands; `failed` when it could not be had. An absolute URL is fetched as is
 * (a shop order's payment proof, which the API names in full).
 */
export function useAuthedObjectUrl(path: string) {
  // Each result is tagged with the path it was fetched for, so a new path
  // shows the skeleton again without resetting state inside the effect.
  const [loaded, setLoaded] = useState<{
    key: string;
    src: string | null;
    type: string | null;
    failed: boolean;
  } | null>(null);
  const current = loaded?.key === path ? loaded : null;

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;

    api
      .get(path, { responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        const blob = res.data as Blob;
        url = URL.createObjectURL(blob);
        setLoaded({ key: path, src: url, type: blob.type || null, failed: false });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key: path, src: null, type: null, failed: true });
      });

    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);

  return {
    src: current?.src ?? null,
    type: current?.type ?? null,
    failed: current?.failed ?? false,
    /** The image would not draw (a damaged file): show the fallback instead. */
    markFailed: () => setLoaded({ key: path, src: null, type: null, failed: true }),
  };
}

type PhotoProps = {
  objectKey: string;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
};

export function AuthedImage(props: PhotoProps) {
  const origin = process.env.NEXT_PUBLIC_MEDIA_URL;
  if (origin && /^products\/[a-f0-9-]{36}\/[a-f0-9-]{36}-(original|card|thumb)\.webp$/.test(props.objectKey)) {
    return <PublicPhoto key={props.objectKey} {...props} src={origin + '/' + props.objectKey} />;
  }
  return <PrivatePhoto {...props} />;
}

function PublicPhoto({ src, alt = '', className, fallback }: PhotoProps & { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
}

function PrivatePhoto({
  objectKey,
  alt = '',
  className,
  fallback,
}: PhotoProps) {
  const { src, failed, markFailed } = useAuthedObjectUrl(`/files/download/${objectKey}`);

  if (failed && fallback !== undefined) return <>{fallback}</>;
  // The image's own box, so the grid does not move when it lands.
  if (!src) return <Skeleton className={className} />;
  return <img src={src} alt={alt} className={className} onError={markFailed} />;
}
