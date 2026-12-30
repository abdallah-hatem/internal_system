import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { SaleOrderForm, type SaleFormProduct } from './SaleOrderForm';

/**
 * "Pay from his balance" (BUSINESS_LOGIC §7c, owner 2026-12-30): a merchant's
 * money with us pays for his order as the sale is made — in New Order, on a
 * saved draft and when samples become a sale — unless it is switched off. An
 * order paid that way can be cancelled, and his money goes back to him.
 */

const role = vi.hoisted(() => ({ value: 'CORE_PARTNER' }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'p@x.z', role: role.value }, isLoading: false }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.address),
  useParams: () => ({ locale: 'en' }),
  usePathname: () => '/en/sales',
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const state = vi.hoisted(() => ({
  orders: [] as { id: string }[],
  customers: [] as unknown[],
  products: [] as unknown[],
  stock: [] as unknown[],
  /** What GET /customers/:id/balance answers. */
  balance: (() => new Promise(() => {})) as () => Promise<unknown>,
  balanceAsked: [] as string[],
  answer: (() => new Promise(() => {})) as (url: string) => Promise<unknown>,
  /** The page's address, after the question mark. */
  address: '',
}));
const post = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      const page = (rows: unknown[]) =>
        Promise.resolve({ data: { data: rows, meta: { nextCursor: null, page: 1, pageSize: 10, total: rows.length, totalPages: 1 } } });
      if (/^\/customers\/[^/]+\/balance$/.test(url)) {
        state.balanceAsked.push(url);
        return state.balance();
      }
      if (url === '/sales/orders') return page(state.orders);
      if (url === '/customers') return page(state.customers);
      if (url === '/products') return page(state.products);
      if (url === '/inventory') return page(state.stock);
      if (/\/history$/.test(url)) {
        return Promise.resolve({ data: { data: { events: [], products: [], owes: '0.00', replayedOwes: '0.00' } } });
      }
      if (url.startsWith('/sales/orders/samples-at-shop')) return Promise.resolve({ data: { data: [] } });
      const m = url.match(/^\/sales\/orders\/([^/]+)$/);
      if (m) return Promise.resolve({ data: { data: state.orders.find((o) => o.id === m[1]) } });
      return page([]);
    },
    post: (path: string, ...args: unknown[]) => {
      if (path === '/sales/price-check') return new Promise(() => {});
      post(path, ...args);
      return state.answer(path);
    },
  },
}));

import SalesPage from '@/app/[locale]/sales/page';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  role.value = 'CORE_PARTNER';
  state.orders = [];
  state.customers = [];
  state.products = [];
  state.stock = [];
  state.balance = () => new Promise(() => {});
  state.balanceAsked = [];
  state.address = '';
  state.answer = () => new Promise(() => {});
  post.mockClear();
});
afterEach(cleanup);

const withProviders = (page: ReactNode, locale: 'en' | 'ar' = 'en') => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>{page}</ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return client;
};
const text = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ');
const theSwitch = () => screen.getByTestId('pay-from-balance-switch') as HTMLInputElement;
const ok = (data: unknown) => () => Promise.resolve({ data: { data } });
const has = (balance: string) => ok({ balance, owes: '0.00', samples: { units: 0, costEgp: '0.00' }, downPayments: [], givenBack: [] });

// ── New Order ───────────────────────────────────────────────────────────

const RICH = { id: 'c-rich', displayName: 'Nile Motors', type: 'B2B', creditBalance: '100000.00' };
const OTHER = { id: 'c-other', displayName: 'Delta Bikes', type: 'B2B', creditBalance: '500.00' };
const NONE = { id: 'c-none', displayName: 'Mona Parts', type: 'B2B', creditBalance: '0.00' };
const PISTON: SaleFormProduct = {
  id: 'p-1',
  name: 'Piston kit',
  sku: 'PK-1',
  prices: [{ channel: 'B2B', amount: 1800 }],
  listPrices: {
    B2B: { amount: '1800.00', currency: 'EGP', source: 'SET' },
    B2C: { amount: '1800.00', currency: 'EGP', source: 'SET' },
  },
};

