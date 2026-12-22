import type { ComponentProps } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { Dialog } from '@/components/ui/dialog';
import { ToastProvider } from '@/components/ui/toast';

/**
 * The order pop-up, money first (owner's pick 2026-12-22): the three figures
 * across the top say nothing untrue, and every action an order had before is
 * still offered — and only to who, and when, it was.
 */

const role = vi.hoisted(() => ({ value: 'CORE_PARTNER' }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'p@x.z', role: role.value }, isLoading: false }),
}));
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ locale: 'en' }),
  usePathname: () => '/en/sales',
}));
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
const state = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('@/lib/api', () => ({
  api: {
    get: () => (state.history ? Promise.resolve({ data: { data: state.history } }) : new Promise(() => {})),
    post: () => new Promise(() => {}),
  },
}));

import { OrderDetailsDialog, type SaleOrder } from './order-details-dialog';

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
  state.history = null;
  push.mockClear();
});
afterEach(cleanup);

const paid = (amount: string, status = 'RECORDED') => ({
  id: `a-${amount}-${status}`,
  paymentId: 'p',
  amount: amount as unknown as number,
  payment: { id: 'p', amount: 0, method: 'CASH', reference: 'R', receivedOn: '2026-12-12', status },
});
const ORDER = {
  id: 'o-1',
  orderNo: 'ORD-2026-00139',
  customerId: 'c-1',
  customer: { displayName: 'Nile Motors' },
  branch: { id: 'b-1', name: 'Tanta' },
  channel: 'B2B',
  status: 'PARTIALLY_PAID',
  total: '6700.00',
  valueNowEgp: '6700.00',
  outstanding: '4200.00',
  currency: 'EGP',
  version: 1,
  createdAt: '2026-12-10T09:00:00.000Z',
  orderedAt: '2026-12-10T09:00:00.000Z',
  items: [
    {
      id: 'i-1', productId: 'p-1', product: { name: 'Brake pads', sku: 'BP-1' },
      quantity: '12', unitPrice: '185', discount: '0', lineTotal: '2220', allocations: [],
    },
  ],
  paymentAllocations: [paid('2500.00')],
  contractPlan: null,
  samples: null,
} as unknown as SaleOrder;

const handlers = () => ({
  onClose: vi.fn(), onConfirm: vi.fn(), onConfirmPaid: vi.fn(), onCancel: vi.fn(), onRecordReturn: vi.fn(),
  onRecordPayment: vi.fn(), onContract: vi.fn(), onAdjustPrice: vi.fn(), onSamplesBuying: vi.fn(),
  onSamplesReturned: vi.fn(), onSamplesWriteOff: vi.fn(),
});

function open(over: Partial<SaleOrder> = {}, props: Partial<ComponentProps<typeof OrderDetailsDialog>> = {}) {
  const on = handlers();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <OrderDetailsDialog order={{ ...ORDER, ...over }} loaded saving={null} {...on} {...props} />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return on;
}
const text = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/\s+/g, ' ');
/** Every action offered, the bar's then the menu's, by its name. */
function offered() {
  const bar = screen.queryByTestId('order-actions');
  if (!bar) return [];
  const names = Array.from(bar.querySelectorAll('button, a')).filter((b) => b.getAttribute('data-testid') !== 'order-more');
  const more = screen.queryByTestId('order-more');
  if (more) fireEvent.click(more);
  const menu = screen.queryByTestId('order-more-menu');
  return [...names, ...(menu ? Array.from(menu.querySelectorAll('button, a')) : [])].map((b) => b.getAttribute('data-testid'));
}

