'use client';

import type { GovernorateCode } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { LatLng, Map as LeafletMap, Marker } from 'leaflet';
import { Icon } from '@/components/ui/icons';
import { underHeader } from '@/lib/in-view';
import type { PinChoice } from '@/lib/checkout';
import { GOVERNORATE_CENTRE, type Place } from '@/lib/places';
import { PlaceSearch } from './place-search';
import 'leaflet/dist/leaflet.css';
import './delivery-map.css';

export type { PinChoice };

/** A browser asks once and then keeps the answer: only the phone's own settings change it, and they differ. */
const settingsOf = (n: Navigator) =>
  /iphone|ipad|ipod/i.test(n.userAgent) || (/macintosh/i.test(n.userAgent) && n.maxTouchPoints > 1) ? 'iphone' : /android/i.test(n.userAgent) ? 'android' : 'computer';

/** Longer than the browser's own limit, which does not count while its question is open or was closed unanswered. */
const GIVE_UP_MS = 15_000;

export function DeliveryMap({
  value,
  onChange,
  governorate,
  asked = 0,
}: {
  value: PinChoice | null;
  onChange: (next: PinChoice | null) => void;
  /** The one the buyer chose, if any: the map opens there. */
  governorate?: string;
  /** How often the buyer went on without confirming the pin: the card says so, and its button moves each time. */
  asked?: number;
}) {
  const t = useTranslations('deliveryMap');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'offline' | 'moved'>('loading');
  /** Why the location did not come, said under the button that asked for it. */
  const [why, setWhy] = useState<'blocked' | 'slow' | 'none' | null>(null);
  const giveUp = useRef<ReturnType<typeof setTimeout>>(undefined);
  const trouble = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const card = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const says = useRef<HTMLParagraphElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  /** An area picked before the map had loaded: it opens there. */
  const waiting = useRef<Place | null>(null);
  const [picks, setPicks] = useState(0);
  const point = value?.point;
  const lat = point?.lat;
  const lng = point?.lng;
  const centre = GOVERNORATE_CENTRE[governorate as GovernorateCode] ?? GOVERNORATE_CENTRE.CAI;

  useEffect(() => {
    if (!open || !host.current) return;
    const element = host.current;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    void import('leaflet')
      .then((L) => {
        if (disposed) return;
        const first = waiting.current;
        waiting.current = null;
        const at = first?.point ?? centre;
        const view = L.map(element, { scrollWheelZoom: false, worldCopyJump: true }).setView([at.lat, at.lng], first?.zoom ?? 11);
        map.current = view;
        const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          // Identify the site to OSM without disclosing the checkout URL.
          referrerPolicy: 'strict-origin',
          maxZoom: 19,
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(view);
        layer.on('load', () => {
          if (disposed) return;
          if (!element.querySelector('.leaflet-tile-loaded')) setState('offline');
          else setState((s) => (s === 'offline' ? 'ready' : s));
        });
        function choose(location: LatLng) {
          request.current++;
          setWhy(null);
          const pos = location.wrap();
          onChange({ point: { lat: +pos.lat.toFixed(6), lng: +pos.lng.toFixed(6) }, confirmed: false });
          setState('ready');
        }
        view.on('click', (e) => choose(e.latlng));
        const pin = L.marker(view.getCenter(), {
          draggable: true,
          icon: L.divIcon({ className: 'delivery-marker', iconSize: [32, 32], iconAnchor: [16, 38] }),
        });
        pin.on('dragend', () => choose(pin.getLatLng()));
        marker.current = pin;
        observer = new ResizeObserver(() => view.invalidateSize());
        observer.observe(element);
        setState(first ? 'moved' : 'ready');
      })
      .catch(() => {
        if (!disposed) setState('offline');
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, [open, onChange, centre]);

  // On a phone the row is often low on the screen, and the map would open under the bar.
  useEffect(() => {
    if (open && card.current && window.matchMedia?.('(max-width: 899.98px)').matches) underHeader(card.current);
  }, [open]);

  const ready = state !== 'loading';
  useEffect(() => {
    const view = map.current;
    const pin = marker.current;
    if (!view || !pin || !ready) return;
    if (lat == null || lng == null) {
      pin.remove();
      return;
    }
    pin.setLatLng([lat, lng]).addTo(view);
    view.setView([lat, lng], Math.max(view.getZoom(), 16), { animate: false });
  }, [lat, lng, ready]);

  /**
   * A building takes the pin. An area or a street only moves the map: a pin in the middle of a district, confirmed without
   * a look, would send the courier there. A pin already set was for somewhere else, so it goes.
   */
  function goTo(place: Place) {
    const view = map.current;
    request.current++;
    setWhy(null);
    setPicks((n) => n + 1);
    onChange(place.exact ? { point: place.point, confirmed: false } : null);
    waiting.current = view || place.exact ? null : place;
    if (!view) return;
    view.setView([place.point.lat, place.point.lng], place.zoom, { animate: false });
    setState(place.exact ? 'ready' : 'moved');
  }

  // The results close above the map and take it off a small screen. A building brings back the button that confirms it and
  // the map; an area, the map and the words over it. The last one asked for wins when they do not all fit.
  useEffect(() => {
    if (!picks) return;
    const parts = confirm.current ? [confirm.current, host.current] : [host.current, says.current];
    for (const part of parts) part?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [picks]);

  const wrong = asked > 0 && !!value && !value.confirmed;
  useEffect(() => {
    if (!wrong || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    confirm.current?.animate?.({ transform: ['none', 'translateX(-7px)', 'translateX(6px)', 'translateX(-4px)', 'none'] }, { duration: 320, easing: 'ease-out' });
  }, [wrong, asked]);

  useEffect(() => () => clearTimeout(giveUp.current), []);
  // It opens under the button, which on a phone is often the last thing above the bar.
  useEffect(() => {
    if (why) trouble.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [why]);

  function locate() {
    const view = map.current;
    clearTimeout(giveUp.current);
    setWhy(null);
    if (!view) return;
    if (!navigator.geolocation) return setWhy('none');
    const id = ++request.current;
    setState('busy');
    const stop = (reason: 'blocked' | 'slow' | 'none') => {
      if (view !== map.current || request.current !== id) return;
      setState('ready');
      setWhy(reason);
    };
    // The request stays open: allowed after all, its answer is still used.
    giveUp.current = setTimeout(() => stop('slow'), GIVE_UP_MS);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (view !== map.current || request.current !== id) return;
        clearTimeout(giveUp.current);
        setWhy(null);
        setState('ready');
        onChange({
          point: { lat: +coords.latitude.toFixed(6), lng: +coords.longitude.toFixed(6) },
          confirmed: false,
        });
      },
      (refusal) => {
        clearTimeout(giveUp.current);
        stop(refusal.code === 1 ? 'blocked' : refusal.code === 3 ? 'slow' : 'none');
      },
      { timeout: 10000, enableHighAccuracy: true },
    );
  }

  return (
    <section className="delivery-map" data-wrong={wrong || undefined} ref={card} aria-label={t('title')}>
      <div className="pin-row">
        <strong>
          <Icon name="pin" /> {t('title')}
        </strong>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setState('loading');
            setWhy(null);
            setOpen(!open);
          }}
        >
          {open ? t('cancel') : t('open')}
        </button>
      </div>
      {open && (
        <>
          <PlaceSearch near={centre} onPick={goTo} />
          <p ref={says} role="status" data-testid="map-says">{t(state === 'ready' ? 'hint' : state)}</p>
          <div dir="ltr" className="pin-map" ref={host} />
          <button type="button" data-stat="use_location" disabled={!ready || state === 'busy' || state === 'offline'} onClick={locate}>
            {state === 'busy' ? t('busy') : t('gps')}
          </button>
          <div role="alert" ref={trouble}>
            {why && (
              <div className="notice warn location-help" data-testid="location-help">
                <strong><Icon name="warning" /> {t(`location.${why}`)}</strong>
                {why === 'blocked' && <p>{t(`location.${settingsOf(navigator)}`)}</p>}
                <p>{t('location.instead')}</p>
              </div>
            )}
          </div>
        </>
      )}
      {value && (
        <div className="pin-row">
          <span aria-live="polite">
            {wrong && <Icon name="warning" />}
            {value.confirmed ? t('confirmed') : t('pending')}{' '}
            <bdi dir="ltr">
              {value.point.lat}, {value.point.lng}
            </bdi>
          </span>
          <button type="button" onClick={() => { request.current++; if (state === 'busy') setState('ready'); onChange(null); }}>
            {t('remove')}
          </button>
        </div>
      )}
      {value && !value.confirmed && (
        <button
          ref={confirm}
          type="button"
          id="confirm-pin"
          data-stat="confirm_pin"
          className="btn btn-red"
          disabled={state === 'busy'}
          onClick={() => onChange({ ...value, confirmed: true })}
        >
          {t('confirm')}
        </button>
      )}
    </section>
  );
}
