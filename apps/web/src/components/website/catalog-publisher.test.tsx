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

  it('edits an address only on request, validates and saves the normalized slug', async () => {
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
