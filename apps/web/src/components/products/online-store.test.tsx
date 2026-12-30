import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import type { CmsProduct } from '@/components/website/catalog-publisher';
import { ProductEditorPage } from './product-editor-page';

/** The "Online store" part of a product's details: the one place its price, offer, kept units and address change. */

const state = vi.hoisted(() => ({ query: 'from=website', replace: vi.fn(), put: vi.fn(), store: vi.fn() }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { id: 'u', role: 'CORE_PARTNER' }, isLoading: false }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(state.query) }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ replace: state.replace }),
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, cfg?: unknown) => {
      if (url === '/products/p-1') return Promise.resolve({ data: { data: product } });
      if (url === '/website/products') return state.store(cfg);
      return Promise.resolve({ data: { data: [] } });
    },
    put: state.put,
    post: () => new Promise(() => {}),
  },
}));

const product = {
  id: 'p-1', sku: 'PRD-1', name: 'Y20 MAX', slug: 'y20-max', categoryId: null, category: null,
  listPrices: { B2C: { amount: '1490.00', currency: 'EGP', source: 'SET' } },
};
const row = (over: Partial<CmsProduct> = {}) => ({
  id: 'p-1', sku: 'PRD-1', slug: 'y20-max', name: 'Y20 MAX', publishedOnWebsite: true, inShop: true,
  websiteFeatured: true, websiteSortOrder: 7, websiteKeepBack: 0, storePriceEgp: '1490.00', oldPriceEgp: null,
  onOffer: false, onShelf: 10, storeCanSell: 10, websiteBadgeEn: 'New', websiteBadgeAr: 'جديد',
  websitePriceVisibility: 'HIDE', websiteGalleryUrls: ['https://a.example/1.jpg'], ...over,
});
const w = en.productEditor.store;
const settings = '/website/products/p-1';
const offer = settings + '/offer';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  state.query = 'from=website';
  state.replace.mockReset();
  state.put.mockReset().mockResolvedValue({ data: {} });
  state.store.mockReset();
  has(row());
});
afterEach(cleanup);

const has = (...rows: object[]) => state.store.mockResolvedValue({ data: { data: rows } });
async function open() {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider><ProductEditorPage productId="p-1" /></ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return within(await screen.findByTestId('online-store'));
}
const field = (label: string) => screen.getByRole<HTMLInputElement>('textbox', { name: label });
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const save = () => fireEvent.click(within(screen.getByRole('contentinfo')).getByRole('button', { name: en.common.save }));
const sent = (url: string) => state.put.mock.calls.filter(([u]) => u === url).map(([, body]) => body);
const done = () => waitFor(() => expect(state.replace).toHaveBeenCalledWith('/website'));

describe('the way back to the Website list', () => {
  it('returns to it as it was, saved or not', async () => {
    state.query = 'from=website&stock=in-low&q=q58';
    await open();
    fireEvent.click(screen.getByTestId('back-link'));
    expect(state.replace).toHaveBeenLastCalledWith('/website?stock=in-low&q=q58');
    state.replace.mockClear();
    save();
    await waitFor(() => expect(state.replace).toHaveBeenCalledWith('/website?stock=in-low&q=q58'));
  });
});

describe('what is saved', () => {
  it('nothing of the store when nothing of it changed', async () => {
    await open();
    save();
    await done();
    expect(state.put.mock.calls.map(([u]) => u)).toEqual(['/products/p-1']);
  });

  it('hides it and takes its star off, everything else sent back as it was', async () => {
    const store = await open();
    fireEvent.click(store.getByRole('switch', { name: w.show }));
    fireEvent.click(store.getByRole('switch', { name: w.featured }));
    expect(state.put).not.toHaveBeenCalled();
    save();
    await done();
    expect(sent(settings)).toEqual([{
      publishedOnWebsite: false, websiteFeatured: false, websiteSortOrder: 7, websiteBadgeEn: 'New', websiteBadgeAr: 'جديد',
      websitePriceVisibility: 'HIDE', websiteGalleryUrls: ['https://a.example/1.jpg'],
    }]);
    expect(sent(offer)).toEqual([]);
  });

  it('both prices together, before it goes into the store', async () => {
    has(row({ publishedOnWebsite: false }));
    const store = await open();
    type(w.price, '1,290');
    type(w.old, '1490');
    fireEvent.click(store.getByRole('switch', { name: w.show }));
    save();
    await done();
    expect(sent(offer)).toEqual([{ oldPriceEgp: '1490', priceEgp: '1290' }]);
    expect(state.put.mock.calls.map(([u]) => u)).toEqual(['/products/p-1', offer, settings]);
  });

  it('an offer ends when its old price is cleared, the price stays', async () => {
    has(row({ oldPriceEgp: '1800.00', onOffer: true }));
    await open();
    type(w.old, '');
    save();
    await done();
    expect(sent(offer)).toEqual([{ oldPriceEgp: null, priceEgp: '1490' }]);
  });

  it('a hidden product takes a tidied address; one in the store cannot be typed in', async () => {
    has(row({ publishedOnWebsite: false }));
    await open();
    type(w.address, ' Y20-Max-2 ');
    save();
    await done();
    expect(sent(settings)[0]).toMatchObject({ slug: 'y20-max-2' });
    cleanup();
    has(row());
    await open();
    expect(field(w.address).readOnly).toBe(true);
  });

  it('a product with no price yet can be saved without one', async () => {
    has(row({ storePriceEgp: null, publishedOnWebsite: false }));
    await open();
    save();
    await done();
    expect(sent(offer)).toEqual([]);
  });
});

