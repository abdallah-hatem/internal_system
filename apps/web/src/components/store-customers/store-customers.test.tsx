import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import type { ShopCustomer, ShopCustomerDetail } from '@/shared-contract/shop';
import { StoreCustomers } from './store-customers';

let search = '';
const replace = vi.fn((url: string) => {
  search = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
});
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace }),
  usePathname: () => '/en/store-customers',
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const GOOGLE = 'a'.repeat(64);
const APPLE = 'b'.repeat(64);
const GUEST = '7d0f6f2e-0000-4000-8000-000000000001';
const person = (o: Partial<ShopCustomer>): ShopCustomer => ({
  id: GUEST,
  kind: 'GUEST',
  alsoGuest: false,
  name: 'Hany Fouad',
  signInEmail: null,
  orderEmail: null,
  phone: '01220000031',
  orders: 2,
  spentEgp: '1300.00',
  lastOrderAt: '2027-01-10T10:00:00Z',
  firstAt: '2027-01-04T10:00:00Z',
  lastAt: '2027-01-10T10:00:00Z',
  ...o,
});
const PEOPLE = [
  person({ id: GOOGLE, kind: 'GOOGLE', alsoGuest: true, name: 'Karim Adel', signInEmail: 'karim@example.com', phone: '01000000014' }),
  person({}),
  person({ id: APPLE, kind: 'APPLE', name: null, signInEmail: 'q4@privaterelay.appleid.com', phone: null, orders: 0, spentEgp: '0.00', lastOrderAt: null }),
];
const detail = (c: ShopCustomer): ShopCustomerDetail => ({
  ...c,
  customerId: null,
  address: c.phone ? { governorate: 'CAI', city: 'Nasr City', line: '12 Street', notes: null } : null,
  history: c.orders
    ? [{ id: GUEST, number: 'SF-4820193', at: '2027-01-10T10:00:00Z', status: 'RETURNED', returnedAs: 'REFUSED', totalEgp: '1490.00', asGuest: true }]
    : [],
});
let rows = PEOPLE;
let failOne = false;
const get = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: { params?: Record<string, unknown> }) => {
      get(url, opts?.params);
      if (url === '/shop/customers')
        return Promise.resolve({
          data: { data: rows, meta: { total: rows.length, totalPages: 1, page: 1, pageSize: 10, counts: { all: 9, google: 4, apple: 2, guest: 3 } } },
        });
      const one = PEOPLE.find((c) => url.endsWith(c.id));
      return one && !failOne
        ? Promise.resolve({ data: { data: detail(one) } })
        : Promise.reject({ response: { status: 404, data: { error: { code: 'NOT_FOUND', params: { entity: 'shopCustomer' } } } } });
    },
  },
}));

let wide = false;
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 1280px') && wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
beforeEach(() => {
  search = '';
  rows = PEOPLE;
  wide = false;
  failOne = false;
  replace.mockClear();
  vi.spyOn(window.history, 'replaceState').mockImplementation((_state, _title, url) => replace(String(url)));
  get.mockClear();
});
afterEach(cleanup);

