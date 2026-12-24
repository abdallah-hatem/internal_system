import type { DeliveryPin, GovernorateCode } from '@sf/shared';
import type { Locale } from '@/i18n/routing';

/**
 * Finding a place by name for the delivery map: Photon, the free search over the same OpenStreetMap data the map draws.
 *
 * The buyer's own browser asks it, as it already asks for the map's pictures. Not our API: Photon blocks an address that
 * asks too often, and from one server that would be every buyer at once. It is sent what was typed and the governorate's
 * centre; never the buyer's name, phone or the checkout's address.
 */
const PHOTON = 'https://photon.komoot.io/api/';
/** Egypt, west,south,east,north. */
const EGYPT = '24.7,21.9,36.9,31.8';
export const PLACE_MIN_CHARS = 3;
const MOST = 5;

/** Where the map opens and the search looks first: the governorate's main city. */
export const GOVERNORATE_CENTRE: Record<GovernorateCode, DeliveryPin> = {
  CAI: { lat: 30.0444, lng: 31.2357 },
  GIZ: { lat: 30.0131, lng: 31.2089 },
  ALX: { lat: 31.2001, lng: 29.9187 },
  QAL: { lat: 30.466, lng: 31.1848 },
  SHR: { lat: 30.5877, lng: 31.502 },
  DAK: { lat: 31.0409, lng: 31.3785 },
  GHR: { lat: 30.7865, lng: 31.0004 },
  MNF: { lat: 30.5503, lng: 31.0106 },
  BEH: { lat: 31.0341, lng: 30.4682 },
  KFS: { lat: 31.1107, lng: 30.9388 },
  DAM: { lat: 31.4175, lng: 31.8144 },
  PTS: { lat: 31.2653, lng: 32.3019 },
  ISM: { lat: 30.5965, lng: 32.2715 },
  SUZ: { lat: 29.9668, lng: 32.5498 },
  FYM: { lat: 29.3084, lng: 30.8428 },
  BNS: { lat: 29.0661, lng: 31.0994 },
  MNA: { lat: 28.0871, lng: 30.7618 },
  AST: { lat: 27.1809, lng: 31.1837 },
  SHG: { lat: 26.5591, lng: 31.6957 },
  QNA: { lat: 26.1551, lng: 32.716 },
  LXR: { lat: 25.6872, lng: 32.6396 },
  ASN: { lat: 24.0889, lng: 32.8998 },
  RSE: { lat: 27.2579, lng: 33.8116 },
  WAD: { lat: 25.4514, lng: 30.5467 },
  MTR: { lat: 31.3543, lng: 27.2373 },
  NSI: { lat: 31.1325, lng: 33.8033 },
  SSI: { lat: 27.9158, lng: 34.33 },
};

export interface Place {
  name: string;
  /** What tells it from its namesakes: the district, the city, the governorate. */
  where: string;
  point: DeliveryPin;
  /** One building or shop: the pin can go on it. An area or a street is only where to look. */
  exact: boolean;
  zoom: number;
}

const ZOOM: Record<string, number> = { house: 17, street: 16, locality: 15, district: 14, city: 12, county: 11, state: 9 };

type Feature = { properties?: Record<string, unknown>; geometry?: { coordinates?: unknown } };

/** Photon's answer as places: in Egypt, named, each told apart, at most five. Anything malformed is left out. */
export function readPlaces(body: unknown): Place[] {
  const features = (body as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const f of features as Feature[]) {
    const p = f?.properties ?? {};
    const word = (k: string) => (typeof p[k] === 'string' ? (p[k] as string).trim() : '');
    const at = f?.geometry?.coordinates;
    const [lng, lat] = Array.isArray(at) ? (at as unknown[]) : [];
    const name = word('name') || [word('housenumber'), word('street')].filter(Boolean).join(' ');
    if (word('countrycode') !== 'EG' || !name || typeof lat !== 'number' || typeof lng !== 'number') continue;
    const where = [...new Set([word('district') || word('locality'), word('city'), word('state')])].filter((w) => w && w !== name).join(' - ');
    const key = `${name}|${where}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const type = word('type');
    places.push({ name, where, point: { lat: +lat.toFixed(6), lng: +lng.toFixed(6) }, exact: type === 'house', zoom: ZOOM[type] ?? 14 });
    if (places.length === MOST) break;
  }
  return places;
}

const answers = new Map<string, Place[]>();

/** Throws when the search cannot answer: the buyer is told to tap the map instead. */
export async function findPlaces(typed: string, near: DeliveryPin, locale: Locale, signal: AbortSignal): Promise<Place[]> {
  const q = typed.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (q.length < PLACE_MIN_CHARS) return [];
  // `default` is the name on the ground, in Arabic here.
  const query = new URLSearchParams({ q, limit: '10', bbox: EGYPT, lat: String(near.lat), lon: String(near.lng), lang: locale === 'en' ? 'en' : 'default' }).toString();
  const known = answers.get(query);
  if (known) return known;
  const res = await fetch(`${PHOTON}?${query}`, { signal, credentials: 'omit', referrerPolicy: 'strict-origin' });
  if (!res.ok) throw new Error(`Place search answered ${res.status}`);
  const places = readPlaces(await res.json());
  answers.set(query, places);
  return places;
}
