import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findPlaces, type Place } from '@/lib/places';
import { messages, renderIntl } from '@/test/render';
import { DeliveryMap, type PinChoice } from './delivery-map';

vi.mock('@/lib/places', async (real) => ({ ...(await real<typeof import('@/lib/places')>()), findPlaces: vi.fn() }));

it('identifies the store to OpenStreetMap without revealing the checkout path', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  try {
    const { container } = renderIntl(<DeliveryMap value={null} onChange={vi.fn()} />, 'en');
    fireEvent.click(screen.getByRole('button', { name: 'Pin on map' }));
    await waitFor(() => {
      const tile = container.querySelector<HTMLImageElement>('img.leaflet-tile');
      expect(tile?.src).toMatch(/^https:\/\/tile\.openstreetmap\.org\//);
      expect(tile?.referrerPolicy).toBe('strict-origin');
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

/** Owner 2026-12-24: "in picking location on map there should be a searchbar for user to search for his place right ?" */
describe('searching for a place', () => {
  const en = messages.en.deliveryMap;
  const area: Place = { name: 'Nasr City', where: 'Cairo', point: { lat: 30.05, lng: 31.34 }, exact: false, zoom: 14 };
  const mall: Place = { name: 'City Stars', where: 'Nasr City - Cairo', point: { lat: 30.07, lng: 31.35 }, exact: true, zoom: 17 };
  const submitted = vi.fn();
  let pin: PinChoice | null;

  function Checkout({ start = null, governorate }: { start?: PinChoice | null; governorate?: string }) {
    const [value, setValue] = useState<PinChoice | null>(start);
    pin = value;
    return (
      <form onSubmit={(e) => { e.preventDefault(); submitted(); }}>
        <DeliveryMap value={value} onChange={setValue} governorate={governorate} />
        <button type="submit">{'Place order'}</button>
      </form>
    );
  }
  async function open(props: Parameters<typeof Checkout>[0] = {}) {
    renderIntl(<Checkout {...props} />, 'en');
    fireEvent.click(screen.getByRole('button', { name: en.open }));
    await screen.findByText(en.hint);
    return { user: userEvent.setup(), box: screen.getByRole('combobox', { name: en.search }) };
  }

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.mocked(findPlaces).mockReset().mockResolvedValue([area, mall]);
    submitted.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a building takes the pin, and the buyer still confirms it', async () => {
    const { user, box } = await open();
    await user.type(box, 'city stars');
    await user.click(await screen.findByRole('option', { name: /City Stars/ }));
    expect(pin).toEqual({ point: mall.point, confirmed: false });
    expect(screen.getByRole('button', { name: en.confirm })).toBeVisible();
    expect(box).toHaveValue('City Stars');
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('an area only moves the map: no pin in the middle of a district', async () => {
    const { user, box } = await open();
    await user.type(box, 'nasr');
    await user.click(await screen.findByRole('option', { name: /Nasr City Cairo/ }));
    expect(pin).toBeNull();
    expect(screen.getByTestId('map-says')).toHaveTextContent(en.moved);
  });

  it('a pin already confirmed somewhere else does not stay when they move to another area', async () => {
    const { user, box } = await open({ start: { point: { lat: 31.2, lng: 29.9 }, confirmed: true } });
    await user.type(box, 'nasr');
    await user.click(await screen.findByRole('option', { name: /Nasr City Cairo/ }));
    expect(pin).toBeNull();
    expect(screen.queryByText(new RegExp(en.confirmed))).toBeNull();
  });

  it('Enter never places the order: it takes the first result, and with none it does nothing', async () => {
    const { user, box } = await open();
    await user.type(box, 'na{Enter}');
    expect(findPlaces).not.toHaveBeenCalled();
    await user.type(box, 'sr');
    await screen.findAllByRole('option');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(pin?.point).toEqual(mall.point);
    await user.type(box, ' x');
    await screen.findAllByRole('option');
    await user.keyboard('{Enter}');
    expect(pin).toBeNull();
    expect(submitted).not.toHaveBeenCalled();
  });

  it('typing asks once, when it stops; an answer to older words is never shown', async () => {
    let late: (p: Place[]) => void = () => {};
    const { user, box } = await open();
    vi.mocked(findPlaces).mockImplementationOnce(() => new Promise((done) => { late = done; }));
    await user.type(box, 'nasr');
    await waitFor(() => expect(findPlaces).toHaveBeenCalledTimes(1));
    vi.mocked(findPlaces).mockResolvedValue([mall]);
    await user.type(box, ' city stars');
    late([area]);
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent('City Stars');
    expect(findPlaces).toHaveBeenCalledTimes(2);
  });

  it('Enter that ends a composed word does not place the order either', async () => {
    const { user, box } = await open();
    await user.type(box, 'nasr');
    await screen.findAllByRole('option');
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true });
    fireEvent(box, enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(pin).toBeNull();
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('tells a screen reader how many places were found', async () => {
    const { user, box } = await open();
    await user.type(box, 'nasr');
    await screen.findAllByRole('option');
    expect(screen.getAllByRole('status').map((s) => s.textContent)).toContain('2 places found');
  });

  it('a search that never answers is given up on, and its late answer is not shown', async () => {
    let late: (p: Place[]) => void = () => {};
    vi.mocked(findPlaces).mockImplementation(() => new Promise((done) => { late = done; }));
    const { box } = await open();
    vi.useFakeTimers();
    try {
      fireEvent.change(box, { target: { value: 'nasr' } });
      act(() => { vi.advanceTimersByTime(500); });
      expect(screen.getByText(en.searching)).toBeVisible();
      act(() => { vi.advanceTimersByTime(8000); });
      expect(screen.getByText(en.searchFailed)).toBeVisible();
      expect(vi.mocked(findPlaces).mock.calls[0]![3].aborted).toBe(true);
      await act(async () => late([area]));
      expect(screen.queryByRole('option')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['nothing found', () => Promise.resolve([]), en.searchNone],
    ['the search is down', () => Promise.reject(new Error('503')), en.searchFailed],
  ])('%s: says what to do, and the map still works', async (_what, reply, said) => {
    vi.mocked(findPlaces).mockImplementation(reply);
    const { user, box } = await open();
    await user.type(box, 'nowhere');
    expect(await screen.findByText(said)).toBeVisible();
    expect(screen.getByRole('button', { name: en.gps })).toBeEnabled();
    expect(document.querySelector('.pin-map .leaflet-tile-pane')).not.toBeNull();
  });

  it.each([['ALX', { lat: 31.2001, lng: 29.9187 }], ['', { lat: 30.0444, lng: 31.2357 }], ['??', { lat: 30.0444, lng: 31.2357 }]])('looks first in the governorate chosen (%j)', async (governorate, near) => {
    const { user, box } = await open({ governorate });
    await user.type(box, 'fouad');
    await screen.findAllByRole('option');
    expect(vi.mocked(findPlaces).mock.calls[0]![1]).toEqual(near);
  });

  /** Owner 2026-12-27: "i click it nothing happens … there must be some sort of feedback". */
  describe('use my location', () => {
    type Ask = Parameters<Geolocation['getCurrentPosition']>;
    const ask = vi.fn<(...a: Ask) => void>();
    const agent = (userAgent: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    const here = { coords: { latitude: 30.0123456, longitude: 31.2 } } as GeolocationPosition;
    const refuse = (code: number) => ask.mockImplementation((_ok, no) => no!({ code } as GeolocationPositionError));
    const gps = () => fireEvent.click(screen.getByRole('button', { name: en.gps }));

    beforeEach(() => {
      ask.mockReset();
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: ask } });
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'geolocation');
      vi.restoreAllMocks();
    });

    it.each([
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)', en.location.iphone],
      ['Mozilla/5.0 (Linux; Android 16; SM-S931B)', en.location.android],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', en.location.computer],
    ])('blocked: says so under the button, with the steps for %s', async (ua, steps) => {
      agent(ua);
      refuse(1);
      await open();
      gps();
      const help = screen.getByRole('alert');
      expect(help).toHaveTextContent(en.location.blocked);
      expect(help).toHaveTextContent(steps);
      expect(screen.getByRole('button', { name: en.gps }).compareDocumentPosition(help)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(pin).toBeNull();
    });

    it.each([[2, en.location.none], [3, en.location.slow]])('refusal %i is not called blocked, and no settings are sent for', async (code, said) => {
      refuse(code);
      await open();
      gps();
      expect(screen.getByRole('alert')).toHaveTextContent(said);
      expect(screen.getByRole('alert')).not.toHaveTextContent(en.location.computer);
    });

    it('a browser with no location at all says something too', async () => {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
      await open();
      gps();
      expect(screen.getByRole('alert')).toHaveTextContent(en.location.none);
    });

    it('allowed on the second try: the words go and the pin comes', async () => {
      refuse(1);
      await open();
      gps();
      ask.mockImplementation((ok) => ok(here));
      gps();
      expect(screen.getByRole('alert')).toBeEmptyDOMElement();
      expect(pin).toEqual({ point: { lat: 30.012346, lng: 31.2 }, confirmed: false });
    });

    it("a question closed without an answer does not leave it locating for ever, and a late yes still counts", async () => {
      await open();
      vi.useFakeTimers();
      try {
        gps();
        expect(screen.getByRole('button', { name: en.busy })).toBeDisabled();
        act(() => { vi.advanceTimersByTime(15_000); });
        expect(screen.getByRole('alert')).toHaveTextContent(en.location.slow);
        expect(screen.getByRole('button', { name: en.gps })).toBeEnabled();
        act(() => ask.mock.calls[0]![0](here));
        expect(pin?.point.lng).toBe(31.2);
        expect(screen.getByRole('alert')).toBeEmptyDOMElement();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
