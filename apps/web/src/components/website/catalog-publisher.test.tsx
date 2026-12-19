import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { CatalogPublisher, type CmsProduct } from './catalog-publisher';

/**
 * Website → Products (UI audit 2026-12-17): on a phone the five-column table
 * hid Featured and the address off the side (5), and the published filter was
 * a native-looking picker where every other office list has pills (25).
 */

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

describe('Website → Products on a phone', () => {
  it('each product is a card with everything the table has — the table is md and up only', async () => {
    show();
    expect(screen.getByTestId('catalog-cards-skeleton').children).toHaveLength(10);
    expect(screen.getByTestId('catalog-table-skeleton').querySelectorAll('tr:first-child td')).toHaveLength(5);
    const card = await screen.findByTestId('cms-product-card');
    expect(screen.queryByTestId('catalog-cards-skeleton')).toBeNull();
    expect(screen.queryByTestId('catalog-table-skeleton')).toBeNull();
    expect(screen.getByTestId('cms-product-cards').className).toMatch(/(^|\s)md:hidden(\s|$)/);
    const table = screen.getByRole('table').parentElement!;
    expect(table.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(table.className).toMatch(/(^|\s)md:block(\s|$)/);

    expect(within(card).getByText('Q58 Max Headset')).toBeTruthy();
    expect(within(card).getByText('PRD-000029')).toBeTruthy();
    expect(within(card).getByText(en.website.stock.LOW_STOCK)).toBeTruthy();
    // Published, Featured and the address — the three the table pushed off the side.
    expect((within(card).getByRole('checkbox', { name: 'Publish Q58 Max Headset' }) as HTMLInputElement).checked).toBe(true);
    expect((within(card).getByRole('checkbox', { name: 'Feature Q58 Max Headset' }) as HTMLInputElement).checked).toBe(false);
    expect(within(card).getByText(en.website.catalog.feature)).toBeTruthy();
    expect(within(card).getByText(en.website.catalog.slug)).toBeTruthy();
    expect((within(card).getByLabelText('Shop address of Q58 Max Headset') as HTMLInputElement).value).toBe('q58-max-headset');
  });

  it('featuring from the card sends that one change and keeps everything else as it was', async () => {
    show();
    const card = await screen.findByTestId('cms-product-card');
    fireEvent.click(within(card).getByRole('checkbox', { name: 'Feature Q58 Max Headset' }));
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
