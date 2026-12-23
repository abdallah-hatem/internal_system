import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import CompaniesPage from '@/app/[locale]/suppliers/page';

/**
 * Suppliers and Shipping providers as cards (owner 2026-12-24, design A for
 * both): what each was paid, how to reach them, and the switch between the two.
 */

const state = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'ar',
  suppliers: [] as Record<string, unknown>[],
  providers: [] as Record<string, unknown>[],
  offline: false,
  post: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('next/navigation', async (original) => {
  const { useSyncExternalStore } = await import('react');
  // Next reads the address again after pushState; so does this.
  const readers = new Set<() => void>();
  const push = window.history.pushState;
  window.history.pushState = function (...args) {
    push.apply(this, args);
    readers.forEach((told) => told());
  };
  const subscribe = (told: () => void) => {
    readers.add(told);
    return () => readers.delete(told);
  };
  return {
    ...(await original<typeof import('next/navigation')>()),
    useParams: () => ({ locale: state.locale }),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
    usePathname: () => `/${state.locale}/suppliers`,
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)),
  };
});
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (state.offline) return Promise.reject(new Error('offline'));
      const rows = url.startsWith('/providers') ? state.providers : url.startsWith('/suppliers') ? state.suppliers : [];
      return Promise.resolve({ data: { data: rows, meta: { total: rows.length, totalPages: 1, page: 1 } } });
    },
    post: state.post,
    put: state.put,
    delete: state.remove,
  },
}));

const supplier = (over: Record<string, unknown> = {}) => ({
  id: 's-1',
  name: 'Lotus Parts',
  country: 'CN',
  contactJson: {},
  _count: { purchaseOrders: 0 },
  bought: { totals: [], orders: 0, lastOrderedOn: null },
  ...over,
});
const provider = (over: Record<string, unknown> = {}) => ({
  id: 'p-1',
  name: 'Gulf Freight',
  _count: { shippingLegs: 0 },
  carried: { amountEgp: '0.00', legs: 0, lastDepartedOn: null, lastRoute: null },
  ...over,
});

function show(locale: 'en' | 'ar' = 'en') {
  state.locale = locale;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <CompaniesPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const figure = () => screen.getByTestId('company-figure').textContent!.replace(/ /g, ' ');
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });

beforeEach(() => {
  window.history.replaceState(null, '', '/en/suppliers');
  for (const f of [state.post, state.put, state.remove]) f.mockReset();
  state.offline = false;
  state.suppliers = [supplier()];
  state.providers = [provider()];
});
afterEach(cleanup);

describe('what a supplier was paid', () => {
  it('one currency: the figure, the orders and the last one', async () => {
    state.suppliers = [
      supplier({ bought: { totals: [{ currency: 'USD', amount: '41760.00' }], orders: 4, lastOrderedOn: '2026-10-06T00:00:00.000Z' } }),
    ];
    show();
    const card = await screen.findByTestId('supplier-card');
    expect(figure()).toContain('41,760.00');
    expect(figure()).toContain('USD');
    expect(card.textContent).toContain('4 orders · last Oct 6, 2026');
    expect(card.textContent).toContain('China');
    expect(card.textContent).toContain('LP');
  });

  it('two currencies are two figures, never one sum', async () => {
    state.suppliers = [
      supplier({
        bought: {
          totals: [{ currency: 'AED', amount: '3500.00' }, { currency: 'USD', amount: '1000.00' }],
          orders: 2,
          lastOrderedOn: '2026-10-06T00:00:00.000Z',
        },
      }),
    ];
    show();
    await screen.findByTestId('supplier-card');
    expect(figure()).toContain('3,500.00');
    expect(figure()).toContain('1,000.00');
    expect(figure()).not.toContain('4,500');
  });

  // Only drafts, or nothing: 0.00 would read as a figure somebody checked.
  it('none is said in words, not as 0.00', async () => {
    show();
    const card = await screen.findByTestId('supplier-card');
    expect(figure()).toBe(en.suppliers.nothingBought);
    expect(card.textContent).toContain(en.suppliers.noOrders);
    expect(card.textContent).not.toMatch(/0\.00|Invalid|—/);
  });

  it('an older server that sends no figure does not break the page', async () => {
    state.suppliers = [supplier({ bought: undefined, contactJson: null })];
    show();
    expect(await screen.findByText('Lotus Parts')).toBeTruthy();
    expect(figure()).toBe(en.suppliers.nothingBought);
  });
});

