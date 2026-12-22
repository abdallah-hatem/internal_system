import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { StoreCategories, type StoreCategory } from './store-categories';

const { get, patch } = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { get, patch } }));

const T = en.website.categories;
const row = (name: string, over: Partial<StoreCategory> = {}): StoreCategory => ({ id: name, name, nameAr: null, shownInShop: true, listedProducts: 0, ...over });

beforeEach(() => {
  get.mockReset().mockResolvedValue({ data: { data: [row('Headsets', { listedProducts: 2 }), row('Bags'), row('Screws', { shownInShop: false, listedProducts: 4 })] } });
  patch.mockReset().mockResolvedValue({ data: {} });
});
afterEach(cleanup);
const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StoreCategories />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );

it('says what each category is doing on the store, a switched-off one with products included', async () => {
  show();
  await screen.findByRole('switch', { name: 'Show Headsets in the store' });
  expect(screen.getAllByTestId('store-category').map((c) => c.textContent)).toEqual([
    'HeadsetsIn the store · 2 products',
    `Bags${T.waiting}`,
    `Screws${T.off}`,
  ]);
});

it('turns one off by itself, and reads the list again', async () => {
  show();
  fireEvent.click(await screen.findByRole('switch', { name: 'Show Headsets in the store' }));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(patch.mock.calls).toEqual([['/website/categories/Headsets', { shownInShop: false }]]);
});

it('a refusal leaves the switch where it was', async () => {
  patch.mockRejectedValue(new Error('x'));
  show();
  const s = await screen.findByRole('switch', { name: 'Show Bags in the store' });
  fireEvent.click(s);
  await waitFor(() => expect(s.hasAttribute('disabled')).toBe(false));
  expect(s.getAttribute('aria-checked')).toBe('true');
});
