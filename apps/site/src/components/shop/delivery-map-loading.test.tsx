import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { messages, renderIntl } from '@/test/render';
import { DeliveryMap, type PinChoice } from './delivery-map';

/** The map's own code, still on its way until `arrive()`. */
const map = vi.hoisted(() => {
  let arrive = () => {};
  const here = new Promise<void>((done) => { arrive = done; });
  return { here, arrive: () => arrive() };
});
vi.mock('leaflet', async (real) => { await map.here; return real(); });
vi.mock('@/lib/places', async (real) => ({
  ...(await real<typeof import('@/lib/places')>()),
  findPlaces: async () => [
    { name: 'Nasr City', where: 'Cairo', point: { lat: 30.05, lng: 31.34 }, exact: false, zoom: 14 },
    { name: 'City Stars', where: 'Nasr City - Cairo', point: { lat: 30.07, lng: 31.35 }, exact: true, zoom: 17 },
  ],
}));

/** The search is on screen before the map is: what is picked then must not be lost without a word. */
it('a place picked while the map is still loading is kept for it', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const en = messages.en.deliveryMap;
  const pins: Record<string, PinChoice | null> = {};
  function One({ id }: { id: string }) {
    const [value, setValue] = useState<PinChoice | null>(null);
    pins[id] = value;
    return <div data-testid={id}><DeliveryMap value={value} onChange={setValue} /></div>;
  }
  renderIntl(<><One id="building" /><One id="area" /></>, 'en');
  for (const [id, name] of [['building', /City Stars/], ['area', /Nasr City Cairo/]] as const) {
    const one = within(screen.getByTestId(id));
    fireEvent.click(one.getByRole('button', { name: en.open }));
    expect(one.getByTestId('map-says')).toHaveTextContent(en.loading);
    fireEvent.change(one.getByRole('combobox'), { target: { value: 'nasr' } });
    fireEvent.click(await one.findByRole('option', { name }));
  }
  expect(pins.building).toEqual({ point: { lat: 30.07, lng: 31.35 }, confirmed: false });
  expect(pins.area).toBeNull();

  await act(async () => map.arrive());
  const [building, area] = ['building', 'area'].map((id) => screen.getByTestId(id));
  await waitFor(() => expect(building!.querySelector('.delivery-marker')).not.toBeNull());
  await waitFor(() => expect(within(area!).getByTestId('map-says')).toHaveTextContent(en.moved));
  expect(area!.querySelector('.delivery-marker')).toBeNull();
  // Opened at the area, close up; not on the whole of Cairo.
  expect(area!.querySelector<HTMLImageElement>('img.leaflet-tile')!.src).toMatch(/\/14\//);
  vi.unstubAllGlobals();
});