describe('the money across the top', () => {
  it('total, paid, still owed', () => {
    open();
    expect(text('order-worth')).toContain('6,700.00');
    expect(text('order-paid')).toContain('2,500.00');
    expect(text('outstanding')).toContain(en.sales.details.stillOwed);
    expect(text('outstanding')).toContain('4,200.00');
    expect(screen.queryByTestId('sold-at')).toBeNull();
  });

  it('a reversed payment pays nothing', () => {
    open({ outstanding: 6700 as never, paymentAllocations: [paid('2500.00', 'REVERSED')], status: 'CONFIRMED' });
    expect(text('order-paid')).toContain('0.00');
    expect(text('order-paid')).not.toContain('2,500');
  });

  it('several payments add up to the cent', () => {
    open({ paymentAllocations: [paid('0.10'), paid('0.20'), paid('1000.30', 'REVERSED')] });
    expect(text('order-paid')).toContain('0.30');
  });

  it('until the whole order arrives, Paid is not said to be zero', () => {
    open({ paymentAllocations: undefined }, { loaded: false });
    expect(text('order-paid')).not.toMatch(/\d/);
  });

  it.each([
    ['a draft', { status: 'DRAFT', paymentAllocations: [] }, en.sales.notConfirmed],
    ['a cancelled order', { status: 'CANCELLED', paymentAllocations: [] }, en.sales.details.closed],
    ['a returned order', { status: 'RETURNED' }, en.sales.details.closed],
    ['a walk-in', { status: 'PAID', customer: { displayName: 'x', isWalkIn: true } }, en.sales.walkInNoBalance],
  ])('%s owes nothing, and says why instead of its stored figure', (_l, over, why) => {
    open(over as Partial<SaleOrder>);
    expect(text('outstanding')).toContain(why);
    expect(text('outstanding')).not.toMatch(/\d/);
  });

  it('samples are not a sale: no money strip at all', () => {
    open({
      status: 'SAMPLES',
      samples: { open: true, unitsOut: '12', leftOn: '2026-12-02', daysAtShop: 20, reminderOn: '2027-01-01', remindedAt: null, decidedAt: null },
    });
    expect(screen.queryByTestId('order-money')).toBeNull();
    expect(screen.getByTestId('samples-panel')).toBeTruthy();
  });
});

describe('what each order offers', () => {
  it.each([
    ['DRAFT', ['order-confirm', 'order-confirm-paid', 'order-cancel']],
    ['CONFIRMED', ['order-invoice', 'order-record-payment', 'order-contract', 'order-adjust-price', 'order-return', 'order-cancel']],
    // Money came in: a return, never a cancel.
    ['PARTIALLY_PAID', ['order-invoice', 'order-record-payment', 'order-contract', 'order-adjust-price', 'order-return']],
    ['PAID', ['order-invoice', 'order-return']],
    ['RETURNED', ['order-invoice']],
    ['CANCELLED', []],
    ['SAMPLES', ['samples-buying', 'samples-returned', 'samples-write-off']],
    ['SAMPLES_BOUGHT', []],
    ['SAMPLES_WRITTEN_OFF', []],
  ])('%s', (status, want) => {
    open({ status, outstanding: (status === 'PAID' ? 0 : 4200) as never });
    expect(offered().sort()).toEqual([...want].sort());
    if (want.length === 0) expect(document.querySelector('[data-dialog-footer]')).toBeNull();
  });

  it('one main button only, and it is the one that moves the order on', () => {
    open({ status: 'CONFIRMED' });
    const main = Array.from(screen.getByTestId('order-actions').querySelectorAll('.bg-primary'));
    expect(main.map((b) => b.getAttribute('data-testid'))).toEqual(['order-record-payment']);
  });

  it('a sale with its plan opens the contract, even paid; one whose plan is not known yet offers none', () => {
    open({ status: 'PAID', outstanding: 0, contractPlan: { id: 'pl', reference: 'PL-1', status: 'ACTIVE' } as never });
    expect(offered()).toContain('order-contract');
    fireEvent.click(screen.getByTestId('order-contract'));
    expect(push).toHaveBeenCalledWith('/en/sales/o-1/contract');
    cleanup();
    open({}, { loaded: false });
    expect(offered()).not.toContain('order-contract');
    expect(screen.queryByTestId('order-adjust-price')).toBeNull();
  });

  it('a role that may not adjust a price or agree a plan is not offered them', () => {
    role.value = 'VIEWER';
    open();
    const got = offered();
    expect(got).not.toContain('order-adjust-price');
    expect(got).not.toContain('order-contract');
  });

  it('while a confirm is in flight, both confirms and Cancel wait', () => {
    const on = open({ status: 'DRAFT' }, { saving: 'paid' });
    offered();
    for (const id of ['order-confirm', 'order-confirm-paid', 'order-cancel']) {
      const b = screen.getByTestId(id) as HTMLButtonElement;
      expect(b.disabled, id).toBe(true);
      fireEvent.click(b);
    }
    expect(screen.getByTestId('order-confirm-paid').getAttribute('aria-busy')).toBe('true');
    expect(on.onConfirm).not.toHaveBeenCalled();
    expect(on.onConfirmPaid).not.toHaveBeenCalled();
    expect(on.onCancel).not.toHaveBeenCalled();
  });
});