const show = (locale: 'en' | 'ar' = 'en') => {
  const ui = () => (
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <StoreCustomers />
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { rerender } = render(ui());
  return () => rerender(ui());
};
const asked = () => get.mock.calls.filter(([url]) => url === '/shop/customers').at(-1)?.[1];
const row = async (name: string) => screen.findByRole('button', { name: `Open ${name}` });

describe('store customers', () => {
  it('says how each came, and never calls someone who did not order a buyer', async () => {
    show();
    const google = await row('Karim Adel');
    expect(within(google).getAllByTestId('kind-mark').map((m) => m.textContent)).toEqual(['Google', 'Guest']);
    expect(google.textContent).toContain('karim@example.com');
    expect((await row('Hany Fouad')).textContent).toContain('01220000031');
    const apple = await row('No name yet');
    expect(apple.textContent).toContain('No order yet');
    expect(apple.textContent).not.toMatch(/0\.00|\b0 orders/);
  });

  it('a card asks the server for its kind, keeps it in the address, and pressed again lets it go', async () => {
    const again = show();
    const card = await screen.findByTestId('store-customers-google');
    await waitFor(() => expect(card.textContent).toBe('4Google'));
    fireEvent.click(card);
    expect(replace.mock.calls.at(-1)?.[0]).toContain('kind=google');
    again();
    await waitFor(() => expect(asked()).toMatchObject({ kind: 'GOOGLE' }));
    expect(screen.getByTestId('store-customers-google').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('store-customers-google'));
    expect(replace.mock.calls.at(-1)?.[0]).not.toContain('kind=');
  });

  it('a kind nobody has in the address is everyone, not a refusal', async () => {
    search = 'kind=constructor';
    show();
    await row('Hany Fouad');
    expect(asked()).not.toHaveProperty('kind');
  });

  it('on a phone nobody is open until pressed; the window has their orders, WhatsApp and call', async () => {
    show();
    const google = await row('Karim Adel');
    expect(screen.queryByTestId('store-customer')).toBeNull();
    fireEvent.click(google);
    const open = await screen.findByTestId('store-customer');
    await within(open).findByText('SF-4820193');
    expect(within(open).getByText('Refused at the door')).toBeTruthy();
    expect(within(open).getByRole('link', { name: 'Open order SF-4820193' }).getAttribute('href')).toBe(`/online-orders?order=${GUEST}`);
    expect(within(open).getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe('https://wa.me/201000000014');
    expect(within(open).getByRole('link', { name: 'Call' }).getAttribute('href')).toBe('tel:01000000014');
    expect(within(open).getByText(/Also ordered without signing in/)).toBeTruthy();
    expect(open.textContent).toContain('Nasr City');
  });

  it('someone Apple hides, with no order: says so, and offers no call to a number we do not have', async () => {
    show();
    fireEvent.click(await row('No name yet'));
    const open = await screen.findByTestId('store-customer');
    expect(open.textContent).toContain('Apple hides their real email.');
    expect(open.textContent).toContain('Not known until they order');
    expect(within(open).queryByRole('link', { name: 'WhatsApp' })).toBeNull();
    expect(within(open).queryByRole('link', { name: 'Call' })).toBeNull();
  });

  it('with room beside the list, the first is shown until another is pressed, and follows the filter', async () => {
    wide = true;
    const again = show();
    await row('Karim Adel');
    expect((await screen.findByTestId('store-customer')).textContent).toContain('karim@example.com');
    fireEvent.click(await row('Hany Fouad'));
    await waitFor(() => expect(screen.getByTestId('store-customer').textContent).toContain('Hany Fouad'));
    rows = [PEOPLE[2]];
    fireEvent.click(screen.getByTestId('store-customers-apple'));
    again();
    await waitFor(() => expect(screen.getByTestId('store-customer').textContent).toContain('privaterelay'));
  });

  it('an order leads here: they open though they are not on this page, and closing forgets the link', async () => {
    search = `person=${GUEST}&kind=apple`;
    rows = [PEOPLE[2]];
    show();
    const open = await screen.findByTestId('store-customer');
    await waitFor(() => expect(open.textContent).toContain('Hany Fouad'));
    fireEvent.click(within(open).getAllByRole('button', { name: /close/i })[0]);
    expect(replace.mock.calls.at(-1)?.[0]).toBe('/en/store-customers?kind=apple');
    await waitFor(() => expect(screen.queryByTestId('store-customer')).toBeNull());
  });

  it('a link to nobody says so instead of loading for ever', async () => {
    search = 'person=nobody';
    show();
    const open = await screen.findByTestId('store-customer');
    expect((await within(open).findByRole('alert')).textContent).toContain('Store customer');
    expect(within(open).queryByTestId('store-customer-skeleton')).toBeNull();
  });

  it('an empty store says who will show here; a search with no match offers the way back', async () => {
    rows = [];
    show();
    expect(await screen.findByText('No one has used the store yet')).toBeTruthy();
    cleanup();
    search = 'q=zzz';
    show();
    await waitFor(() => expect(screen.queryByText('No one has used the store yet')).toBeNull());
    expect(screen.queryAllByTestId('store-customer-row')).toEqual([]);
  });

  it('reads in Arabic', async () => {
    show('ar');
    expect(await screen.findByRole('heading', { name: 'عملاء المتجر' })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId('store-customer-row')).toHaveLength(3));
    expect(screen.getAllByTestId('store-customer-row')[1].textContent).toContain('زائر');
  });
});
