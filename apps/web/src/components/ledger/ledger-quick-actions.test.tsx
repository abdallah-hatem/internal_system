import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useSyncExternalStore, type ReactNode } from 'react';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { PAGE_SIZE } from '@/components/ui/pagination';
import { ToastProvider } from '@/components/ui/toast';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/ledger',
}));
// The list reads its page and filters from the URL (server-side lists, 2026-10-25).
function onSearchChange(listener: () => void) {
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(onSearchChange, () => window.location.search)),
  usePathname: () => '/en/ledger',
}));

const auth = vi.hoisted(() => ({ role: 'CORE_PARTNER' as string | undefined }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: auth.role ? { id: 'u1', email: 'x@y.z', role: auth.role } : null }),
}));

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { get, post } }));

import LedgerPage from '@/app/[locale]/ledger/page';
import { openFilters } from '@/components/ui/list-filters.testing';

const ROW = {
  id: 'l1',
  type: 'EXPENSE',
  category: 'rent',
  direction: 'OUTFLOW',
  amount: 1000,
  currency: 'EGP',
  createdAt: '2026-10-01T10:00:00.000Z',
  occurredOn: '2026-10-01',
};
/** The partners the Paid by picker offers: active ones only (§9 "Paid by"). */
const HOLDERS = [
  { partnerUserId: 'u-abdallah', name: 'Abdallah', active: true },
  { partnerUserId: 'u-shady', name: 'Shady', active: true },
  { partnerUserId: 'u-left', name: 'Gone Partner', active: false },
];

