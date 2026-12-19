'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Icon } from '@/components/ui/icons';

export function ProductVisual({
  src,
  label,
  sizes = '(min-width: 900px) 30vw, 72px',
  priority,
}: {
  src: string | undefined;
  label: string;
  sizes?: string;
  priority?: boolean;
}) {
  const t = useTranslations('product');
  const [failedSrc, setFailedSrc] = useState<string>();
  if (src && src !== failedSrc) {
    return <Image src={src} alt={label} fill sizes={sizes} priority={priority} onError={() => setFailedSrc(src)} />;
  }
  return (
    <span className="no-photo">
      <Icon name="image" weight="regular" />
      {t('noPhoto')}
    </span>
  );
}
