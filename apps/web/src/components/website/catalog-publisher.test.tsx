import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { openFilters } from '@/components/ui/list-filters.testing';
import en from '@/i18n/locales/en.json';
import { CatalogPublisher, type CmsProduct } from './catalog-publisher';

const get = vi.fn();
const put = vi.fn();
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
  it('says why a published product is not in the store, and only then', async () => {
    get.mockResolvedValue({ data: { data: [product({ inShop: false }), product({ id: 'b' }), product({ id: 'c', publishedOnWebsite: false, inShop: false })] } });
    show();
    await screen.findAllByTestId('cms-product-card');
    expect(screen.getAllByTestId('cms-needs-price')).toHaveLength(1);
  });

  it('uses one responsive grid with matching loading cards and direct editor links', async () => {
    show();
    expect(screen.getByTestId('catalog-cards-skeleton').children).toHaveLength(10);
    const card = await screen.findByTestId('cms-product-card');
    expect(screen.queryByTestId('catalog-cards-skeleton')).toBeNull();
    expect(within(card).getByRole('link').getAttribute('href')).toContain('/products/' + product().id + '/edit?from=website');
    expect(within(card).getByTestId('product-empty-image')).toBeTruthy();
    expect(within(card).getByText('Q58 Max Headset')).toBeTruthy();
    expect(within(card).getByText('PRD-000029')).toBeTruthy();
    expect(within(card).getByText(en.website.stock.LOW_STOCK)).toBeTruthy();
    expect(within(card).getByRole('switch').getAttribute('aria-checked')).toBe('true');
    expect(within(card).getByRole('button', { name: 'Feature Q58 Max Headset' }).getAttribute('aria-pressed')).toBe('false');
    expect(within(card).getByText('/p/q58-max-headset')).toBeTruthy();
    expect(within(card).queryByRole('textbox')).toBeNull();
  });

  it('shows the address of a product in the store without a way to change it', async () => {
    show();
    const card = await screen.findByTestId('cms-product-card');
    expect(within(card).getByText('/p/q58-max-headset').closest('button')).toBeNull();
    expect(within(card).queryByRole('button', { name: /Shop address/ })).toBeNull();
  });

  it('edits a hidden product\'s address only on request, validates and saves the normalized slug', async () => {
    get.mockResolvedValue({ data: { data: [product({ publishedOnWebsite: false })] } });
    show();
    const card = await screen.findByTestId('cms-product-card');
    fireEvent.click(within(card).getByText('/p/q58-max-headset'));
    const input = within(card).getByRole('textbox');
    fireEvent.change(input, { target: { value: 'bad slug' } });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(input, { target: { value: 'Q58-Max' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Save address' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/website/products/' + product().id, expect.objectContaining({ slug: 'q58-max' })));
  });

  it('publishes independently of featured status', async () => {
    show();
    fireEvent.click(await screen.findByRole('switch'));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/website/products/' + product().id, expect.objectContaining({ publishedOnWebsite: false, websiteFeatured: false })));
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

  it('featuring from the card sends that one change and keeps everything else as it was', async () => {
    show();
    const card = await screen.findByTestId('cms-product-card');
    fireEvent.click(within(card).getByRole('button', { name: 'Feature Q58 Max Headset' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    const [url, body] = put.mock.calls[0];
    expect(url).toBe('/website/products/44444444-4444-4444-8444-444444444444');
    expect(body).toMatchObject({ publishedOnWebsite: true, websiteFeatured: true, websitePriceVisibility: 'INHERIT' });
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

  it('a product whose star is taken off leaves the Featured list, and the empty list says it is the filter', async () => {
    let starred = true;
    get.mockImplementation((_url: string, cfg: { params: { featured?: string } }) =>
      Promise.resolve({ data: { data: cfg.params.featured === 'true' && !starred ? [] : [product({ websiteFeatured: starred })] } }));
    put.mockImplementation(() => { starred = false; return Promise.resolve({ data: { data: product() } }); });
    show();
    await screen.findByTestId('cms-product-card');
    openFilters();
    choose('cms-featured-filter', en.website.catalog.feature);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { featured: 'true' } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Feature Q58 Max Headset' }));
    await waitFor(() => expect(screen.queryByTestId('cms-product-card')).toBeNull());
    expect(screen.queryByText(en.website.catalog.noProducts)).toBeNull();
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
    choose('cms-published-filter', en.website.catalog.published);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/website/products', { params: { published: 'true', stock: 'IN_STOCK' } }));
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

describe('units kept for merchants', () => {
  const w = en.website.catalog.keepBack;
  const edit = 'Units of Q58 Max Headset kept for merchants: change';
  const field = 'Units of Q58 Max Headset kept for merchants';

  it('saves the number, and only a whole one from 0 to 100,000 that is new', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: edit }));
    const input = screen.getByRole('textbox', { name: field });
    const save = screen.getByRole<HTMLButtonElement>('button', { name: w.save });
    for (const bad of ['', '-5', '2.5', 'abc', '100001', '1e3']) {
      fireEvent.change(input, { target: { value: bad } });
      expect(save.disabled, bad).toBe(true);
      expect(input.getAttribute('aria-invalid'), bad).toBe('true');
      fireEvent.submit(input.closest('form')!);
    }
    fireEvent.change(input, { target: { value: '0' } });
    expect(save.disabled).toBe(true);
    expect(put).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '60' } });
    fireEvent.click(save);
    await waitFor(() => expect(put).toHaveBeenCalledWith('/website/products/' + product().id, expect.objectContaining({ websiteKeepBack: 60, websiteFeatured: false })));
  });

  it('says what the store can still sell, and when nothing is left for it', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ websiteKeepBack: 60, storeCanSell: 40 }),
      product({ id: 'b', websiteKeepBack: 60, onShelf: 60, storeCanSell: 0 }),
      product({ id: 'c' }),
    ] } });
    show();
    await screen.findAllByTestId('cms-product-card');
    expect(screen.getAllByTestId('cms-keep-back-left').map((e) => e.textContent)).toEqual([
      '100 in stock. The store can sell 40.',
      '60 in stock, all kept. The store shows it as out of stock.',
    ]);
    expect(screen.getAllByText('Kept for merchants: 60')).toHaveLength(2);
  });

  it('every card says how many are on the shelf, none and units kept for merchants included', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ onShelf: 1250, storeCanSell: 1250, stockBand: 'IN_STOCK' }),
      product({ id: 'b', websiteKeepBack: 60, onShelf: 60, storeCanSell: 0, stockBand: 'OUT_OF_STOCK' }),
      product({ id: 'c', onShelf: 0, storeCanSell: 0, stockBand: 'OUT_OF_STOCK' }),
    ] } });
    show();
    await screen.findAllByTestId('cms-product-card');
    expect(screen.getAllByTestId('cms-units').map((e) => e.textContent)).toEqual(['1,250 pcs', '60 pcs', '0 pcs']);
  });

  it('only out of stock is red', async () => {
    get.mockResolvedValue({ data: { data: [
      product({ stockBand: 'IN_STOCK' }), product({ id: 'b', stockBand: 'LOW_STOCK' }), product({ id: 'c', stockBand: 'OUT_OF_STOCK' }),
    ] } });
    show();
    const red = (await screen.findAllByText(/^(In stock|Low stock|Out of stock)$/)).filter((e) => e.className.includes('text-destructive'));
    expect(red.map((e) => e.textContent)).toEqual(['Out of stock']);
  });

  it('a change of another thing never touches the number', async () => {
    get.mockResolvedValue({ data: { data: [product({ websiteKeepBack: 60, storeCanSell: 40 })] } });
    show();
    fireEvent.click(await screen.findByRole('switch'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1]).not.toHaveProperty('websiteKeepBack');
  });
});

