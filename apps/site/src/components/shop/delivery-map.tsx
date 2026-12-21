'use client';

import type { DeliveryPin } from '@sf/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { LatLng, Map as LeafletMap, Marker } from 'leaflet';
import { Icon } from '@/components/ui/icons';
import 'leaflet/dist/leaflet.css';
import './delivery-map.css';

export type PinChoice = { point: DeliveryPin; confirmed: boolean };

export function DeliveryMap({
  value,
  onChange,
}: {
  value: PinChoice | null;
  onChange: (next: PinChoice | null) => void;
}) {
  const t = useTranslations('deliveryMap');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'error' | 'offline'>('loading');
  const request = useRef(0);
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const point = value?.point;
  const lat = point?.lat;
  const lng = point?.lng;

  useEffect(() => {
    if (!open || !host.current) return;
    const element = host.current;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    void import('leaflet')
      .then((L) => {
        if (disposed) return;
        const view = L.map(element, { scrollWheelZoom: false, worldCopyJump: true }).setView(
          [30.0444, 31.2357],
          11,
        );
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
        setState('ready');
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
  }, [open, onChange]);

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

  function locate() {
    const view = map.current;
    if (!navigator.geolocation || !view) return setState('error');
    const id = ++request.current;
    setState('busy');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (view !== map.current || request.current !== id) return;
        setState('ready');
        onChange({
          point: { lat: +coords.latitude.toFixed(6), lng: +coords.longitude.toFixed(6) },
          confirmed: false,
        });
      },
      () => {
        if (view === map.current && request.current === id) setState('error');
      },
      { timeout: 10000, enableHighAccuracy: true },
    );
  }

  return (
    <section className="delivery-map" aria-label={t('title')}>
      <div className="pin-row">
        <strong>
          <Icon name="pin" /> {t('title')}
        </strong>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setState('loading');
            setOpen(!open);
          }}
        >
          {open ? t('cancel') : t('open')}
        </button>
      </div>
      {open && (
        <>
          <p role="status">{t(state === 'ready' ? 'hint' : state)}</p>
          <div dir="ltr" className="pin-map" ref={host} />
          <button type="button" disabled={!ready || state === 'busy' || state === 'offline'} onClick={locate}>
            {t('gps')}
          </button>
        </>
      )}
      {value && (
        <div className="pin-row">
          <span aria-live="polite">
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
          type="button"
          id="confirm-pin"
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
