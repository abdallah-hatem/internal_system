import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { address, useAddress } from '@/test/address';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { openFilters } from '@/components/ui/list-filters.testing';
import en from '@/i18n/locales/en.json';
import { CatalogPublisher, type CmsProduct } from './catalog-publisher';

const get = vi.fn();
const put = vi.fn();
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => window.location.pathname,
  useSearchParams: () => useAddress(),
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, cfg: unknown) => get(url, cfg),
    put: (url: string, body: unknown) => put(url, body),
  },
}));

const product = (over: Partial<CmsProduct> = {}): CmsProduct => ({
  id: '44444444-4444-4444-8444-444444444444',
  sku: 'PRD-000029',
  slug: 'q58-max-headset',
  name: 'Q58 Max Headset',
  nameAr: null,
  categoryName: 'Headsets',
  categoryNameAr: null,
  publishedOnWebsite: true,
  inShop: true,
  websiteFeatured: false,
  websiteSortOrder: 0,
  storePriceEgp: '967.00',
  oldPriceEgp: null,
  onOffer: false,
  websiteKeepBack: 0,
  onShelf: 100,
  storeCanSell: 100,
  websiteBadgeEn: null,
  websiteBadgeAr: null,
  websitePriceVisibility: 'INHERIT',
  websiteGalleryUrls: [],
  stockBand: 'LOW_STOCK',
  ...over,
});

beforeEach(() => {
  window.history.replaceState(null, '', '/en/website');
  get.mockReset();
  put.mockReset();
  get.mockResolvedValue({ data: { data: [product()] } });
  put.mockImplementation((_url: string, body: object) => Promise.resolve({ data: { data: { ...product(), ...body } } }));
});
afterEach(cleanup);

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <CatalogPublisher />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe('Website catalog', () => {
  const cards = () => screen.findAllByTestId('cms-product-card');

  it('says what is on the way, and when nothing is (owner 2026-12-30)', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ coming: { place: 'TO_EGYPT', pieces: 60, since: '2026-11-20', sinceOrdered: false, more: 0 } }),
      product({ id: '55555555-5555-4555-8555-555555555555', coming: null }),
    ] } });
    show();
    const said = (await cards()).map((c) => within(c).getByTestId('coming').textContent);
    expect(said[0]).toContain('60 on the way to Egypt');
    expect(said[1]).toBe('Nothing on the way');
  });

  it('shows a card per product that opens its details, with matching loading cards', async () => {
    show();
    expect(screen.getByTestId('catalog-cards-skeleton').children).toHaveLength(10);
    const [card] = await cards();
    expect(screen.queryByTestId('catalog-cards-skeleton')).toBeNull();
    expect(card.getAttribute('href')).toContain('/products/' + product().id + '/edit?from=website');
    expect(within(card).getByTestId('product-empty-image')).toBeTruthy();
    expect(within(card).getByText('Q58 Max Headset')).toBeTruthy();
    expect(within(card).getByText(en.website.stock.LOW_STOCK)).toBeTruthy();
    expect(within(card).getByTestId('cms-price').textContent).toBe('967 EGP');
  });

  it('is for reading only: nothing in it to press or type, and no web address', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ oldPriceEgp: '1200.00', onOffer: true, websiteFeatured: true, websiteKeepBack: 5, storeCanSell: 95 }),
      product({ id: 'b', publishedOnWebsite: false, inShop: false, storePriceEgp: null }),
    ] } });
    show();
    for (const card of await cards()) {
      expect(card.querySelectorAll('button, input, a, [role="switch"]')).toHaveLength(0);
      expect(card.textContent).not.toContain('/p/');
      expect(card.textContent).not.toContain('q58-max-headset');
    }
    expect(put).not.toHaveBeenCalled();
  });

  it('says where each one stands, and that one with no price needs it', async () => {
    get.mockResolvedValue({ data: { data: [
      product(),
      product({ id: 'b', publishedOnWebsite: false, inShop: false }),
      product({ id: 'c', inShop: false, storePriceEgp: null }),
    ] } });
    show();
    await cards();
    const c = en.website.catalog;
    expect(screen.getAllByTestId('cms-place').map((e) => e.textContent)).toEqual([c.inStore, c.hidden, c.needsPrice]);
    expect(screen.getAllByTestId('cms-price').map((e) => e.textContent)).toEqual(['967 EGP', '967 EGP', c.noPrice]);
  });

  it('shows the old price only while the store does', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ oldPriceEgp: '1200.50', onOffer: true }),
      product({ id: 'b', oldPriceEgp: '900.00', onOffer: false }),
    ] } });
    show();
    await cards();
    expect(screen.getAllByTestId('cms-price').map((e) => e.textContent)).toEqual(['967 EGP1,200.5Offer', '967 EGP']);
  });

  it('stars the featured ones only', async () => {
    get.mockResolvedValue({ data: { data: [product({ websiteFeatured: true }), product({ id: 'b' })] } });
    show();
    const [starred, plain] = await cards();
    expect(within(starred).getByRole('img', { name: en.website.catalog.feature })).toBeTruthy();
    expect(within(plain).queryByRole('img', { name: en.website.catalog.feature })).toBeNull();
  });

  it('debounces typed search and sends the final term to the API', async () => {
    show();
    await screen.findByTestId('cms-product-card');
    const input = screen.getByPlaceholderText(en.website.catalog.search);
    fireEvent.change(input, { target: { value: 'q' } });
    fireEvent.change(input, { target: { value: 'q58' } });
    expect(get).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { search: 'q58' } }));
    expect(get).toHaveBeenCalledTimes(2);
  });

  // GitHub, 2026-12-31: the press sent the search and the cards went away under the finger. The tap was lost.
  it('the cards stay while the next answer comes, so a tap right after typing still opens one', async () => {
    show();
    const card = await screen.findByTestId('cms-product-card');
    let answer!: (v: unknown) => void;
    get.mockReturnValueOnce(new Promise((done) => (answer = done)));
    fireEvent.change(screen.getByPlaceholderText(en.website.catalog.search), { target: { value: 'q58' } });
    fireEvent.pointerDown(card);
    expect(get).toHaveBeenCalledTimes(1);
    // Sent, by typing at rest or by a click: the cards of the answer before stay until the next one is here.
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { search: 'q58' } }));
    expect(card.isConnected).toBe(true);
    answer({ data: { data: [product({ name: 'Only this one' })] } });
    expect(await screen.findByText('Only this one')).toBeTruthy();
  });

  it('nothing matches: the card list says so too, not a blank screen', async () => {
    get.mockResolvedValue({ data: { data: [] } });
    show();
    await waitFor(() => expect(within(screen.getByTestId('cms-product-cards')).getByText(en.website.catalog.noProducts)).toBeTruthy());
  });
});

