import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';

/**
 * `/ledger?entry=<id>` — where an expense row of Analytics' "what made this
 * bar" links (2026-10-28) — opens that entry, fetched on its own (it need not
 * be on the page showing), and closing it forgets the link, keeping the rest
 * of the address.
 */

const nav = vi.hoisted(() => ({ query: 'entry=e-fuel&page=2', replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/en/ledger',
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  useParams: () => ({ locale: 'en' }),
}));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u', email: 'p@x.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/ledger',
}));

const get = vi.fn();
const ENTRY = {
  id: 'e-fuel',
  type: 'EXPENSE',
  category: 'fuel',
  direction: 'OUTFLOW',
  amount: '500.00',
  currency: 'EGP',
  occurredOn: '2026-10-08',
  createdAt: '2026-10-08T10:00:00Z',
  reason: 'Delivery to Mokattam',
  cycle: { id: 'c', code: 'CYC-2026-0002' },
  paidBy: { id: 'u-shady', partner: { displayName: 'Shady' } },
};
const list = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: unknown) => {
      get(url, opts);
      if (url === '/ledger/e-fuel') return Promise.resolve({ data: { data: ENTRY } });
      if (url === '/ledger') return Promise.resolve({ data: { data: list.rows, meta: { page: 1, pageSize: 10, total: list.rows.length, totalPages: list.rows.length ? 1 : 0 } } });
      return Promise.resolve({ data: { data: [] } });
    },
    post: vi.fn(),
  },
}));

import LedgerPage from './page';

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
        <ToastProvider>
          <LedgerPage />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  nav.query = 'entry=e-fuel&page=2';
  nav.replace.mockReset();
  get.mockReset();
  list.rows = [];
});
afterEach(cleanup);

describe('the ledger opens the entry a link names', () => {
  it('fetches it on its own and opens it, Paid by shown; closing forgets the link and keeps the page', async () => {
    show();
    const dialog = await screen.findByRole('dialog');
    expect(get).toHaveBeenCalledWith('/ledger/e-fuel', undefined);
    expect(dialog.textContent).toContain('CYC-2026-0002');
    expect(dialog.textContent).toContain('Shady');
    fireEvent.click(within(dialog).getByRole('button', { name: en.common.close }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav.replace).toHaveBeenCalledWith('/en/ledger?page=2', { scroll: false });
  });

  it('Edit and Reverse open their own dialog in its place, one at a time', async () => {
    show();
    fireEvent.click(within(await screen.findByTestId('ledger-entry-view')).getByRole('button', { name: en.ledger.edit }));
    expect(screen.queryByTestId('ledger-entry-view')).toBeNull();
    expect(within(screen.getByRole('dialog')).getByRole('heading', { level: 2 }).textContent).toContain(en.ledger.editTitle);
    cleanup();
    show();
    fireEvent.click(within(await screen.findByTestId('ledger-entry-view')).getByRole('button', { name: en.ledger.reverse }));
    expect(screen.queryByTestId('ledger-entry-view')).toBeNull();
    expect(screen.getByRole('dialog').textContent).toContain(en.ledger.reverseTitle);
  });

  it('with no link, nothing opens by itself', async () => {
    nav.query = '';
    show();
    await screen.findAllByText(en.ledger.emptyTitle);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(get).not.toHaveBeenCalledWith('/ledger/e-fuel', undefined);
  });

  it('an entry recorded late says when it was added, under its own date; the others do not', async () => {
    nav.query = '';
    list.rows = [ENTRY, { ...ENTRY, id: 'e-late', occurredOn: '2026-09-20' }];
    show();
    const added = await screen.findAllByTestId('ledger-added');
    expect(added.map((n) => n.textContent)).toEqual(['Added Oct 8, 2026']);
    expect(added[0].parentElement!.textContent).toContain('Sep 20, 2026');
  });
});
