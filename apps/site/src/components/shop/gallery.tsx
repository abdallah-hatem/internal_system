'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Forward, Icon } from '@/components/ui/icons';
import { turnTo } from '@/lib/photo-zoom';
import { PhotoViewer } from './photo-viewer';
import { ProductVisual } from './product-visual';
import { RevCounter } from './rev-counter';

const STAGE_SIZES = '(min-width: 900px) 50vw, 100vw';
/** More than this and the row slides, cut mid-picture so it is clear there is more. */
const FIT = { phone: 4, desk: 6 };
const columns = (count: number, fit: number, sliding: number) => {
  const cols = count > fit ? sliding : Math.max(count, 4);
  return { cols, gaps: Math.ceil(cols) - 1 };
};

/** The full-screen pictures are a step of their own in the browser's history, so a phone's Back button closes them. */
const FULL = 'sfPictures';
const isFull = () => Boolean((window.history.state as Record<string, unknown> | null)?.[FULL]);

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
  const count = images.length;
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
  // The picture showing stays in the middle of the row. Only the row moves, never the page.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    const small = el?.children[i];
    if (!el?.scrollBy || !small) return;
    const [a, b] = [el.getBoundingClientRect(), small.getBoundingClientRect()];
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: b.left + b.width / 2 - (a.left + a.width / 2), behavior: calm ? 'auto' : 'smooth' });
  }, [i]);
  const step = (by: number) => show(Math.min(Math.max(i + by, 0), count - 1));
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const down = (e: PointerEvent) => {
    swiped.current = false;
    touch.current = e.isPrimary && e.pointerType !== 'mouse' ? { x: e.clientX, y: e.clientY } : null;
  };
  const up = (e: PointerEvent<HTMLElement>) => {
    const from = touch.current;
    touch.current = null;
    if (!from) return;
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const n = turnTo(i, count, dx, Boolean(e.currentTarget.closest('[dir="rtl"]')));
    swiped.current = Math.abs(dx) > 10;
    show(n);
  };

  const [full, setFull] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Back closes, Forward opens again, and a refresh keeps what the address stood for.
    const follow = () => setFull(isFull());
    follow();
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);
  const wasFull = useRef(false);
  useEffect(() => {
    if (wasFull.current && !full) opener.current?.focus({ preventScroll: true });
    wasFull.current = full;
  }, [full]);
  const openFull = () => {
    if (swiped.current) return;
    window.history.pushState({ [FULL]: true }, '');
    setFull(true);
  };
  const closeFull = () => {
    setFull(false);
    if (full && isFull()) window.history.back();
  };
  const phone = columns(count, FIT.phone, 4.5);
  const desk = columns(count, FIT.desk, 5.5);
  const label = (n: number) => t('view', { n: n + 1, total: count });
  return (
    <div className="pdp-gal">
      <div className="stage" ref={stage} data-full={i > 0} data-tall={tall} aria-label={t('gallery', { name })} role="group" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { touch.current = null; }}>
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
            <button type="button" className="stage-full" data-stat="open_picture" ref={opener} aria-label={t('openPicture')} onClick={openFull}><Icon name="expand" weight="bold" /></button>
          </>
        ) : (
          <ProductVisual src={undefined} label={name} />
        )}
      </div>
      {full && count > 0 && <PhotoViewer name={name} images={images} i={i} onTurn={show} onClose={closeFull} />}
      {count > 1 && (
        <div className="thumbs" ref={row} style={{ '--cols': phone.cols, '--gaps': phone.gaps, '--cols-desk': desk.cols, '--gaps-desk': desk.gaps } as CSSProperties}>
          {Array.from({ length: count }, (_, n) => (
            <button key={n} type="button" aria-pressed={n === i} aria-label={label(n)} onClick={() => show(n)}>
              <ProductVisual src={images[n]} label="" sizes="84px" />
            </button>
          ))}
        </div>
      )}
      {count > FIT.phone && (
        <div className="odo" data-desk={count > FIT.desk}>
          <button type="button" className="odo-back" aria-label={t('previousPicture')} disabled={i === 0} onClick={() => step(-1)}><Forward /></button>
          <span className="odo-bar" aria-hidden="true"><i style={{ inlineSize: `${((i + 1) / count) * 100}%` }} /></span>
          <bdi dir="ltr">{i + 1} / {count}</bdi>
          <button type="button" aria-label={t('nextPicture')} disabled={i === count - 1} onClick={() => step(1)}><Forward /></button>
        </div>
      )}
    </div>
  );
}