describe('the published filter', () => {
  it('is three pills, All pressed, each sending its own filter — not a picker', async () => {
    show();
    await screen.findByTestId('cms-product-card');
    openFilters();
    const pills = screen.getByTestId('cms-published-filter');
    expect(pills.getAttribute('role')).toBe('group');
    expect(pills.querySelector('select')).toBeNull();
    const [all, published, hidden] = within(pills).getAllByRole('button');
    expect([all.textContent, published.textContent, hidden.textContent]).toEqual([
      en.website.catalog.all,
      en.website.catalog.published,
      en.website.catalog.hidden,
    ]);
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(get).toHaveBeenLastCalledWith('/website/products', { params: {} });

    fireEvent.click(hidden);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { published: 'false' } }));
    expect(hidden.getAttribute('aria-pressed')).toBe('true');
    expect(all.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('the featured filter', () => {
  const choose = (group: string, name: string) => fireEvent.click(within(screen.getByTestId(group)).getByRole('button', { name }));

  it('sends its own filter, together with the published one, and Clear all resets both', async () => {
    show();
    await screen.findByTestId('cms-product-card');
    openFilters();
    choose('cms-featured-filter', en.website.catalog.feature);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { featured: 'true' } }));
    choose('cms-published-filter', en.website.catalog.hidden);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { published: 'false', featured: 'true' } }));
    choose('cms-featured-filter', en.website.catalog.notFeatured);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { published: 'false', featured: 'false' } }));
    fireEvent.click(screen.getAllByRole('button', { name: en.common.clearAll })[0]);
    await waitFor(() => expect(within(screen.getByTestId('cms-featured-filter')).getByRole('button', { name: en.website.catalog.all }).getAttribute('aria-pressed')).toBe('true'));
    expect(within(screen.getByTestId('cms-published-filter')).getByRole('button', { name: en.website.catalog.all }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the stock filter', () => {
  const choose = (group: string, name: string) => fireEvent.click(within(screen.getByTestId(group)).getByRole('button', { name }));
  const w = en.website.stock;

  it('sends the tag the cards show, together with the others, and Clear all resets it', async () => {
    show();
    await screen.findByTestId('cms-product-card');
    openFilters();
    for (const band of ['OUT_OF_STOCK', 'LOW_STOCK', 'IN_STOCK'] as const) {
      choose('cms-stock-filter', w[band]);
      await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { stock: band } }));
    }
    // Both at once: everything that can be sold (owner 2026-12-30).
    choose('cms-stock-filter', en.website.catalog.inAndLowStock);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { stock: 'IN_STOCK,LOW_STOCK' } }));
    choose('cms-published-filter', en.website.catalog.published);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { published: 'true', stock: 'IN_STOCK,LOW_STOCK' } }));
    fireEvent.click(screen.getAllByRole('button', { name: en.common.clearAll })[0]);
    await waitFor(() => expect(within(screen.getByTestId('cms-stock-filter')).getByRole('button', { name: en.website.catalog.all }).getAttribute('aria-pressed')).toBe('true'));
  });

  it('none out of stock: the empty list says it is the filter, not that there are no products', async () => {
    get.mockImplementation((_url: string, cfg: { params: { stock?: string } }) => Promise.resolve({ data: { data: cfg.params.stock ? [] : [product()] } }));
    show();
    await screen.findByTestId('cms-product-card');
    openFilters();
    choose('cms-stock-filter', w.OUT_OF_STOCK);
    await waitFor(() => expect(screen.queryByTestId('cms-product-card')).toBeNull());
    expect(screen.queryByText(en.website.catalog.noProducts)).toBeNull();
  });
});

