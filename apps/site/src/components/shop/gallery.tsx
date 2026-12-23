'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ProductVisual } from './product-visual';

const STAGE_SIZES = '(min-width: 900px) 50vw, 100vw';
const MAX_PICTURES = 12;

/** Revs while a picture is on its way (owner 2026-12-23). A picture already
 *  here never shows it: it waits a moment before appearing. */
function RevCounter({ label }: { label: string }) {
  return (
    <div className="revs" role="status" data-testid="photo-loading">
      <span className="streaks" aria-hidden="true"><i /><i /><i /><i /></span>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <path className="revs-dial" d="M25 95A49.5 49.5 0 1 1 95 95" pathLength="100" />
        <path className="revs-red" d="M25 95A49.5 49.5 0 1 1 95 95" pathLength="100" />
        <path className="revs-fill" d="M25 95A49.5 49.5 0 1 1 95 95" pathLength="100" />
        <path className="revs-needle" d="M58 60 60 22 62 60Z" />
        <circle className="revs-hub" cx="60" cy="60" r="7" />
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function Gallery({ name, images, tag }: { name: string; images: string[]; tag: string | null }) {
  const t = useTranslations('product');
  const [selected, setSelected] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  // Pictures after the first carry words, so they get the whole stage. It stays
  // tall from then on: shrinking would move the row from under the finger.
  const [tall, setTall] = useState(false);
  useEffect(() => {
    stage.current?.style.setProperty('--sh', `${stage.current.offsetHeight}px`);
  }, [tall]);
  const count = Math.min(images.length, MAX_PICTURES);
  const i = selected < count ? selected : 0;
  // The picture just left, and the side the new one comes in from.
  const [leaving, setLeaving] = useState<{ n: number; back: boolean } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const show = (n: number) => {
    if (n === i) return;
    setLeaving({ n: i, back: n < i });
    setWaiting(true);
    setSelected(n);
    if (n > 0) setTall(true);
  };
  const label = (n: number) => t('view', { n: n + 1, total: count });
  return (
    <div className="pdp-gal">
      <div className="stage" ref={stage} data-full={i > 0} data-tall={tall} aria-label={t('gallery', { name })} role="group">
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
            {leaving && (
              <div key={`out-${leaving.n}-${i}`} className="photo ride-out" data-detail={leaving.n > 0} data-back={leaving.back} aria-hidden="true">
                <ProductVisual src={images[leaving.n]} label="" sizes={STAGE_SIZES} />
              </div>
            )}
            {waiting && <RevCounter label={t('photoLoading')} />}
            <div key={`in-${i}`} className={leaving ? 'photo ride-in' : 'photo'} data-detail={i > 0} data-back={leaving?.back} data-waiting={waiting}>
              <ProductVisual
                src={images[i]}
                label={`${name} — ${label(i)}`}
                sizes={STAGE_SIZES}
                priority={i === 0}
                onReady={() => setWaiting(false)}
              />
            </div>
          </>
        ) : (
          <ProductVisual src={undefined} label={name} />
        )}
      </div>
      {count > 1 && (
        <div className="thumbs" style={{ '--cols': Math.min(Math.max(count, 4), 6) } as CSSProperties}>
          {Array.from({ length: count }, (_, n) => (
            <button key={n} type="button" aria-pressed={n === i} aria-label={label(n)} onClick={() => show(n)}>
              <ProductVisual src={images[n]} label="" sizes="25vw" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
