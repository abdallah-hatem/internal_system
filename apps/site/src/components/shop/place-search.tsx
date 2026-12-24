'use client';

import type { DeliveryPin } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import type { Locale } from '@/i18n/routing';
import { findPlaces, PLACE_MIN_CHARS, type Place } from '@/lib/places';

const WAIT = 450;

/**
 * The search above the delivery map. It sits inside the checkout form, so Enter never leaves it: it takes the first
 * result, or does nothing.
 */
export function PlaceSearch({ near, onPick }: { near: DeliveryPin; onPick: (place: Place) => void }) {
  const t = useTranslations('deliveryMap');
  const locale = useLocale() as Locale;
  const id = useId();
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const [places, setPlaces] = useState<Place[]>([]);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | null>(null);

  function stop() {
    clearTimeout(timer.current);
    request.current?.abort();
    request.current = null;
  }
  useEffect(() => stop, []);

  function type(next: string) {
    stop();
    setText(next);
    setPlaces([]);
    setActive(-1);
    if (next.trim().length < PLACE_MIN_CHARS) return setState('idle');
    setState('busy');
    timer.current = setTimeout(() => {
      const mine = new AbortController();
      request.current = mine;
      findPlaces(next, near, locale, mine.signal).then(
        (found) => {
          if (mine.signal.aborted) return;
          setPlaces(found);
          setState('done');
        },
        () => {
          if (!mine.signal.aborted) setState('failed');
        },
      );
    }, WAIT);
  }

  function pick(place: Place) {
    stop();
    setText(place.name);
    setPlaces([]);
    setActive(-1);
    setState('idle');
    onPick(place);
  }

  const open = places.length > 0;
  const said = state === 'busy' ? t('searching') : state === 'failed' ? t('searchFailed') : state === 'done' && !open ? t('searchNone') : '';
  return (
    <div className="place-search">
      <label htmlFor={`${id}-q`}>{t('search')}</label>
      <div className="in">
        <Icon name="search" />
        <input
          id={`${id}-q`}
          dir="auto"
          type="text"
          role="combobox"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={80}
          placeholder={t('searchPlaceholder')}
          value={text}
          onChange={(e) => type(e.target.value)}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              const place = places[Math.max(active, 0)];
              if (place) pick(place);
            } else if (e.key === 'Escape' && open) {
              e.preventDefault();
              setPlaces([]);
              setActive(-1);
              setState('idle');
            } else if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive((active + step + places.length + (active < 0 && step < 0 ? 1 : 0)) % places.length);
            }
          }}
        />
      </div>
      <p className="place-said" role="status">{said}</p>
      <ul id={`${id}-list`} role="listbox" aria-label={t('searchResults')} hidden={!open}>
        {places.map((place, i) => (
          <li key={`${place.name}|${place.where}`} id={`${id}-${i}`} role="option" aria-selected={i === active} onClick={() => pick(place)}>
            <Icon name="pin" />
            <span>
              <b dir="auto">{place.name}</b>{' '}
              {place.where && <small dir="auto">{place.where}</small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