describe('the filters are in the address (owner 2026-12-30)', () => {
  const choose = (group: string, name: string) => fireEvent.click(within(screen.getByTestId(group)).getByRole('button', { name }));
  const pressed = (group: string) =>
    within(screen.getByTestId(group)).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
  const c = en.website.catalog;

  it('each one, and the search; a refresh shows the same list, and its first request already asks for it', async () => {
    show();
    await screen.findByTestId('cms-product-card');
    openFilters();
    choose('cms-stock-filter', c.inAndLowStock);
    choose('cms-published-filter', c.published);
    fireEvent.change(screen.getByPlaceholderText(c.search), { target: { value: 'q58' } });
    await waitFor(() => expect(address()).toBe('/en/website?stock=in-low&published=true&q=q58'));

    cleanup();
    get.mockClear();
    show();
    await screen.findByTestId('cms-product-card');
    expect(get.mock.calls).toEqual([['/website/products', { params: { search: 'q58', published: 'true', stock: 'IN_STOCK,LOW_STOCK' } }]]);
    expect(screen.getByPlaceholderText<HTMLInputElement>(c.search).value).toBe('q58');
    openFilters();
    expect([pressed('cms-stock-filter'), pressed('cms-published-filter'), pressed('cms-featured-filter')]).toEqual([[c.inAndLowStock], [c.published], [c.all]]);
  });

  it('a product opened from a narrowed list carries it along, to come back to', async () => {
    window.history.replaceState(null, '', '/en/website?stock=out&q=q58');
    show();
    const card = await screen.findByTestId('cms-product-card');
    expect(card.getAttribute('href')).toContain('/products/' + product().id + '/edit?from=website&stock=out&q=q58');
  });

  it('a made-up value asks for nothing and says nothing is on', async () => {
    window.history.replaceState(null, '', '/en/website?stock=maybe&published=perhaps');
    show();
    await screen.findByTestId('cms-product-card');
    expect(get).toHaveBeenLastCalledWith('/website/products', { params: {} });
    expect(screen.queryByRole('button', { name: en.common.clearAll })).toBeNull();
  });

  it('Clear all empties the address of them, and only of them', async () => {
    window.history.replaceState(null, '', '/en/website?section=brand&featured=true&q=q58');
    show();
    await screen.findByTestId('cms-product-card');
    fireEvent.click(screen.getAllByRole('button', { name: en.common.clearAll })[0]);
    expect(address()).toBe('/en/website?section=brand');
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: {} }));
  });
});

describe('units', () => {
  it('says how many the store may sell only where some are kept for merchants', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ websiteKeepBack: 60, storeCanSell: 40 }),
      product({ id: 'b', websiteKeepBack: 60, onShelf: 60, storeCanSell: 0 }),
      product({ id: 'c' }),
    ] } });
    show();
    await screen.findAllByTestId('cms-product-card');
    expect(screen.getAllByTestId('cms-kept').map((e) => e.textContent)).toEqual([
      '40 for the store, 60 kept for merchants',
      '0 for the store, 60 kept for merchants',
    ]);
  });

  it('every card says how many are on the shelf, none and units kept for merchants included', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ onShelf: 1250, storeCanSell: 1250, stockBand: 'IN_STOCK' }),
      product({ id: 'b', websiteKeepBack: 60, onShelf: 60, storeCanSell: 0, stockBand: 'OUT_OF_STOCK' }),
      product({ id: 'c', onShelf: 0, storeCanSell: 0, stockBand: 'OUT_OF_STOCK' }),
    ] } });
    show();
    await screen.findAllByTestId('cms-product-card');
    expect(screen.getAllByTestId('cms-units').map((e) => e.textContent)).toEqual(['1,250 units', '60 units', '0 units']);
  });

  it('only out of stock is red', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ stockBand: 'IN_STOCK' }), product({ id: 'b', stockBand: 'LOW_STOCK' }), product({ id: 'c', stockBand: 'OUT_OF_STOCK' }),
    ] } });
    show();
    const red = (await screen.findAllByText(/^(In stock|Low stock|Out of stock)$/)).filter((e) => e.className.includes('text-destructive'));
    expect(red.map((e) => e.textContent)).toEqual(['Out of stock']);
  });
});
