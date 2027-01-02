import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import PurchasesPage from '@/components/views/purchases-view';
import { lastOrder } from './OrderSlip';
import { refundedInEgp, type OrderRefund } from './PurchaseRefundDialog';

/**
 * The purchase order pop-ups (owner 2026-12-24, mockup 04-1): the slip beside
 * the form must say what the save will store, whatever is typed, and an order's
 * own window what the server stored.
 */

const state = vi.hoisted(() => ({
  orders: [] as Record<string, unknown>[],
  detail: {} as Record<string, unknown>,
  rates: { USD: 50.86, CNY: 7.06, AED: 13.85 } as Record<string, number>,
  suppliers: [] as Record<string, unknown>[],
  searches: [] as string[],
  writes: [] as Array<{ url: string; body: Record<string, unknown> }>,
  answer: null as null | (() => Promise<unknown>),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ locale: 'en' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/en/cycles',
  useSearchParams: () => new URLSearchParams(''),
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/cycles',
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

const CYCLES = [
  { id: 'c-1', code: 'CYC-2026-0005', status: 'PURCHASING', originType: 'CHINA' },
  { id: 'c-2', code: 'CYC-2026-0004', status: 'SELLING', originType: 'CHINA' },
];
const PRODUCTS = [
  { id: 'p-1', sku: 'A-1', name: 'Intercom', nameAr: 'إنتركم', status: 'ACTIVE' },
  { id: 'p-2', sku: 'A-2', name: 'Headset', status: 'ACTIVE' },
  { id: 'p-3', sku: 'A-3', name: 'Old headset', status: 'INACTIVE' },
];

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, config?: { params?: { search?: string } }) => {
      const list = (data: unknown[]) => Promise.resolve({ data: { data, meta: { total: data.length, page: 1, pageSize: 9, totalPages: 1 } } });
      if (url === '/purchases') {
        const search = config?.params?.search;
        if (search) state.searches.push(search);
        return list(state.orders);
      }
      if (url.startsWith('/purchases/')) return Promise.resolve({ data: { data: state.detail } });
      if (url === '/cycles') return list(CYCLES);
      if (url === '/suppliers') return list(state.suppliers);
      if (url === '/products') return list(PRODUCTS);
      if (url === '/currency-rates/map') return Promise.resolve({ data: { data: state.rates } });
      return list([]);
    },
    put: (url: string, body: Record<string, unknown>) => {
      state.writes.push({ url, body });
      return state.answer ? state.answer() : Promise.resolve({ data: { data: {} } });
    },
    post: (url: string, body: Record<string, unknown>) => {
      state.writes.push({ url, body });
      if (url === '/suppliers') {
        const made = { id: 'sup-new', name: String(body.name), country: 'AE' };
        state.suppliers = [...state.suppliers, made];
        return Promise.resolve({ data: { data: made } });
      }
      return state.answer ? state.answer() : Promise.resolve({ data: { data: {} } });
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
const order = (over: Record<string, unknown> = {}) => ({
  id: 'po-1', reference: 'PO-1', cycleId: 'c-1', cycle: { code: 'CYC-2026-0005', status: 'PURCHASING' },
  supplierId: 'sup-1', supplier: { name: 'Example Parts' }, currency: 'USD', fxRateToEgp: '50.8600',
  orderedOn: '2026-10-06T00:00:00.000Z', status: 'DRAFT',
  items: [
    { id: 'i-1', productId: 'p-1', product: { name: 'Intercom', sku: 'A-1' }, orderedQty: '40', receivedQty: null, unitPrice: '62.0000', discount: '5', lineTotal: '2356.00' },
    { id: 'i-2', productId: 'p-2', product: { name: 'Headset', sku: 'A-2' }, orderedQty: '10', receivedQty: '4', unitPrice: '1.0000', discount: '0', lineTotal: '10.00' },
  ],
  ...over,
});
beforeEach(() => {
  state.orders = [order()];
  state.detail = { ...order(), supplierRefunds: [] };
  state.rates = { USD: 50.86, CNY: 7.06, AED: 13.85 };
  state.suppliers = [
    { id: 'sup-1', name: 'Example Parts', country: 'CN' },
    { id: 'sup-2', name: 'Example Parts Two', country: null },
  ];
  state.searches = [];
  state.writes = [];
  state.answer = null;
});
afterEach(() => cleanup());

let client: QueryClient;
function page(locale: 'en' | 'ar' = 'en') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider><PurchasesPage /></ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const t = en.purchases;
const flat = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const slip = () => screen.getByTestId('order-slip');
const inSlip = (id: string) => flat(within(slip()).getByTestId(id));
const field = (id: string, at = 0) => screen.getAllByTestId(id)[at] as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const pick = async (picker: HTMLElement, option: RegExp) => {
  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
const pickerOf = (name: string) =>
  document.querySelector(`input[name="${name}"]`)!.parentElement!.querySelector<HTMLElement>('[role="combobox"]')!;
const createButton = () => screen.getByRole('button', { name: t.createOrder });
const pickDay = async () => {
  fireEvent.click(document.querySelector('[data-date-picker="orderedDate"]')!);
  fireEvent.click(await screen.findByTestId('date-picker-today'));
};

async function open(locale: 'en' | 'ar' = 'en') {
  page(locale);
  await screen.findAllByTestId('purchase-card');
  fireEvent.click(screen.getByTestId('create-action'));
  await screen.findByTestId('order-slip');
}
async function line(at: number, product: RegExp, qty: string, price: string, discount = '') {
  fireEvent.click(screen.getByRole('button', { name: t.addItem }));
  await pick(within(screen.getAllByTestId('po-line')[at]).getByRole('combobox'), product);
  type(field('po-line-qty', at), qty);
  type(field('po-line-price', at), price);
  if (discount) type(field('po-line-discount', at), discount);
}
async function filled() {
  await open();
  await pick(pickerOf('cycleId'), /CYC-2026-0005/);
  await pick(pickerOf('supplierId'), /^Example Parts$/);
  await pick(pickerOf('currency'), /USD/);
  await pickDay();
  await line(0, /Intercom/, '40', '62');
  await line(1, /Headset/, '100', '21.5');
}

describe('the slip builds as the form is filled in', () => {
  it('says who, for which cycle, each line, the total, the pieces and the pounds', async () => {
    await filled();
    expect(inSlip('slip-supplier')).toBe('Example Parts');
    expect(inSlip('slip-from')).toBe('China · for CYC-2026-0005');
    expect(within(slip()).getAllByTestId('slip-line').map(flat)).toEqual(['Intercom2,480.00', 'Headset2,150.00']);
    expect(inSlip('slip-total')).toBe('4,630.00 USD');
    expect(inSlip('slip-pieces')).toBe('140 pieces · 235,481.80 EGP at 50.86');
    expect(within(slip()).getByText(en.codes.poStatus.DRAFT)).toBeTruthy();
  });

  it('posts exactly what the slip shows, in the shape the server takes', async () => {
    await filled();
    type(field('po-line-discount', 1), '2.5');
    expect(inSlip('slip-total')).toBe('4,576.25 USD');
    type(field('po-line-qty', 0), '1,000');
    expect(inSlip('slip-total')).toBe('64,096.25 USD');
    fireEvent.click(createButton());
    await waitFor(() => expect(state.writes).toHaveLength(1));
    const { url, body } = state.writes[0];
    expect(url).toBe('/cycles/c-1/purchases');
    expect(body).toEqual({
      supplierId: 'sup-1', currency: 'USD', fxRateToEgp: 50.86,
      orderedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      items: [
        { productId: 'p-1', orderedQty: 1000, unitPrice: 62, discount: 0 },
        { productId: 'p-2', orderedQty: 100, unitPrice: 21.5, discount: 2.5 },
      ],
    });
    await waitFor(() => expect(screen.queryByTestId('order-slip')).toBeNull());
  });

  it('a discount is a percent of the line, never pounds or dollars off it', async () => {
    await open();
    await line(0, /Intercom/, '40', '62', '5');
    expect(within(slip()).getAllByTestId('slip-line').map(flat)).toEqual(['Intercom2,356.00']);
    type(field('po-line-discount'), '100');
    expect(inSlip('slip-total')).toBe('0.00 CNY');
  });

  it('a discount over 100% or a quantity that is no number has no total: a dash, not a figure', async () => {
    await open();
    await line(0, /Intercom/, '40', '62');
    await line(1, /Headset/, '1', '10');
    type(field('po-line-discount'), '101');
    expect(within(slip()).getAllByTestId('slip-line').map(flat)).toEqual(['Intercom—', 'Headset10.00']);
    expect(inSlip('slip-total')).toBe('—');
    expect(within(slip()).queryByTestId('slip-pieces')).toBeNull();
    expect(field('po-line-discount').getAttribute('aria-invalid')).toBe('true');

    type(field('po-line-discount'), '');
    for (const bad of ['forty', '-4']) {
      type(field('po-line-qty'), bad);
      expect(inSlip('slip-total'), bad).toBe('—');
      expect(field('po-line-qty').getAttribute('aria-invalid'), bad).toBe('true');
    }
    type(field('po-line-qty'), '1,000');
    expect(inSlip('slip-total')).toBe('62,010.00 CNY');
  });

  it('pounds need no rate, and an emptied rate is shown as the 1 it is saved at', async () => {
    await open();
    await pick(pickerOf('cycleId'), /CYC-2026-0005/);
    await pick(pickerOf('supplierId'), /^Example Parts$/);
    await pickDay();
    await line(0, /Intercom/, '2', '10');
    expect(inSlip('slip-pieces')).toBe('2 pieces · 141.20 EGP at 7.06');
    const rate = document.querySelector<HTMLInputElement>('input[name="fxRate"]')!;
    type(rate, '0');
    expect(inSlip('slip-pieces')).toBe('2 pieces');
    // Changing the currency replaces the rate; EGP has none to show.
    await pick(pickerOf('currency'), /^EGP/);
    expect(inSlip('slip-pieces')).toBe('2 pieces');
    expect(inSlip('slip-total')).toBe('20.00 EGP');
    await pick(pickerOf('currency'), /AED/);
    expect(inSlip('slip-pieces')).toBe('2 pieces · 277.00 EGP at 13.85');
    type(document.querySelector<HTMLInputElement>('input[name="fxRate"]')!, '');
    expect(inSlip('slip-pieces')).toBe('2 pieces · 20.00 EGP at 1');
    fireEvent.click(createButton());
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0].body.fxRateToEgp).toBe(1);
  });

  it('removing a line takes its own, not the one under it', async () => {
    await filled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Intercom' }));
    expect(within(slip()).getAllByTestId('slip-line').map(flat)).toEqual(['Headset2,150.00']);
    expect(field('po-line-qty').value).toBe('100');
    expect(field('po-line-price').value).toBe('21.5');
  });

  it('− and + count, and never below nothing', async () => {
    await open();
    await line(0, /Intercom/, '1', '10');
    fireEvent.click(screen.getByRole('button', { name: 'One less: Intercom' }));
    expect(field('po-line-qty').value).toBe('0');
    expect((screen.getByRole('button', { name: 'One less: Intercom' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'One more: Intercom' }));
    expect(inSlip('slip-total')).toBe('10.00 CNY');
  });

  it('offers only cycles still buying and products still sold', async () => {
    await open();
    fireEvent.click(pickerOf('cycleId'));
    expect((await screen.findAllByRole('option')).map(flat).join()).not.toContain('CYC-2026-0004');
    fireEvent.click(pickerOf('cycleId'));
    fireEvent.click(screen.getByRole('button', { name: t.addItem }));
    fireEvent.click(within(screen.getByTestId('po-line')).getByRole('combobox'));
    await screen.findByRole('option', { name: /Intercom/ });
    expect(screen.queryByRole('option', { name: /Old headset/ })).toBeNull();
  });

  it('says it in Arabic, with the product’s Arabic name', async () => {
    await open('ar');
    fireEvent.click(screen.getByRole('button', { name: ar.purchases.addItem }));
    await pick(within(screen.getByTestId('po-line')).getByRole('combobox'), /إنتركم/);
    type(field('po-line-qty'), '3');
    type(field('po-line-price'), '10');
    expect(inSlip('slip-pieces')).toMatch(/^3 قطع · /);
    expect(within(slip()).getByTestId('slip-line').textContent).toContain('إنتركم');
  });
});

describe('the last order from a supplier', () => {
  it('is theirs, the latest by its day, and never a cancelled one', async () => {
    state.orders = [
      order({ id: 'x', supplierId: 'sup-2', orderedOn: '2026-12-01T00:00:00.000Z', items: [{ lineTotal: '999' }] }),
      order({ id: 'y', status: 'CANCELLED', orderedOn: '2026-11-20T00:00:00.000Z', items: [{ lineTotal: '888' }] }),
      order({ id: 'z', orderedOn: '2026-08-01T00:00:00.000Z', items: [{ lineTotal: '777' }] }),
      order(),
    ];
    await open();
    await pick(pickerOf('supplierId'), /^Example Parts$/);
    const said = await screen.findByTestId('slip-last-order');
    expect(flat(said)).toMatch(/Oct 6, 2026, at 2,366\.00 USD\.$/);
    expect(state.searches).toContain('Example Parts');
  });

  it('a supplier never ordered from, or one with no lines on the order, has no such line', async () => {
    expect(lastOrder([], 'sup-1')).toBeNull();
    state.orders = [order({ items: [] })];
    await open();
    await pick(pickerOf('supplierId'), /^Example Parts$/);
    await waitFor(() => expect(state.searches).toContain('Example Parts'));
    await act(async () => {});
    expect(screen.queryByTestId('slip-last-order')).toBeNull();
    await pick(pickerOf('supplierId'), /Example Parts Two/);
    await waitFor(() => expect(state.searches).toContain('Example Parts Two'));
    await act(async () => {});
    expect(screen.queryByTestId('slip-last-order')).toBeNull();
    expect(within(slip()).queryByTestId('slip-from')).toBeNull();
  });
});

describe('the form keeps what was typed, once', () => {
  it('a refusal says why and keeps every value; the next try goes through', async () => {
    await filled();
    state.answer = () => Promise.reject({ response: { data: { error: { code: 'QTY_NOT_POSITIVE', message: 'x' } } } });
    fireEvent.click(createButton());
    await screen.findByText(en.errors.QTY_NOT_POSITIVE);
    expect(field('po-line-qty').value).toBe('40');
    expect(inSlip('slip-total')).toBe('4,630.00 USD');
    state.answer = null;
    fireEvent.click(createButton());
    await waitFor(() => expect(state.writes).toHaveLength(2));
  });

  it('two clicks save one order', async () => {
    await filled();
    state.answer = () => new Promise(() => {});
    const form = document.getElementById('purchase-create-form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await act(async () => {});
    expect(state.writes).toHaveLength(1);
  });

  it('a list that loads again leaves the form alone', async () => {
    await filled();
    await act(async () => {
      await client.invalidateQueries();
    });
    expect(field('po-line-qty', 1).value).toBe('100');
    expect(inSlip('slip-supplier')).toBe('Example Parts');
    expect(inSlip('slip-total')).toBe('4,630.00 USD');
  });

  it('saved empty it asks for the cycle, the supplier and the day, and sends nothing', async () => {
    await open();
    fireEvent.click(createButton());
    expect((await screen.findAllByRole('alert')).map(flat).join()).toMatch(/Cycle.*Supplier.*Ordered on/);
    expect(state.writes).toHaveLength(0);
  });

  it('closed any way, the next one opens empty: a supplier made with + is not left behind', async () => {
    await open();
    for (const close of [en.common.cancel, en.common.close]) {
      fireEvent.click(document.querySelector('[data-quick-create="supplier"]')!);
      const inner = await waitFor(() => document.querySelector<HTMLElement>('[data-quick-create-dialog="supplier"]')!);
      type(inner.querySelector('input[name="name"]')!, `Made ${close}`);
      fireEvent.click(inner.querySelector('input[name="countryCard"][value="CN"]')!);
      fireEvent.click(inner.querySelector('button[type="submit"]')!);
      await waitFor(() => expect(inSlip('slip-supplier')).toBe(`Made ${close}`));
      fireEvent.click(screen.getByRole('button', { name: t.addItem }));
      expect(screen.getAllByTestId('po-line')).toHaveLength(1);

      fireEvent.click(within(slip().closest<HTMLElement>('[role="dialog"]')!).getByRole('button', { name: close }));
      await waitFor(() => expect(screen.queryByTestId('order-slip')).toBeNull());
      fireEvent.click(screen.getByTestId('create-action'));
      expect(inSlip('slip-supplier')).toBe(t.slipNoSupplier);
      expect(screen.queryAllByTestId('po-line')).toHaveLength(0);
      state.suppliers = state.suppliers.filter((s) => s.id !== 'sup-new');
    }
  });
});

const openOrder = async () => {
  page();
  fireEvent.click((await screen.findAllByTestId('purchase-card'))[0]);
  await screen.findByTestId('record-refund-action');
  await act(async () => {});
};
const refund = (over: Partial<OrderRefund> = {}): OrderRefund => ({
  id: 'r-1', amount: '10.00', currency: 'USD', fxRateToEgp: '50.8600', reason: 'Short', recordedOn: '2026-10-10T00:00:00.000Z', reversedAt: null, ...over,
});

describe('an order’s own window', () => {
  it('shows the totals the server stored, and the discount as the percent it is', async () => {
    page();
    const card = (await screen.findAllByTestId('purchase-card'))[0];
    expect(flat(card)).toContain('2,366.00 USD');
    fireEvent.click(card);
    const dialog = await screen.findByRole('dialog');
    expect(flat(dialog)).toContain('5%');
    expect(flat(dialog)).toContain('2,356.00 USD');
    expect(flat(dialog)).toContain('2,366.00 USD');
    // 40 × 62 − 5, which is what it said while the percent was read as an amount.
    expect(flat(dialog)).not.toContain('2,475.00');
  });

  it('lists the refunds the server sends, in their own currency, an undone one marked', async () => {
    state.detail = { ...order(), supplierRefunds: [refund(), refund({ id: 'r-2', amount: '500', currency: 'EGP', fxRateToEgp: '1', reason: null, reversedAt: '2026-10-12T00:00:00.000Z' })] };
    await openOrder();
    const rows = (await screen.findAllByTestId('order-refund')).map(flat);
    expect(rows[0]).toMatch(/^10\.00 USDShortOct 10, 2026$/);
    expect(rows[1]).toContain('500.00 EGP');
    expect(rows[1]).toContain(en.shipment.refundUndoneBadge);
    expect(screen.queryByText(t.noRefundsTitle)).toBeNull();
  });
});

describe('the rate of an order still in draft', () => {
  const openRate = async () => {
    page();
    fireEvent.click((await screen.findAllByTestId('purchase-card'))[0]);
    fireEvent.click(await screen.findByTestId('change-rate-action'));
    return screen.findByTestId('order-rate-dialog');
  };
  const rateBox = () => document.getElementById('order-rate') as HTMLInputElement;

  it('starts at the order’s own rate, says the pounds as it is typed, and saves it once', async () => {
    const dialog = await openRate();
    expect(rateBox().value).toBe('50.86');
    type(rateBox(), '51.5');
    // 2,366.00 USD at 51.5
    expect(flat(within(dialog).getByTestId('order-rate-hint'))).toContain('121,849.00');
    state.detail = { ...order({ fxRateToEgp: '51.5000' }), supplierRefunds: [] };
    fireEvent.submit(rateBox().closest('form')!);
    fireEvent.submit(rateBox().closest('form')!);
    await waitFor(() => expect(screen.queryByTestId('order-rate-dialog')).toBeNull());
    expect(state.writes).toEqual([{ url: '/purchases/po-1/rate', body: { fxRateToEgp: 51.5 } }]);
    // The window under it was opened from the old card: it must say the new rate.
    await waitFor(() => expect(flat(screen.getByTestId('order-rate'))).toBe('51.5000'));
  });

  it('a refusal stays in the window with what was typed', async () => {
    state.answer = () => Promise.reject({ response: { status: 400, data: { error: { code: 'PO_RATE_LOCKED', message: 'x', params: { reference: 'PO-1' } } } } });
    const dialog = await openRate();
    type(rateBox(), '51.5');
    fireEvent.submit(rateBox().closest('form')!);
    await waitFor(() => expect(flat(dialog)).toContain('PO-1 is confirmed, so its rate no longer changes.'));
    expect(rateBox().value).toBe('51.5');
  });

  it.each([
    ['a confirmed order', { status: 'CONFIRMED' }],
    ['an order in pounds', { currency: 'EGP', fxRateToEgp: '1.0000' }],
    ['a cycle past buying', { cycle: { code: 'CYC-2026-0005', status: 'IN_TRANSIT' } }],
  ])('%s offers no change', async (_, over) => {
    state.orders = [order(over)];
    state.detail = { ...order(over), supplierRefunds: [] };
    page();
    fireEvent.click((await screen.findAllByTestId('purchase-card'))[0]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(t.noRefundsTitle);
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryByTestId('change-rate-action')).toBeNull();
  });
});

describe('recording a supplier’s refund', () => {
  const openRefund = async () => {
    await openOrder();
    fireEvent.click(screen.getByTestId('record-refund-action'));
    return screen.findByTestId('order-refund-summary');
  };
  const amount = () => document.getElementById('purchase-refund-amount') as HTMLInputElement;
  const today = async () => {
    fireEvent.click(document.querySelector('[data-date-picker="recordedOn"]')!);
    fireEvent.click(await screen.findByTestId('date-picker-today'));
  };

  it('counts what came back already, never an undone one, and takes this one off as it is typed', async () => {
    state.detail = { ...order(), supplierRefunds: [refund(), refund({ id: 'r-2', amount: '1000', reversedAt: '2026-10-12T00:00:00.000Z' })] };
    const panel = await openRefund();
    // 2,366 × 50.86 = 120,334.76; 10 × 50.86 = 508.60.
    expect(flat(panel)).toContain('120,334.76 EGP');
    expect(flat(panel)).toContain('508.60 EGP');
    expect(flat(screen.getByTestId('order-cost-left'))).toContain('119,826.16 EGP');
    type(amount(), '100');
    expect(flat(screen.getByTestId('order-cost-left'))).toContain('114,740.16 EGP');
  });

  it('all of it is allowed, a cent more is said at once and nothing goes below zero', async () => {
    await openRefund();
    type(amount(), '2366');
    expect(screen.queryByText(t.moreThanOrder)).toBeNull();
    expect(flat(screen.getByTestId('order-cost-left'))).toContain('0.00 EGP');
    type(amount(), '2366.01');
    expect(screen.getByText(t.moreThanOrder)).toBeTruthy();
    expect(flat(screen.getByTestId('order-cost-left'))).not.toContain('-');
  });

  it('two clicks record it once, in the order’s currency and rate', async () => {
    await openRefund();
    type(amount(), '100');
    type(document.getElementById('purchase-refund-reason')!, 'Three damaged');
    await today();
    state.answer = () => new Promise(() => {});
    const form = document.getElementById('purchases-3-form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await act(async () => {});
    expect(state.writes).toEqual([
      { url: '/purchases/po-1/refunds', body: { amount: 100, currency: 'USD', fxRateToEgp: '50.8600', reason: 'Three damaged', recordedOn: expect.stringMatching(/^\d{4}-/) } },
    ]);
  });

  it('refused, it keeps what was typed; closed, it forgets it', async () => {
    await openRefund();
    type(amount(), '9999');
    await today();
    state.answer = () => Promise.reject({ response: { data: { error: { code: 'REFUND_EXCEEDS_ORDER', message: 'x', params: { refund: '1', reference: 'PO-1', order: '2', refunded: '3' } } } } });
    fireEvent.submit(document.getElementById('purchases-3-form')!);
    await screen.findByText(/more than is left on PO-1/);
    expect(amount().value).toBe('9,999');
    const dialog = amount().closest<HTMLElement>('[role="dialog"]')!;
    fireEvent.click(within(dialog).getByRole('button', { name: en.common.cancel }));
    fireEvent.click(screen.getByTestId('record-refund-action'));
    expect(amount().value).toBe('');
  });

  it('refunds add up to the cent as the server books each', () => {
    expect(refundedInEgp([])).toBe(0);
    expect(refundedInEgp([refund({ amount: '0.1', fxRateToEgp: '1' }), refund({ amount: '0.2', fxRateToEgp: '1' })])).toBe(0.3);
    expect(refundedInEgp([refund({ amount: '1.005', fxRateToEgp: '1' })])).toBe(1.01);
  });
});