describe('an offer', () => {
  const w = en.website.catalog.offer;
  const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Offer on Q58 Max Headset: change' }));
  const url = `/website/products/${product().id}/offer`;
  const type = (label: string, value: string) => fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
  const save = () => screen.getByRole<HTMLButtonElement>('button', { name: w.save });

  it('starts from the price it has now, and saves both prices together', async () => {
    show();
    await open();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: w.new }).value).toBe('967');
    expect(save().disabled).toBe(true);
    type(w.old, '1,200');
    fireEvent.click(save());
    await waitFor(() => expect(put).toHaveBeenCalledWith(url, { oldPriceEgp: '1200', priceEgp: '967' }));
  });

  it('refuses an old price that is not higher, and no price at all', async () => {
    show();
    await open();
    for (const [old, now, said] of [['967', '967', w.notLower], ['900', '967', w.notLower], ['1200', '', w.needsPrice], ['1200', '0', w.needsPrice]]) {
      type(w.old, old);
      type(w.new, now);
      expect(screen.getByText(said), `${old} / ${now}`).toBeTruthy();
      expect(save().disabled).toBe(true);
      fireEvent.submit(save().closest('form')!);
    }
    expect(put).not.toHaveBeenCalled();
  });

  it('ends by clearing the old price', async () => {
    get.mockResolvedValue({ data: { data: [product({ oldPriceEgp: '1200.00', onOffer: true })] } });
    show();
    expect(await screen.findByText('Offer: 967 EGP instead of 1,200')).toBeTruthy();
    await open();
    type(w.old, '');
    fireEvent.click(save());
    await waitFor(() => expect(put).toHaveBeenCalledWith(url, { oldPriceEgp: null, priceEgp: '967' }));
  });

  it('says so when the price has caught up with the old one', async () => {
    get.mockResolvedValue({ data: { data: [product({ oldPriceEgp: '900.00' })] } });
    show();
    expect((await screen.findByTestId('cms-offer-over')).textContent).toContain('900 EGP');
    expect(screen.getByText(w.none)).toBeTruthy();
  });
});
