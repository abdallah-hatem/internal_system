'use client';

import type { DeliveryPin } from '@sf/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import type { Locale } from '@/i18n/routing';
import { reveal } from '@/lib/in-view';
import { findPlaces, PLACE_MIN_CHARS, type Place } from '@/lib/places';

const WAIT = 450;
/** Past this it is not coming: say so, and leave the buyer to the map. */
const GIVE_UP = 8000;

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
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);

  function stop() {
    clearTimeout(timer.current);
    request.current?.abort();
    request.current = null;
  }
  useEffect(() => stop, []);

  // On a phone the results open under the checkout's bar, or under the keyboard.
  useEffect(() => {
    if (places.length > 0 && root.current && window.matchMedia?.('(max-width: 899.98px)').matches) reveal(root.current, 'top');
  }, [places]);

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
      timer.current = setTimeout(() => {
        mine.abort();
        setState('failed');
      }, GIVE_UP);
      findPlaces(next, near, locale, mine.signal).then(
        (found) => {
          if (mine.signal.aborted) return;
          clearTimeout(timer.current);
          setPlaces(found);
          setState('done');
        },
        () => {
          if (mine.signal.aborted) return;
          clearTimeout(timer.current);
          setState('failed');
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
    // On a phone the keyboard covers the map they have just moved.
    if (window.matchMedia?.('(pointer: coarse)').matches) box.current?.blur();
    onPick(place);
  }

  const open = places.length > 0;
  const said = state === 'busy' ? t('searching') : state === 'failed' ? t('searchFailed') : open ? t('searchFound', { count: places.length }) : state === 'done' ? t('searchNone') : '';
  return (
    <div className="place-search" ref={root}>
      <label htmlFor={`${id}-q`}>{t('search')}</label>
      <div className="in">
        <Icon name="search" />
        <input
          ref={box}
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
            // First, and whatever else is true: Enter here never sends the order, not even one that ends a composed word.
            if (e.key === 'Enter') e.preventDefault();
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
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
      <p className={open ? 'sr-only' : 'place-said'} role="status">{said}</p>
      <ul id={`${id}-list`} role="listbox" aria-label={t('searchResults')} hidden={!open}>
        {places.map((place, i) => (
          <li key={`${place.name}|${place.where}`} id={`${id}-${i}`} role="option" aria-selected={i === active} onClick={() => pick(place)}>
            <Icon name="pin" />
            <span>
              <b><bdi>{place.name}</bdi></b>{' '}
              {place.where && <small><bdi>{place.where}</bdi></small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