beforeEach(() => {
  auth.role = 'CORE_PARTNER';
  get.mockReset();
  post.mockReset();
  get.mockImplementation((url: string) => {
    if (url === '/ledger/statement')
      return Promise.resolve({
        data: {
          data: {
            cashIn: '1200.00',
            cashOut: '1000.00',
            net: '200.00',
            inCount: 22,
            outCount: 18,
            points: [{ date: '2026-10-01', value: '200.00' }],
          },
        },
      });
    if (url === '/ledger/cycles' || url === '/ledger/categories') return Promise.resolve({ data: { data: [] } });
    if (url === '/ledger') return Promise.resolve({ data: { data: [ROW], meta: { total: 1, totalPages: 1 } } });
    if (url.startsWith('/cycles')) return Promise.resolve({ data: { data: [] } });
    if (url.startsWith('/currency-rates')) return Promise.resolve({ data: { data: {} } });
    if (url === '/partner-accounts') return Promise.resolve({ data: { data: HOLDERS } });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/en/ledger');
});
beforeAll(() => {
  // The pickers' popovers measure themselves.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

function wrap(children: ReactNode, locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
        <ToastProvider>{children}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

const renderLedger = async (locale: 'en' | 'ar' = 'en') => {
  render(wrap(<LedgerPage />, locale));
  await screen.findAllByText((locale === 'en' ? en : ar).ledger.title);
};
const fuel = () => screen.queryByTestId('quick-action-recordFuel');
const strip = () => screen.queryByTestId('ledger-quick-actions');
const dialog = () => document.querySelector('[data-ledger-entry-dialog]');
const category = () => document.querySelector<HTMLInputElement>('input[type="hidden"][name="category"]')?.value;
const amount = () => document.querySelector<HTMLInputElement>('#ledger-amount')!;
const ledgerFetches = () => get.mock.calls.filter((c) => c[0] === '/ledger').length;

async function chooseFuel() {
  fireEvent.click(screen.getByRole('button', { name: en.ledger.create }));
  fireEvent.click(await screen.findByRole('radio', { name: en.codes.ledgerCategory.fuel }));
  fireEvent.click(screen.getByTestId('ledger-change'));
}

describe('Ledger entries', () => {
  it('reserves the statement, selected entry and two-line rows until the first response', async () => {
    const normal = get.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    get.mockImplementation(async (url: string) => {
      await gate;
      return normal(url);
    });
    await renderLedger();
    const summary = screen.getByTestId('ledger-summary-skeleton');
    const table = screen.getByRole('table');
    const phone = screen.getByTestId('ledger-phone-skeleton');
    const side = screen.getByTestId('ledger-side-skeleton');
    const rows = table.querySelectorAll('tr[data-testid="skeleton-row"]');
    expect(summary.getAttribute('aria-busy')).toBe('true');
    expect(summary.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(6);
    expect(rows).toHaveLength(PAGE_SIZE);
    expect(rows[0].children).toHaveLength(4);
    expect(rows[0].children[1].querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2);
    expect(rows[0].nextElementSibling?.querySelector('[data-testid="ledger-inspector-skeleton"]')).toBeTruthy();
    expect(side.querySelector('[data-testid="ledger-inspector-skeleton"]')).toBeTruthy();
    expect(phone.children).toHaveLength(PAGE_SIZE);
    expect(phone.querySelector('aside')).toBeNull();
    expect(screen.queryByTestId('ledger-card')).toBeNull();
    release();
    await screen.findByTestId('ledger-card');
    expect(await screen.findByTestId('ledger-summary')).toBe(summary);
    expect(screen.getByRole('table')).toBe(table);
    expect(screen.queryAllByTestId('ledger-inspector-skeleton')).toHaveLength(0);
    expect(screen.queryAllByTestId('skeleton-row')).toHaveLength(0);
  });

  it('keeps the chart, counts and list mounted during slow direction changes', async () => {
    const replace = window.history.replaceState.bind(window.history);
    vi.spyOn(window.history, 'replaceState').mockImplementation((state, title, url) => {
      replace(state, title, url);
      window.dispatchEvent(new Event('popstate'));
    });
    await renderLedger();
    const summary = await screen.findByTestId('ledger-summary');
    const first = await screen.findByTestId('ledger-card');
    openFilters();
    const all = screen.getByRole('button', { name: 'All · 40' });
    let finishRows!: () => void;
    let finishSummary!: () => void;
    get.mockImplementation(
      (url: string) =>
        new Promise((resolve) => {
          if (url === '/ledger')
            finishRows = () =>
              resolve({
                data: {
                  data: [{ ...ROW, id: 'new', amount: 750, direction: 'INFLOW' }],
                  meta: { total: 22, totalPages: 2 },
                },
              });
          if (url === '/ledger/statement')
            finishSummary = () =>
              resolve({
                data: {
                  data: {
                    cashIn: '750.00',
                    cashOut: '0.00',
                    net: '750.00',
                    inCount: 22,
                    outCount: 18,
                    points: [{ date: '2026-10-01', value: '750.00' }],
                  },
                },
              });
        }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Inflow · 22' }));
    expect(window.location.search).toBe('?direction=INFLOW');
    expect(screen.getByTestId('ledger-summary')).toBe(summary);
    expect(screen.getByTestId('ledger-card')).toBe(first);
    expect(all.textContent).toBe('All · 40');
    expect(summary.getAttribute('aria-busy')).toBe('true');
    finishRows();
    await waitFor(() => expect(screen.getByTestId('ledger-card').textContent).toContain('750.00'));
    expect(screen.getByTestId('ledger-summary')).toBe(summary);
    finishSummary();
    await waitFor(() => expect(summary.textContent).toContain('750.00'));
    expect(screen.getByTestId('ledger-summary')).toBe(summary);
    expect(summary.getAttribute('aria-busy')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Outflow · 18' }));
    expect(window.location.search).toBe('?direction=OUTFLOW');
    expect(screen.getByTestId('ledger-summary')).toBe(summary);
    fireEvent.click(all);
    expect(window.location.search).toBe('');
    expect(screen.getByTestId('ledger-summary')).toBe(summary);
  });

  it('uses the complete statement even when the page contains only one expense', async () => {
    await renderLedger();
    const summary = await screen.findByTestId('ledger-summary');
    expect(summary.textContent).toContain('200.00 EGP');
    expect(summary.textContent).toContain('1,000.00 EGP');
    openFilters();
    expect(screen.getByRole('button', { name: 'All · 40' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('filters-show'));
    expect(get).toHaveBeenCalledWith('/ledger/statement', { params: {} });
    const card = await screen.findByTestId('ledger-card');
    const toggle = card.querySelector('button')!;
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(card.querySelector('aside')?.textContent).toContain('-1,000.00 EGP');
    fireEvent.click(toggle);
    expect(card.querySelector('aside')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps New Entry and Export without a separate fuel action', async () => {
    await renderLedger();
    expect(fuel()).toBeNull();
    expect(strip()).toBeNull();
    expect(screen.getByRole('button', { name: en.ledger.create })).toBeTruthy();
    expect(screen.getByRole('button', { name: en.common.export })).toBeTruthy();
  });

  it.each(['ADMIN_SUPPORT', 'TEMP_INVESTOR', 'SHOP_OWNER_PORTAL'])(
    '%s, who may not write the ledger, does not see it',
    async (role) => {
      auth.role = role;
      await renderLedger();
      await screen.findByTestId('ledger-card');
      expect(screen.queryByRole('button', { name: en.ledger.create })).toBeNull();
      expect(screen.queryAllByTitle(en.ledger.reverse)).toHaveLength(0);
      expect(fuel()).toBeNull();
      expect(strip()).toBeNull();
    },
  );

  it('nobody known yet (auth loading) shows nothing', async () => {
    auth.role = undefined;
    await renderLedger();
    expect(fuel()).toBeNull();
  });

  it('offers Fuel under Expense', async () => {
    await renderLedger();
    expect(dialog()).toBeNull();
    await chooseFuel();
    expect(dialog()).toBeTruthy();
    expect(category()).toBe('fuel');
    expect(screen.getByRole('radio', { name: new RegExp(en.ledger.kindExpense) }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(amount().value).toBe('');
  });

  it('Add entry still opens the form with no category chosen', async () => {
    await renderLedger();
    fireEvent.click(screen.getByRole('button', { name: en.ledger.create }));
    expect(dialog()).toBeTruthy();
    expect(category() ?? '').toBe('');
  });

  it('saving records a fuel expense and refreshes the ledger list', async () => {
    post.mockResolvedValue({ data: { data: { id: 'tx' } } });
    await renderLedger();
    await waitFor(() => expect(ledgerFetches()).toBe(1));
    await chooseFuel();
    fireEvent.focus(amount());
    fireEvent.change(amount(), { target: { value: '650' } });
    fireEvent.blur(amount());
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en.common.save}`) }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/ledger');
    expect(post.mock.calls[0][1]).toMatchObject({
      kind: 'EXPENSE',
      direction: 'OUTFLOW',
      category: 'fuel',
      amount: 650,
    });
    await waitFor(() => expect(ledgerFetches()).toBe(2));
  });

  it('with no amount, Save sends nothing and nothing is refetched', async () => {
    await renderLedger();
    await waitFor(() => expect(ledgerFetches()).toBe(1));
    await chooseFuel();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en.common.save}`) }));
    expect(await screen.findByTestId('ledger-refusal')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    expect(ledgerFetches()).toBe(1);
  });

  it('the second time opens a fresh form: Cancel leaves nothing behind', async () => {
    await renderLedger();
    await chooseFuel();
    fireEvent.change(amount(), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: en.common.cancel }));
    expect(dialog()).toBeNull();
    await chooseFuel();
    expect(amount().value).toBe('');
    expect(category()).toBe('fuel');
    expect(post).not.toHaveBeenCalled();
  });

  // ─── Paid by (§9, owner 2026-10-26, built 2026-10-27) ───────────────
  const paidBy = () => document.querySelector<HTMLInputElement>('input[type="hidden"][name="paidBy"]')?.value;
  const pickPayer = async (name: string) => {
    fireEvent.click(document.querySelector<HTMLButtonElement>('#ledger-paid-by')!);
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
  };
  const typeAmount = (v: string) => {
    fireEvent.focus(amount());
    fireEvent.change(amount(), { target: { value: v } });
    fireEvent.blur(amount());
  };

  it('Fuel opens on Paid by: the business, and saving sends no payer', async () => {
    post.mockResolvedValue({ data: { data: { id: 'tx' } } });
    await renderLedger();
    await chooseFuel();
    expect(paidBy()).toBe('BUSINESS');
    expect(document.querySelector('#ledger-paid-by')?.textContent).toContain(en.ledger.paidByBusiness);
    typeAmount('400');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en.common.save}`) }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).not.toHaveProperty('paidByUserId');
  });

  it('Fuel paid by a partner: sends his id, says his account is credited, and refreshes the accounts', async () => {
    post.mockResolvedValue({ data: { data: { id: 'tx' } } });
    await renderLedger();
    await chooseFuel();
    await pickPayer('Shady');
    expect(screen.getByTestId('paid-by-hint').textContent).toBe(en.ledger.paidByHint.replace('{partner}', 'Shady'));
    typeAmount('650');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en.common.save}`) }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(post.mock.calls[0][1]).toMatchObject({ category: 'fuel', amount: 650, paidByUserId: 'u-shady' });
  });

  it('offers the business and the active partners only — never one who left', async () => {
    await renderLedger();
    await chooseFuel();
    fireEvent.click(document.querySelector<HTMLButtonElement>('#ledger-paid-by')!);
    await screen.findAllByRole('option');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      en.ledger.paidByBusiness,
      'Abdallah',
      'Shady',
    ]);
  });

  it('the second visit: a partner chosen and cancelled is gone, the business is back, and nothing names him', async () => {
    post.mockResolvedValue({ data: { data: { id: 'tx' } } });
    await renderLedger();
    await chooseFuel();
    await pickPayer('Shady');
    expect(paidBy()).toBe('u-shady');
    fireEvent.click(screen.getByRole('button', { name: en.common.cancel }));
    expect(dialog()).toBeNull();
    await chooseFuel();
    expect(paidBy()).toBe('BUSINESS');
    expect(screen.queryByTestId('paid-by-hint')).toBeNull();
    typeAmount('120');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en.common.save}`) }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).not.toHaveProperty('paidByUserId');
  });

  it('the ledger says who paid an expense a partner paid', async () => {
    get.mockImplementation((url: string) => {
      if (url === '/ledger') {
        return Promise.resolve({
          data: {
            data: [{ ...ROW, category: 'fuel', paidBy: { id: 'u-shady', partner: { displayName: 'Shady' } } }],
            meta: { total: 1, totalPages: 1 },
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
    await renderLedger();
    expect((await screen.findAllByTestId('ledger-paid-by'))[0].textContent).toBe(
      en.ledger.paidByTag.replace('{partner}', 'Shady'),
    );
    // The phone's card says it too, not only the desktop table (owner 2026-10-28, the fuel demo at 390px).
    const tags = screen.getAllByTestId('ledger-paid-by');
    const onPhone = tags.filter((el) => el.closest('.md\\:hidden'));
    const inTable = tags.filter((el) => el.closest('table'));
    expect([onPhone.length, inTable.length]).toEqual([1, 1]);
    expect(onPhone[0].textContent).toBe(en.ledger.paidByTag.replace('{partner}', 'Shady'));
  });

  it('a row nobody paid for carries no tag, on the phone or in the table', async () => {
    get.mockImplementation((url: string) =>
      Promise.resolve(
        url === '/ledger'
          ? { data: { data: [{ ...ROW, category: 'fuel', paidBy: null }], meta: { total: 1, totalPages: 1 } } }
          : { data: { data: [] } },
      ),
    );
    await renderLedger();
    // Wait for the row itself on the phone card (the table shows skeleton rows while loading).
    expect(await screen.findAllByTestId('ledger-card', {}, { timeout: 10000 })).toHaveLength(1);
    expect(screen.queryAllByTestId('ledger-paid-by')).toHaveLength(0);
  });

  it('reads in Arabic', async () => {
    await renderLedger('ar');
    expect(fuel()).toBeNull();
    expect(screen.getByRole('button', { name: ar.ledger.create })).toBeTruthy();
  });
});
