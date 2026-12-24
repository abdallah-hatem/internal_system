'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Forward, Icon } from '@/components/ui/icons';
import { settle, TAP_ZOOM, turnTo, WHOLE, zoomAt, type Point, type View } from '@/lib/photo-zoom';
import { ProductVisual } from './product-visual';
import { RevCounter } from './rev-counter';
import './photo-viewer.css';

/** Wide enough that the loader always answers with the original, on any screen. */
const LARGEST = '1600px';
/** Two taps are a double tap when they are this close in time and place. */
const TAP = { ms: 300, px: 30 };
/** A finger that moved further than this was not a tap. */
const STILL_PX = 10;

function Slide({ src, label, n, on }: { src: string; label: string; n: number; on: boolean }) {
  const t = useTranslations('product');
  const [waiting, setWaiting] = useState(true);
  return (
    <div className="pv-slide" style={{ '--n': n } as CSSProperties} data-on={on} aria-hidden={!on}>
      {waiting && <RevCounter label={t('photoLoading')} />}
      <div className="pv-pic" data-waiting={waiting}>
        <ProductVisual src={src} label={label} sizes={LARGEST} onReady={() => setWaiting(false)} />
      </div>
    </div>
  );
}

const middle = (points: Point[]): Point => ({ x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length });
const apart = ([a, b]: Point[]) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0);

/**
 * The product's pictures over the whole screen: swipe, arrow keys or the two
 * buttons turn them; two fingers or two taps zoom, and one finger then drags.
 * The page behind keeps the picture last seen (`i` is the gallery's own).
 */
export function PhotoViewer({ name, images, i, onTurn, onClose }: { name: string; images: string[]; i: number; onTurn: (n: number) => void; onClose: () => void }) {
  const t = useTranslations('product');
  const count = images.length;
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const view = useRef<View>(WHOLE);
  const fingers = useRef(new Map<number, Point>());
  /** What the fingers started from; set again each time one comes or goes. */
  const start = useRef({ view: WHOLE, at: WHOLE as Point, gap: 0, alone: true });
  const lastTap = useRef({ at: WHOLE as Point, time: -Infinity });

  const draw = (v: View, dx = 0) => {
    view.current = v;
    const css = stage.current?.style;
    css?.setProperty('--x', `${v.x}px`);
    css?.setProperty('--y', `${v.y}px`);
    css?.setProperty('--z', String(v.scale));
    css?.setProperty('--dx', `${dx}px`);
  };
  const whole = useEffectEvent(() => draw(WHOLE));

  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    // An iPhone from before 2022 has no showModal; the CSS covers the screen either way.
    if (d.showModal) d.showModal();
    else d.setAttribute('open', '');
    // The dialog, not its Close button: a ring round Close would be the first thing seen on a phone.
    d.focus();
  }, []);
  useEffect(() => {
    whole();
    window.addEventListener('resize', whole);
    return () => window.removeEventListener('resize', whole);
  }, [i]);

  const turn = (by: number) => {
    const n = Math.min(Math.max(i + by, 0), count - 1);
    if (n !== i) onTurn(n);
  };
  const rtl = () => Boolean(dialog.current?.closest('[dir="rtl"]'));
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') turn(rtl() ? -1 : 1);
    if (e.key === 'ArrowLeft') turn(rtl() ? 1 : -1);
  };

  const point = (e: PointerEvent): Point => {
    const box = stage.current!.getBoundingClientRect();
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
  };
  const inPlace = (v: View) => {
    const [box, img] = [stage.current!, stage.current!.querySelector<HTMLElement>('[data-on="true"] img')];
    return settle(v, { width: img?.offsetWidth ?? 0, height: img?.offsetHeight ?? 0 }, { width: box.clientWidth, height: box.clientHeight });
  };
  const restart = (alone: boolean) => {
    const points = [...fingers.current.values()];
    stage.current!.dataset.held = String(points.length > 0);
    if (points.length) start.current = { view: view.current, at: middle(points), gap: apart(points), alone };
  };
  const down = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || fingers.current.size === 2) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fingers.current.set(e.pointerId, point(e));
    restart(fingers.current.size === 1);
  };
  const move = (e: PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, point(e));
    const points = [...fingers.current.values()];
    const { view: v, at, gap, alone } = start.current;
    const to = middle(points);
    if (gap) draw(inPlace(zoomAt(v, (v.scale * apart(points)) / gap, at, to)));
    else if (v.scale > 1) draw(inPlace({ ...v, x: v.x + to.x - at.x, y: v.y + to.y - at.y }));
    else if (alone && count > 1) draw(WHOLE, to.x - at.x);
  };
  const up = (e: PointerEvent) => {
    const to = fingers.current.get(e.pointerId);
    if (!to) return;
    fingers.current.delete(e.pointerId);
    const { view: v, at, alone } = start.current;
    restart(false);
    if (fingers.current.size || !alone) return;
    const dx = to.x - at.x;
    const tap = e.type === 'pointerup' && Math.hypot(dx, to.y - at.y) < STILL_PX;
    if (tap) {
      const before = lastTap.current;
      const second = e.timeStamp - before.time < TAP.ms && Math.hypot(to.x - before.at.x, to.y - before.at.y) < TAP.px;
      lastTap.current = second ? { at: to, time: -Infinity } : { at: to, time: e.timeStamp };
      if (second) return draw(v.scale > 1 ? WHOLE : inPlace(zoomAt(v, TAP_ZOOM, to)));
    }
    if (v.scale > 1) return;
    draw(WHOLE);
    if (e.type === 'pointerup') turn(turnTo(i, count, dx, rtl()) - i);
  };

  return (
    <dialog
      ref={dialog}
      className="photo-viewer"
      tabIndex={-1}
      aria-label={t('gallery', { name })}
      onKeyDown={keys}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClose={() => { if (!dialog.current?.open) onClose(); }}
    >
      <div className="pv-stage" ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="pv-strip" style={{ '--i': i } as CSSProperties}>
          {images.map((src, n) => Math.abs(n - i) < 2 && <Slide key={n} src={src} n={n} on={n === i} label={`${name} — ${t('view', { n: n + 1, total: count })}`} />)}
        </div>
      </div>
      <button type="button" className="ib pv-close" aria-label={t('closePictures')} onClick={onClose}><Icon name="close" /></button>
      {count > 1 && (
        <div className="pv-turn">
          <button type="button" className="ib pv-back" aria-label={t('previousPicture')} disabled={i === 0} onClick={() => turn(-1)}><Forward /></button>
          <bdi dir="ltr" aria-live="polite">{i + 1} / {count}</bdi>
          <button type="button" className="ib" aria-label={t('nextPicture')} disabled={i === count - 1} onClick={() => turn(1)}><Forward /></button>
        </div>
      )}
    </dialog>
  );
}