describe('what is refused, before anything is sent', () => {
  it.each([
    [w.price, '', w.needsPrice],
    [w.price, '0', w.needsPrice],
    [w.old, '1490', w.notLower],
    [w.old, '900', w.notLower],
    [w.kept, '', 'Enter a whole number from 0 to 100,000.'],
    [w.kept, '-5', 'Enter a whole number from 0 to 100,000.'],
    [w.kept, '2.5', 'Enter a whole number from 0 to 100,000.'],
    [w.kept, '1e3', 'Enter a whole number from 0 to 100,000.'],
    [w.kept, '100001', 'Enter a whole number from 0 to 100,000.'],
    [w.address, 'bad slug', w.slugInvalid],
    [w.address, '', w.slugInvalid],
    [w.address, 'a'.repeat(81), w.slugInvalid],
  ])('%s: "%s"', async (label, value, said) => {
    has(row({ publishedOnWebsite: false }));
    const store = await open();
    type(label, value);
    expect(store.getByText(said)).toBeTruthy();
    save();
    await waitFor(() => expect(document.activeElement).toBe(field(label)));
    expect(state.put).not.toHaveBeenCalled();
    expect(state.replace).not.toHaveBeenCalled();
  });
});

describe('units kept for merchants', () => {
  it('says what is left for the store as it is typed, and sends the number only when it changed', async () => {
    const store = await open();
    type(w.kept, '4');
    expect(store.getByText('10 in stock. The store can sell 6.')).toBeTruthy();
    type(w.kept, '60');
    expect(store.getByText('10 in stock, all kept. The store shows it as out of stock.')).toBeTruthy();
    save();
    await done();
    expect(sent(settings)[0]).toMatchObject({ websiteKeepBack: 60, publishedOnWebsite: true, websiteFeatured: true });
  });
});

it('an offer the price caught up with says so, and does not stop another change', async () => {
  has(row({ oldPriceEgp: '1200.00' }));
  const store = await open();
  expect(store.getByText(w.overtaken)).toBeTruthy();
  type(w.kept, '2');
  save();
  await done();
  expect(sent(offer)).toEqual([]);
  expect(sent(settings)).toHaveLength(1);
});

it('a refusal keeps the page and what was typed, and saving again finishes it', async () => {
  has(row({ publishedOnWebsite: false }));
  await open();
  state.put.mockImplementation((url: string) => (url === settings ? Promise.reject(new Error('taken')) : Promise.resolve({ data: {} })));
  type(w.price, '1290');
  type(w.address, 'y20');
  save();
  await waitFor(() => expect(sent(settings)).toHaveLength(1));
  // The price went through; the page reads that, so it is not sent twice.
  has(row({ publishedOnWebsite: false, storePriceEgp: '1290.00' }));
  await waitFor(() => expect(state.store.mock.calls.length).toBeGreaterThan(1));
  expect(state.replace).not.toHaveBeenCalled();
  expect([field(w.price).value, field(w.address).value]).toEqual(['1,290', 'y20']);
  state.put.mockResolvedValue({ data: {} });
  await waitFor(() => expect(within(screen.getByRole('contentinfo')).getByRole<HTMLButtonElement>('button', { name: en.common.save }).disabled).toBe(false));
  save();
  await done();
  expect(sent(settings)[1]).toMatchObject({ slug: 'y20' });
});

it('never takes another product the search also found, and shows nothing for a discontinued one', async () => {
  has(row({ id: 'p-10', sku: 'PRD-10', storePriceEgp: '5.00' }), row());
  await open();
  expect(field(w.price).value).toBe('1,490');
  cleanup();
  has(row({ id: 'p-10', sku: 'PRD-10' }));
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider><ProductEditorPage productId="p-1" /></ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  await screen.findByDisplayValue('Y20 MAX');
  await waitFor(() => expect(state.store).toHaveBeenCalledTimes(2));
  expect(screen.queryByTestId('online-store')).toBeNull();
});