describe('a list that did not arrive', () => {
  it('does not say there are no suppliers, and can be asked for again', async () => {
    state.offline = true;
    show();
    expect(await screen.findByTestId('load-error')).toBeTruthy();
    expect(screen.queryByText(en.suppliers.emptyTitle)).toBeNull();
    state.offline = false;
    fireEvent.click(screen.getByRole('button', { name: en.loadError.retry }));
    expect(await screen.findByTestId('supplier-card')).toBeTruthy();
  });
});

describe('reaching a supplier', () => {
  it('a button only for what was filled in, and one that works', async () => {
    state.suppliers = [
      supplier({ contactJson: { phone: '+86 571 1234 5678', wechat: 'lotus_wx', whatsapp: 'ask the boss', email: '' } }),
    ];
    show();
    const card = within(await screen.findByTestId('supplier-card'));
    expect(card.getByTestId('reach-call').getAttribute('href')).toBe('tel:+8657112345678');
    expect(card.getByTestId('reach-wechat').tagName).toBe('BUTTON');
    // No number in it, so nothing to open; what was typed is still shown.
    expect(card.queryByTestId('reach-whatsapp')).toBeNull();
    expect(card.getByText('ask the boss')).toBeTruthy();
    expect(card.queryByTestId('reach-email')).toBeNull();
  });

  it('WeChat has no link: its button copies the ID, and says it when copying is not allowed', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('no'));
    vi.stubGlobal('navigator', Object.assign(Object.create(window.navigator), { clipboard: { writeText } }));
    state.suppliers = [supplier({ contactJson: { wechat: 'lotus_wx' } })];
    show();
    fireEvent.click(await screen.findByTestId('reach-wechat'));
    expect(await screen.findByText('WeChat ID copied: lotus_wx')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith('lotus_wx');
    fireEvent.click(screen.getByTestId('reach-wechat'));
    expect(await screen.findByText('WeChat ID: lotus_wx')).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

describe('the switch between the two pages', () => {
  it('sits under the title, opens the other page and keeps the keyboard on it', async () => {
    show();
    await screen.findByTestId('supplier-card');
    const [suppliersTab, providersTab] = screen.getAllByRole('tab');
    const title = screen.getByRole('heading', { level: 1 });
    expect(title.compareDocumentPosition(suppliersTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole('tablist')).toHaveLength(1);

    suppliersTab.focus();
    fireEvent.click(providersTab);
    await screen.findByTestId('provider-card');
    expect(window.location.search).toBe('?view=providers');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en.providers.title);
    // The switch was drawn again by the new page; the keyboard is still on it.
    expect(document.activeElement?.id).toBe('tab-providers');
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('tab-providers');
  });
});

describe('what a shipping provider cost', () => {
  beforeEach(() => window.history.replaceState(null, '', '/en/suppliers?view=providers'));

  it('the pounds, the legs, the last trip and who to ask for', async () => {
    state.providers = [
      provider({
        contactPerson: 'Leo Chen',
        phone: '+86 138 0013 8000',
        carried: {
          amountEgp: '122030.00',
          legs: 4,
          lastDepartedOn: '2026-10-09T00:00:00.000Z',
          lastRoute: { origin: 'China', destination: 'UAE' },
        },
      }),
    ];
    show();
    const card = await screen.findByTestId('provider-card');
    expect(figure()).toContain('122,030.00');
    expect(card.textContent).toContain('4 legs · last Oct 9, 2026');
    expect(card.textContent).toContain('Leo Chen · ChinaUAE');
    // Their one number is their WhatsApp too.
    expect(within(card).getByTestId('reach-whatsapp').getAttribute('href')).toBe('https://wa.me/8613800138000');
  });

  it('never carried anything: words, no zero and no empty date', async () => {
    state.providers = [provider({ carried: undefined })];
    show();
    const card = await screen.findByTestId('provider-card');
    expect(figure()).toBe(en.providers.nothingCarried);
    expect(card.textContent).not.toMatch(/0\.00|—|·/);
  });

  it('one who carried a leg cannot be deleted, and is told why', async () => {
    state.providers = [provider({ _count: { shippingLegs: 1 } })];
    show();
    fireEvent.click(await screen.findByTestId('delete-action'));
    expect(screen.getByTestId('confirm-blocked').textContent).toBe(en.providers.deleteBlocked);
    expect(within(screen.getByRole('dialog')).getByRole<HTMLButtonElement>('button', { name: en.common.delete }).disabled).toBe(true);
    expect(screen.queryByText(en.providers.deleteGoes)).toBeNull();
  });
});

describe('adding and changing one', () => {
  const save = () => fireEvent.click(screen.getByRole('button', { name: en.suppliers.add }));

  it('the card beside the form follows what is typed; two clicks save one', async () => {
    state.post.mockReturnValue(new Promise(() => {}));
    show();
    fireEvent.click(await screen.findByTestId('create-action'));
    const preview = screen.getByTestId('company-preview');
    expect(preview.getAttribute('aria-hidden')).toBe('true');
    expect(preview.textContent).toContain(en.suppliers.previewName);
    type('name', 'Jade Motors');
    fireEvent.click(document.querySelector<HTMLInputElement>('input[value="AE"]')!);
    type('phone', '+971501234567');
    expect(preview.textContent).toContain('Jade Motors');
    expect(preview.textContent).toContain('United Arab Emirates');
    expect(preview.textContent).toContain(en.companyCard.call);
    expect(preview.textContent).not.toContain(en.companyCard.whatsapp + 'E');

    save();
    save();
    await waitFor(() => expect(state.post).toHaveBeenCalled());
    expect(state.post).toHaveBeenCalledTimes(1);
    expect(state.post.mock.calls[0]).toEqual(['/suppliers', {
      name: 'Jade Motors',
      country: 'AE',
      notes: undefined,
      contactJson: { phone: '+971501234567' },
    }]);
  });

  it('nothing chosen for the country: not saved, and the field is named', async () => {
    show();
    fireEvent.click(await screen.findByTestId('create-action'));
    type('name', 'Jade Motors');
    save();
    expect(state.post).not.toHaveBeenCalled();
    expect(screen.getAllByText(/Country/).some((e) => e.closest('[role="alert"]'))).toBe(true);
  });

  it('a refusal keeps what was typed, and it can be sent again', async () => {
    state.post.mockRejectedValue({ response: { data: { error: { code: 'NOT_A_CODE', message: 'No.' } } } });
    show();
    fireEvent.click(await screen.findByTestId('create-action'));
    type('name', 'Jade Motors');
    fireEvent.click(document.querySelector<HTMLInputElement>('input[value="CN"]')!);
    save();
    await screen.findByText('No.');
    expect(field('name').value).toBe('Jade Motors');
    save();
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(2));
  });

  it('closing and opening again starts empty', async () => {
    show();
    fireEvent.click(await screen.findByTestId('create-action'));
    type('name', 'Jade Motors');
    fireEvent.click(screen.getByRole('button', { name: en.common.cancel }));
    fireEvent.click(screen.getByTestId('create-action'));
    expect(field('name').value).toBe('');
    expect(screen.getByTestId('company-preview').textContent).not.toContain('Jade');
  });

  // The contact goes whole, so what is left out of it is cleared on the server.
  it('clearing a phone number on edit is sent as cleared', async () => {
    state.put.mockResolvedValue({});
    state.suppliers = [supplier({ contactJson: { phone: '+971501234567', wechat: 'lotus_wx' } })];
    show();
    fireEvent.click(await screen.findByTestId('edit-action'));
    fireEvent.change(field('phone'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: en.common.save }));
    await waitFor(() => expect(state.put).toHaveBeenCalled());
    expect(state.put.mock.calls[0]).toEqual([
      '/suppliers/s-1',
      expect.objectContaining({ name: 'Lotus Parts', country: 'CN', contactJson: { wechat: 'lotus_wx' } }),
    ]);
  });
});

describe('deleting one', () => {
  it('says what goes and what stays, and asks the server once', async () => {
    state.remove.mockReturnValue(new Promise(() => {}));
    show();
    fireEvent.click(await screen.findByTestId('delete-action'));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Lotus Parts');
    expect([...dialog.querySelectorAll('[data-outcome]')].map((o) => o.getAttribute('data-outcome'))).toEqual(['goes', 'stays']);
    const confirm = within(dialog).getByRole('button', { name: en.common.delete });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(state.remove).toHaveBeenCalled());
    expect(state.remove).toHaveBeenCalledTimes(1);
    expect(state.remove).toHaveBeenCalledWith('/suppliers/s-1');
  });

  // A draft counts here though it is not in the figure: the server refuses either way.
  it('one with any order, a draft included, is told why not', async () => {
    state.suppliers = [supplier({ _count: { purchaseOrders: 1 } })];
    show();
    fireEvent.click(await screen.findByTestId('delete-action'));
    expect(screen.getByTestId('confirm-blocked').textContent).toBe(en.suppliers.deleteBlocked);
    expect(within(screen.getByRole('dialog')).getByRole<HTMLButtonElement>('button', { name: en.common.delete }).disabled).toBe(true);
  });
});
