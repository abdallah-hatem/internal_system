'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Icon } from '@/components/ui/icons';
import { photoLoader } from '@/lib/photo-loader';

export function ProductVisual({
  src,
  label,
  sizes = '(min-width: 900px) 30vw, 72px',
  priority,
  onReady,
}: {
  src: string | undefined;
  label: string;
  sizes?: string;
  priority?: boolean;
  /** The picture is on screen, or never will be. */
  onReady?: () => void;
}) {
  const t = useTranslations('product');
  const [failedSrc, setFailedSrc] = useState<string>();
  if (src && src !== failedSrc) {
    return <Image loader={photoLoader} src={src} alt={label} fill sizes={sizes} priority={priority} onLoad={onReady} onError={() => { setFailedSrc(src); onReady?.(); }} />;
  }
  return (
    <span className="no-photo">
      <Icon name="image" weight="regular" />
      {t('noPhoto')}
    </span>
  );
}
