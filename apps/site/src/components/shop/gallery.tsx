'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ProductArt, type ArtKind } from './product-art';

/** The product stage: one big view and up to four thumbnails. Photos when there are any, else drawn views. */
export function Gallery({ name, images, views, tag }: { name: string; images: string[]; views: ArtKind[]; tag: string | null }) {
  const t = useTranslations('product');
  const [i, setI] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    stage.current?.style.setProperty('--sh', `${stage.current.offsetHeight}px`);
  }, []);
  const count = images.length > 0 ? Math.min(images.length, 4) : views.length;
  const label = (n: number) => t('view', { n: n + 1, total: count });
  const view = (n: number, big: boolean) =>
    images.length > 0 ? (
      <div className={big ? 'photo' : undefined}>
        <Image src={images[n]!} alt={big ? `${name} — ${label(n)}` : ''} fill sizes={big ? '(min-width: 900px) 50vw, 100vw' : '25vw'} priority={big && n === 0} />
      </div>
    ) : (
      <ProductArt kind={views[n]!} label={big ? `${name} — ${label(n)}` : label(n)} />
    );
  return (
    <div className="pdp-gal">
      <div className="stage" ref={stage} aria-label={t('gallery', { name })} role="group">
        <span className="brk tl" />
        <span className="brk tr" />
        <span className="brk bl" />
        <span className="brk br" />
        {tag && <span className="tag">{tag}</span>}
        <span className="view" aria-hidden="true">
          {t('viewTag', { n: String(i + 1).padStart(2, '0'), total: String(count).padStart(2, '0') })}
        </span>
        <span className="disc" aria-hidden="true" />
        <span className="scan" aria-hidden="true" />
        {view(i, true)}
      </div>
      {count > 1 && (
        <div className="thumbs">
          {Array.from({ length: count }, (_, n) => (
            <button key={n} type="button" aria-pressed={n === i} aria-label={label(n)} onClick={() => setI(n)}>
              {view(n, false)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
