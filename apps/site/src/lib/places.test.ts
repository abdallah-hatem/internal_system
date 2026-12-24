import { EGYPT_GOVERNORATES } from '@sf/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findPlaces, GOVERNORATE_CENTRE, readPlaces } from './places';

/** The two shapes Photon answered with on 2026-12-24, shortened. */
const street = { type: 'Feature', properties: { osm_key: 'highway', type: 'street', name: 'شارع عباس العقاد', locality: 'عمارات عثمان', district: 'مدينة نصر', city: 'القاهرة', state: 'القاهرة', countrycode: 'EG' }, geometry: { type: 'Point', coordinates: [31.337339, 30.0608005] } };
const area = { type: 'Feature', properties: { osm_key: 'place', type: 'district', name: 'Nasr City', city: 'Cairo', state: 'Cairo', countrycode: 'EG' }, geometry: { type: 'Point', coordinates: [31.342204, 30.052118] } };
const mall = { type: 'Feature', properties: { osm_key: 'shop', type: 'house', name: 'City Stars', district: 'Nasr City', city: 'Cairo', state: 'Cairo', countrycode: 'EG' }, geometry: { type: 'Point', coordinates: [31.3456, 30.0729] } };
const of = (...features: unknown[]) => ({ type: 'FeatureCollection', features });
const near = GOVERNORATE_CENTRE.CAI;
const answer = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

afterEach(() => vi.unstubAllGlobals());

describe('reading what the search answers', () => {
  it('a street and an area are where to look; a building takes the pin', () => {
    expect(readPlaces(of(street, area, mall))).toEqual([
      { name: 'شارع عباس العقاد', where: 'مدينة نصر - القاهرة', point: { lat: 30.0608, lng: 31.337339 }, exact: false, zoom: 16 },
      { name: 'Nasr City', where: 'Cairo', point: { lat: 30.052118, lng: 31.342204 }, exact: false, zoom: 14 },
      { name: 'City Stars', where: 'Nasr City - Cairo', point: { lat: 30.0729, lng: 31.3456 }, exact: true, zoom: 17 },
    ]);
  });

  it('leaves out other countries, places with no name, twins, and more than five', () => {
    const abroad = { ...area, properties: { ...area.properties, countrycode: 'SA' } };
    const nameless = { ...area, properties: { ...area.properties, name: undefined } };
    const many = Array.from({ length: 9 }, (_, i) => ({ ...area, properties: { ...area.properties, name: `Area ${i}` } }));
    expect(readPlaces(of(abroad, nameless, area, area))).toHaveLength(1);
    expect(readPlaces(of(...many))).toHaveLength(5);
  });

  it.each([['nothing', null], ['a page', '<html>'], ['no list', {}], ['holes', of(null, {}, { properties: area.properties }, { ...area, geometry: { coordinates: ['31', '30'] } })]])('%s is no places, not a crash', (_what, body) => {
    expect(readPlaces(body)).toEqual([]);
  });
});

describe('asking', () => {
  it('sends the words and the governorate, and nothing else', async () => {
    answer(of(area));
    await findPlaces('  nasr   city ', near, 'en', new AbortController().signal);
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    const sent = Object.fromEntries(new URL(String(url)).searchParams);
    expect(sent).toEqual({ q: 'nasr city', limit: '10', bbox: '24.7,21.9,36.9,31.8', lat: '30.0444', lon: '31.2357', lang: 'en' });
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'strict-origin' });
  });

  it('under three letters asks nobody; the same words twice ask once', async () => {
    answer(of(area));
    const go = (q: string) => findPlaces(q, near, 'ar', new AbortController().signal);
    expect(await go(' ab ')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    await go('الزمالك');
    await go('الزمالك');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('a refusal is an error, and is asked again next time', async () => {
    const go = () => findPlaces('المعادي', near, 'ar', new AbortController().signal);
    answer({}, 503);
    await expect(go()).rejects.toThrow('503');
    answer(of(area));
    expect(await go()).toHaveLength(1);
  });
});

it('every governorate we deliver to has its place on the map, inside Egypt and its own', () => {
  const spots = EGYPT_GOVERNORATES.map((g) => GOVERNORATE_CENTRE[g.code]);
  for (const { lat, lng } of spots) {
    expect(lat).toBeGreaterThan(21.9);
    expect(lat).toBeLessThan(31.8);
    expect(lng).toBeGreaterThan(24.7);
    expect(lng).toBeLessThan(36.9);
  }
  expect(new Set(spots.map((s) => `${s.lat},${s.lng}`)).size).toBe(EGYPT_GOVERNORATES.length);
});