function newOrder(customerId = RICH.id, locale: 'en' | 'ar' = 'en') {
  const onSaved = vi.fn();
  withProviders(
    <SaleOrderForm
      customers={[RICH, OTHER, NONE]}
      products={[PISTON]}
      stock={[{ productId: PISTON.id, availableStock: 600 }]}
      title="New sale"
      onCancel={() => {}}
      onSaved={onSaved}
      initialCustomerId={customerId}
    />,
    locale,
  );
  return onSaved;
}
function addPiston(quantity: string, price?: string) {
  fireEvent.click(screen.getByTestId('sale-product-search'));
  fireEvent.click(screen.getByRole('option', { name: /Piston kit/ }));
  const line = screen.getAllByTestId('sale-line').at(-1)!;
  set(line, 'quantity', quantity);
  if (price) set(line, 'unitPrice', price);
}
function set(line: HTMLElement, name: string, value: string) {
  const input = line.querySelector<HTMLInputElement>(`[data-field="${name}"]`)!;
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe('New Order', () => {
  it('nothing on the order yet: there is nothing to pay, so it does not ask', () => {
    newOrder();
    expect(screen.queryByTestId('pay-from-balance')).toBeNull();
  });

  it('on by default: his balance pays part, and it says what he still owes', () => {
    newOrder();
    addPiston('100', '3000');
    expect(theSwitch().checked).toBe(true);
    expect(text('pay-from-balance')).toContain('He has 100,000.00 EGP with us');
    expect(text('balance-order-total')).toContain('300,000.00');
    expect(text('balance-pays')).toContain('100,000.00');
    expect(text('balance-still-owes')).toContain('200,000.00');
    expect(text('balance-left')).toContain('0.00');
    // Confirm & paid takes the rest in cash, and says so before it is pressed.
    expect(text('balance-rest-in-cash')).toContain('200,000.00 EGP');
  });

  it('a balance bigger than the order pays all of it, and the rest stays his', () => {
    newOrder();
    addPiston('10', '1800');
    expect(text('balance-pays')).toContain('18,000.00');
    expect(text('balance-still-owes')).toContain('0.00');
    expect(text('balance-left')).toContain('82,000.00');
    expect(screen.queryByTestId('balance-rest-in-cash')).toBeNull();
  });

  it('one cent more than his balance is one cent owed, exactly', () => {
    newOrder();
    addPiston('1', '100000.01');
    expect(text('balance-still-owes')).toContain('0.01');
    expect(text('balance-left')).toContain('0.00');
  });

  it('Create & confirm sends it; the page is told what his balance paid', async () => {
    state.answer = ok({ id: 'o-9', orderNo: 'ORD-2026-00009', status: 'PARTIALLY_PAID', fromBalance: '100000.00' });
    const onSaved = newOrder();
    addPiston('100', '3000');
    fireEvent.click(screen.getByTestId('sale-submit'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ confirm: true, payFromBalance: true });
    expect(onSaved.mock.calls[0][0].order.fromBalance).toBe('100000.00');
  });

  it('Confirm & paid sends both: his balance first, the rest in cash', async () => {
    newOrder();
    addPiston('100', '3000');
    fireEvent.click(screen.getByTestId('sale-submit-paid'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ confirm: true, paid: true, payFromBalance: true });
  });

  it('a draft is not a sale: his balance is not sent for one, even with the switch on', async () => {
    newOrder();
    addPiston('10');
    expect(theSwitch().checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: en.sales.saveDraft }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect('payFromBalance' in (post.mock.calls[0][1] as object)).toBe(false);
  });

  it('switched off: the figures go, and nothing about it is sent', async () => {
    newOrder();
    addPiston('10');
    fireEvent.click(theSwitch());
    expect(screen.queryByTestId('pay-from-balance-figures')).toBeNull();
    fireEvent.click(screen.getByTestId('sale-submit'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect('payFromBalance' in (post.mock.calls[0][1] as object)).toBe(false);
  });

  it('switched off stays off while the order changes', () => {
    newOrder();
    addPiston('10');
    fireEvent.click(theSwitch());
    set(screen.getAllByTestId('sale-line')[0], 'quantity', '20');
    expect(theSwitch().checked).toBe(false);
  });

  it('another customer is another balance: his own figure, and on again', () => {
    newOrder();
    addPiston('10');
    fireEvent.click(theSwitch());
    fireEvent.click(screen.getAllByRole('combobox')[0]);
    fireEvent.click(screen.getByRole('option', { name: /Delta Bikes/ }));
    expect(theSwitch().checked).toBe(true);
    expect(text('balance-pays')).toContain('500.00');
    fireEvent.click(screen.getAllByRole('combobox')[0]);
    fireEvent.click(screen.getByRole('option', { name: /Mona Parts/ }));
    expect(screen.queryByTestId('pay-from-balance')).toBeNull();
  });

  it('nobody with no balance is asked, and nothing about it is sent', async () => {
    newOrder(NONE.id);
    addPiston('10');
    expect(screen.queryByTestId('pay-from-balance')).toBeNull();
    fireEvent.click(screen.getByTestId('sale-submit'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect('payFromBalance' in (post.mock.calls[0][1] as object)).toBe(false);
  });

  it('samples and a walk-in charge him nothing, so neither asks', () => {
    newOrder();
    addPiston('10');
    expect(screen.getByTestId('pay-from-balance')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: en.sales.sheet.samples }));
    expect(screen.queryByTestId('pay-from-balance')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: en.sales.walkIn }));
    expect(screen.queryByTestId('pay-from-balance')).toBeNull();
  });

  it('in Arabic, the question and its figures are Arabic', () => {
    newOrder(RICH.id, 'ar');
    addPiston('10');
    const box = screen.getByTestId('pay-from-balance');
    for (const key of ['payFrom', 'orderTotal', 'fromBalance', 'stillOwes', 'balanceLeft'] as const) {
      expect(box.textContent).toContain(ar.customerBalance[key]);
    }
    expect(text('balance-pays')).toContain('18,000.00');
  });
});

// ── A saved order ───────────────────────────────────────────────────────

const order = (over: Record<string, unknown>) => ({
  id: 'o-1',
  orderNo: 'ORD-2026-00003',
  customerId: 'c-rich',
  customer: { displayName: 'Nile Motors' },
  channel: 'B2B',
  status: 'DRAFT',
  total: '3750.00',
  outstanding: '3750.00',
  currency: 'EGP',
  version: 4,
  createdAt: '2026-12-01T09:00:00.000Z',
  orderedAt: '2026-12-01T09:00:00.000Z',
  items: [
    { id: 'i-1', productId: 'p-1', product: { name: 'Piston kit', sku: 'PK-1' }, quantity: '3', unitPrice: '1250', discount: '0', lineTotal: '3750', allocations: [] },
  ],
  paymentAllocations: [],
  contractPlan: null,
  samples: null,
  ...over,
});
async function openOrder(locale: 'en' | 'ar' = 'en') {
  const client = withProviders(<SalesPage />, locale);
  const table = await screen.findByTestId('sales-table');
  fireEvent.click(table.querySelector<HTMLElement>('[data-testid="sale-row"]')!);
  await screen.findByTestId('order-details');
  return client;
}
const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement;

describe('confirming a saved draft', () => {
  it('he has money with us: it asks, and Confirm uses it; the message says what it paid', async () => {
    state.orders = [order({})];
    state.balance = has('1000.00');
    state.answer = ok({ id: 'o-1', status: 'PARTIALLY_PAID', fromBalance: '1000.00' });
    await openOrder();
    await screen.findByTestId('pay-from-balance');
    expect(text('balance-still-owes')).toContain('2,750.00');
    fireEvent.click(button('order-confirm'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0].slice(0, 2)).toEqual(['/sales/orders/o-1/confirm', { version: 4, payFromBalance: true }]);
    await waitFor(() => expect(document.body.textContent).toContain('1,000.00 EGP came from his balance'));
  });

  it('switched off, Confirm & paid is sent as before, all of it cash', async () => {
    state.orders = [order({})];
    state.balance = has('1000.00');
    await openOrder();
    await screen.findByTestId('pay-from-balance');
    fireEvent.click(theSwitch());
    fireEvent.click(button('order-confirm-paid'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0].slice(0, 2)).toEqual(['/sales/orders/o-1/confirm-and-pay', { version: 4 }]);
  });

  it('until it is known whether he has any, it cannot be confirmed without a word about it', async () => {
    state.orders = [order({})];
    let arrive: (v: unknown) => void = () => {};
    state.balance = () => new Promise((resolve) => (arrive = resolve));
    await openOrder();
    await waitFor(() => expect(state.balanceAsked).toHaveLength(1));
    expect(button('order-confirm').disabled).toBe(true);
    expect(button('order-confirm-paid').disabled).toBe(true);
    arrive({ data: { data: { balance: '9000.00', owes: '0.00' } } });
    await screen.findByTestId('pay-from-balance');
    expect(button('order-confirm').disabled).toBe(false);
  });

  it('his balance cannot be read: the sale is not held up, and nothing is claimed', async () => {
    state.orders = [order({})];
    state.balance = () => Promise.reject(new Error('down'));
    await openOrder();
    await waitFor(() => expect(button('order-confirm').disabled).toBe(false));
    expect(screen.queryByTestId('pay-from-balance')).toBeNull();
    fireEvent.click(button('order-confirm'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toEqual({ version: 4 });
  });

  it('a confirmed order, a walk-in draft and one in dirhams never ask', async () => {
    for (const over of [{ status: 'CONFIRMED' }, { customer: { displayName: 'Walk-in', isWalkIn: true } }, { currency: 'AED' }]) {
      state.orders = [order(over)];
      state.balance = has('1000.00');
      await openOrder();
      expect(state.balanceAsked, JSON.stringify(over)).toEqual([]);
      expect(screen.queryByTestId('pay-from-balance')).toBeNull();
      cleanup();
    }
  });
});

const allocation = (amount: string, appliedOn: string | null, status = 'RECORDED') => ({
  id: `a-${amount}-${appliedOn}`,
  paymentId: 'pay-1',
  amount,
  appliedOn,
  payment: { id: 'pay-1', amount: '100000.00', method: 'INSTAPAY', reference: null, receivedOn: '2026-12-01', status },
});
/** The bar's own button, or the one under More. */
async function cancelButton() {
  if (!screen.queryByTestId('order-cancel') && screen.queryByTestId('order-more')) fireEvent.click(screen.getByTestId('order-more'));
  return screen.queryByTestId('order-cancel');
}

describe('an order his balance paid', () => {
  it('says how much of it came from his balance', async () => {
    state.orders = [order({ status: 'PARTIALLY_PAID', outstanding: '2750.00', paymentAllocations: [allocation('1000.00', '2026-12-02')] })];
    await openOrder();
    await waitFor(() => expect(text('order-from-balance')).toContain('1,000.00 EGP'));
  });

  it('can be cancelled, and the question says what goes back to his balance', async () => {
    state.orders = [order({ status: 'PAID', outstanding: '0.00', paymentAllocations: [allocation('3000.00', '2026-12-02'), allocation('750.00', '2026-12-03')] })];
    state.answer = ok({ id: 'o-1', status: 'CANCELLED', backToBalance: '3750.00' });
    await openOrder();
    await screen.findByTestId('order-from-balance');
    fireEvent.click((await cancelButton())!);
    expect((await screen.findByTestId('cancel-to-balance')).textContent!.replace(/[\u2066-\u2069]/g, '')).toContain('3,750.00 EGP');
    const dialogs = screen.getAllByRole('dialog');
    fireEvent.click(within(dialogs.at(-1)!).getByRole('button', { name: en.sales.cancel }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][0]).toBe('/sales/orders/o-1/cancel');
    await waitFor(() => expect(document.body.textContent).toContain('3,750.00 EGP is his balance again'));
  });

  it('with any money paid on it directly, it cannot: that is a return', async () => {
    state.orders = [order({ status: 'PAID', outstanding: '0.00', paymentAllocations: [allocation('3000.00', '2026-12-02'), allocation('750.00', null)] })];
    await openOrder();
    await screen.findByTestId('order-from-balance');
    expect(await cancelButton()).toBeNull();
  });

  it('pieces he already had: the question says they stay with him, and only the rest comes to our shelf', async () => {
    const lines = (quantity: string) => [{ ...order({}).items[0], quantity }];
    state.orders = [order({ status: 'CONFIRMED', heldBeforeSale: '30', items: lines('35') })];
    state.answer = ok({ id: 'o-1', status: 'CANCELLED', backToBalance: '0.00', stillWithShop: [{ id: 'o-9', orderNo: 'ORD-2026-00090', units: 30 }] });
    await openOrder();
    fireEvent.click((await cancelButton())!);
    expect((await screen.findByTestId('cancel-with-him')).textContent).toBe('30 pieces with him, with no price again.');
    expect(document.body.textContent).toContain('5 units, into stock.');
    expect(document.body.textContent).not.toContain(en.sales.cancelGoesBack);
    fireEvent.click(within(screen.getAllByRole('dialog').at(-1)!).getByRole('button', { name: en.sales.cancel }));
    await waitFor(() => expect(document.body.textContent).toContain('What he already had is still with him, on ORD-2026-00090.'));
    cleanup();

    // All of them were his: nothing comes to our shelf, so nothing says it does.
    state.orders = [order({ status: 'CONFIRMED', heldBeforeSale: '1', items: lines('1') })];
    await openOrder();
    fireEvent.click((await cancelButton())!);
    expect((await screen.findByTestId('cancel-with-him')).textContent).toBe('1 piece with him, with no price again.');
    expect(document.body.textContent).not.toContain('into stock');
  });

  it('nothing from his balance: cancelling says nothing about it', async () => {
    state.orders = [order({ status: 'CONFIRMED' })];
    await openOrder();
    fireEvent.click((await cancelButton())!);
    await screen.findByText(en.sales.cancelStops);
    expect(screen.queryByTestId('cancel-to-balance')).toBeNull();
  });
});

describe('samples he is buying', () => {
  const SAMPLES = order({
    status: 'SAMPLES',
    total: '0.00',
    outstanding: '0.00',
    items: [
      { id: 'i-1', productId: 'p-1', product: { name: 'Piston kit', sku: 'PK-1' }, quantity: '30', unitPrice: '0', discount: '0', lineTotal: '0', allocations: [{ id: 'al', inventoryBatchId: 'b', qty: '30', unitCostEgp: '100', cogsEgp: '3000.00' }] },
    ],
    samples: { open: true, unitsOut: '30', leftOn: '2026-12-02', daysAtShop: 10, reminderOn: '2026-12-16', remindedAt: null, decidedAt: null },
  });

  it('the agreed price is paid from his balance, and it is sent with the sale', async () => {
    state.orders = [SAMPLES];
    state.customers = [RICH];
    state.products = [PISTON];
    await openOrder();
    fireEvent.click(await screen.findByTestId('samples-buying'));
    await screen.findByTestId('sale-order-form');
    await screen.findByTestId('pay-from-balance');
    const line = screen.getAllByTestId('sale-line')[0];
    set(line, 'unitPrice', '1000');
    expect(text('balance-order-total')).toContain('30,000.00');
    expect(text('balance-left')).toContain('70,000.00');
    fireEvent.click(screen.getByTestId('sale-submit'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][0]).toBe('/sales/orders/o-1/samples/convert');
    expect(post.mock.calls[0][1]).toMatchObject({ payFromBalance: true });
  });
});

/**
 * His page was read before the sale: owing nothing, he was not offered "Use his
 * balance", and it stayed missing after a sale he owes for until the page was
 * loaded again (e2e TC-BAL-02, 2026-12-30). Whatever changes what he owes, or
 * what is with him, reads his figures again.
 */
describe('what was read of him before is read again', () => {
  const HIS = ['customer', 'c-rich', 'balance'];
  const readBefore = (client: QueryClient) => client.setQueryData(HIS, { balance: '1000.00', owes: '0.00' });
  const readAgain = (client: QueryClient) => client.getQueryState(HIS)?.isInvalidated;
  /** On the Sales page, a new order for him with one piston kit at 700. */
  async function newSale() {
    state.address = 'new=1&customer=c-rich';
    state.customers = [RICH];
    state.products = [PISTON];
    state.stock = [{ productId: PISTON.id, availableStock: 600 }];
    const client = withProviders(<SalesPage />);
    await screen.findByTestId('sale-order-form');
    fireEvent.click(screen.getByTestId('sale-product-search'));
    fireEvent.click(await screen.findByRole('option', { name: /Piston kit/ }));
    set(screen.getAllByTestId('sale-line').at(-1)!, 'unitPrice', '700');
    readBefore(client);
    return client;
  }

  it('a sale he owes for, his balance not used', async () => {
    state.answer = ok({ id: 'o-9', orderNo: 'ORD-9', status: 'CONFIRMED', fromBalance: '0.00' });
    const client = await newSale();
    fireEvent.click(theSwitch());
    fireEvent.click(screen.getByTestId('sale-submit'));
    await waitFor(() => expect(readAgain(client)).toBe(true));
  });

  it('a draft changes nothing of his', async () => {
    state.answer = ok({ id: 'o-9', orderNo: 'ORD-9', status: 'DRAFT' });
    const client = await newSale();
    fireEvent.click(screen.getByRole('button', { name: en.sales.saveDraft }));
    await waitFor(() => expect(screen.queryByTestId('sale-order-form')).toBeNull());
    expect(readAgain(client)).toBe(false);
  });

  it('samples written off are no longer with him', async () => {
    state.orders = [
      order({
        status: 'SAMPLES', total: '0.00', outstanding: '0.00',
        samples: { open: true, unitsOut: '3', leftOn: '2026-12-02', daysAtShop: 10, reminderOn: '2026-12-16', remindedAt: null, decidedAt: null },
      }),
    ];
    state.answer = ok({ id: 'o-1' });
    const client = await openOrder();
    readBefore(client);
    fireEvent.click(await screen.findByTestId('order-more'));
    fireEvent.click(await screen.findByTestId('samples-write-off'));
    fireEvent.click(await screen.findByTestId('samples-write-off-confirm'));
    await waitFor(() => expect(readAgain(client)).toBe(true));
  });
});
