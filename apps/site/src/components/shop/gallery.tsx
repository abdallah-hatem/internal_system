'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ProductVisual } from './product-visual';

export function Gallery({ name, images, tag }: { name: string; images: string[]; tag: string | null }) {
  const t = useTranslations('product');
  const [selected, setSelected] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    stage.current?.style.setProperty('--sh', `${stage.current.offsetHeight}px`);
  }, []);
  const count = Math.min(images.length, 4);
  const i = selected < count ? selected : 0;
  const label = (n: number) => t('view', { n: n + 1, total: count });
  return (
    <div className="pdp-gal">
      <div className="stage" ref={stage} aria-label={t('gallery', { name })} role="group">
        <span className="brk tl" />
        <span className="brk tr" />
        <span className="brk bl" />
        <span className="brk br" />
        {tag && <span className="tag">{tag}</span>}
        {count > 0 ? (
          <>
            <span className="view" aria-hidden="true">
              {t('viewTag', { n: String(i + 1).padStart(2, '0'), total: String(count).padStart(2, '0') })}
            </span>
            <span className="disc" aria-hidden="true" />
            <span className="scan" aria-hidden="true" />
            <div className="photo">
              <ProductVisual src={images[i]} label={`${name} — ${label(i)}`} sizes="(min-width: 900px) 50vw, 100vw" priority={i === 0} />
            </div>
          </>
        ) : (
          <ProductVisual src={undefined} label={name} />
        )}
      </div>
      {count > 1 && (
        <div className="thumbs">
          {Array.from({ length: count }, (_, n) => (
            <button key={n} type="button" aria-pressed={n === i} aria-label={label(n)} onClick={() => setSelected(n)}>
              <ProductVisual src={images[n]} label="" sizes="25vw" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