describe('the More menu', () => {
  it('closes as one is chosen, does it once, and Escape shuts the menu, not the order', async () => {
    const on = open();
    fireEvent.click(screen.getByTestId('order-more'));
    fireEvent.click(screen.getByTestId('order-return'));
    expect(on.onRecordReturn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('order-more-menu')).toBeNull());

    fireEvent.click(screen.getByTestId('order-more'));
    fireEvent.keyDown(screen.getByTestId('order-more-menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('order-more-menu')).toBeNull());
    expect(on.onClose).not.toHaveBeenCalled();
  });

  it('the pop-up it opens keeps the focus, and gives it back to More', async () => {
    const child = render(<div />);
    child.unmount();
    let show = () => {};
    const on = open({}, { onRecordReturn: () => show() });
    void on;
    const host = document.createElement('div');
    document.body.appendChild(host);
    let close = () => {};
    show = () => {
      const r = render(
        <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
          <Dialog title="Return" onClose={() => {}} cardProps={{ 'data-testid': 'child' }}>x</Dialog>
        </NextIntlClientProvider>,
        { container: host },
      );
      close = r.unmount;
    };
    fireEvent.click(screen.getByTestId('order-more'));
    fireEvent.click(screen.getByTestId('order-return'));
    await waitFor(() => expect(screen.queryByTestId('order-more-menu')).toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(screen.getByTestId('child'));
    close();
    expect(document.activeElement).toBe(screen.getByTestId('order-more'));
  });
});

describe('an item', () => {
  it('opens on its stock and shuts again; the product page is a link inside, never the name itself', () => {
    open();
    const row = screen.getByTestId('order-item');
    const toggle = within(row).getByTestId('order-item-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('order-item-open')).toBeNull();
    expect(within(row).queryByRole('link')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('order-item-open').textContent).toContain(en.sales.noAllocationsTitle);
    expect(within(row).getByRole('link').getAttribute('href')).toBe('/en/products/p-1');
    fireEvent.click(toggle);
    expect(screen.queryByTestId('order-item-open')).toBeNull();
  });

  it("started with is the history's figure once it is in: a samples order's lines shrink as units are bought", async () => {
    state.history = {
      orderId: 'o-1', orderNo: 'ORD-2026-00139', status: 'SAMPLES', events: [], owes: '0.00', replayedOwes: '0.00',
      products: [{ saleItemId: 'i-1', product: 'Brake pads', startedWith: '20', returned: '3', holds: '12', soldAt: '185.00', priceNow: '185.00' }],
    };
    open();
    fireEvent.click(screen.getByTestId('order-item-toggle'));
    await waitFor(() => expect(text('item-startedWith')).toBe('20'));
    expect(text('item-returned')).toBe('3');
    expect(text('item-holds')).toBe('12');
  });
});
