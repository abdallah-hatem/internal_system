import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import PaymentsPage from '@/app/[locale]/payments/page';
import { byPaymentDay, type Payment } from './day-book';

/** Payments as a day book with the chosen one beside it (owner 2026-12-22, Payments B). */

const state = vi.hoisted(() => ({
  payments: [] as unknown[],
  days: [] as unknown[],
  detail: {} as Record<string, unknown>,
  query: '',
  wide: true,
  posts: [] as [string, unknown][],
  post: vi.fn(),
  summary: {} as unknown,
}));

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(state.query),
  usePathname: () => '/en/payments',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ locale: 'en' }),
}));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: 'CORE_PARTNER' }, isLoading: false }),
}));
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/payments') {
        return Promise.resolve({ data: { data: state.payments, meta: { total: 30, totalPages: 3, days: state.days } } });
      }
      if (url.startsWith('/payments/')) {
        const found = state.detail[url.split('/')[2]];
        return found ? Promise.resolve({ data: { data: found } }) : Promise.reject({ response: { data: { error: { code: 'NOT_FOUND', message: 'x', params: { entity: 'payment' } } } } });
      }
      if (url === '/analytics/payment-summary') return Promise.resolve({ data: { data: state.summary } });
      if (url === '/customers/to-collect') return Promise.resolve({ data: { data: { totalOwed: '1268800.00', totalOverdue: '0.00', customers: 6, rows: [] } } });
      return Promise.resolve({ data: { data: [], meta: { nextCursor: null } } });
    },
    post: state.post,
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

const pay = (id: string, receivedOn: string, over: Partial<Payment> = {}): Payment => ({
  id, customerId: `c-${id}`, customer: { displayName: `Shop ${id}` }, amount: '100.00', currency: 'EGP',
  method: 'CASH', reference: null, receivedOn: `${receivedOn}T00:00:00.000Z`, status: 'RECORDED', ...over,
});

function show(locale: 'en' | 'ar' = 'en') {
  vi.stubGlobal('matchMedia', () => ({ matches: state.wide, addEventListener() {}, removeEventListener() {} }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider><PaymentsPage /></ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  state.wide = true;
  state.query = '';
  state.post.mockReset().mockResolvedValue({ data: {} });
  state.payments = [
    pay('a', '2026-12-17', { reference: 'TRF-1', method: 'BANK_TRANSFER' }),
    pay('b', '2026-12-17', { status: 'REVERSED', amount: '9999.00' }),
    pay('c', '2026-12-16'),
  ];
  state.days = [
    { day: '2026-12-17', count: 7, totals: [{ currency: 'EGP', amount: '5400.00' }, { currency: 'AED', amount: '70.00' }] },
    { day: '2026-12-16', count: 1, totals: [{ currency: 'EGP', amount: '100.00' }] },
  ];
  state.detail = {
    a: { ...pay('a', '2026-12-17'), allocations: [{ id: 'x', saleOrderId: 's-1', amount: '60.10', saleOrder: { id: 's-1', orderNo: 'ORD-1' } }] },
    b: { ...pay('b', '2026-12-17'), allocations: [{ id: 'y', saleOrderId: 's-2', amount: '9999', saleOrder: { id: 's-2', orderNo: 'ORD-2' } }] },
    c: { ...pay('c', '2026-12-16'), allocations: [] },
  };
  state.summary = {
    largest: { paymentId: 'z', amount: 8000, currency: 'EGP', receivedOn: '2026-11-02', reference: null, method: 'CASH', customer: { id: 'c-z', displayName: 'Shop z' } },
    month: {
      from: '2026-12-01', to: '2026-12-31',
      received: { count: 4, totals: [{ currency: 'EGP', amount: '1200.00' }, { currency: 'AED', amount: '70.00' }] },
      reversed: { count: 1, totals: [{ currency: 'EGP', amount: '9999.00' }] },
    },
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pane = () => screen.findByTestId('payment-pane');
const open = (n: number) => fireEvent.click(screen.getAllByTestId('payment-open')[n]);

describe('the day book', () => {
  it('each day says the server’s count and totals for the whole day, not the rows on this page', async () => {
    show();
    const [first, second] = await screen.findAllByTestId('payment-day');
    expect(within(first).getByRole('heading').textContent).toBe('Thursday 17 December 2026');
    expect(within(first).getAllByTestId('payment-row')).toHaveLength(2);
    // Two rows here, seven in the day: the rest are on another page.
    expect(within(first).getByTestId('payment-day-total').textContent).toMatch(/7 payments.*5,400\.00.*\+.*70\.00.*AED/);
    expect(within(second).getByTestId('payment-day-total').textContent).toMatch(/^1 payment·/);
  });

  it('a reversed payment is struck through and named so, with no plus', async () => {
    show();
    const [recorded, reversed] = await screen.findAllByTestId('payment-row');
    expect(recorded.textContent).toContain('+100.00');
    expect(recorded.textContent).not.toContain('Reversed');
    expect(reversed.textContent).toContain('Reversed');
    expect(reversed.textContent).not.toContain('+');
    expect(reversed.querySelector('.line-through')?.textContent).toContain('9,999.00');
  });

  it('the first payment is open beside the book until another is chosen; where the money went, and what is on no order', async () => {
    show();
    expect((await pane()).dataset.payment).toBe('a');
    const applied = await screen.findByText('ORD-1');
    expect(applied.closest('a')?.getAttribute('href')).toBe('/en/sales?order=s-1');
    // 100.00 less 60.10, to the piastre.
    expect(screen.getByTestId('payment-loose').textContent).toContain('39.90');
    open(2);
    expect((await pane()).dataset.payment).toBe('c');
    expect((await screen.findByTestId('payment-loose')).textContent).toContain('100.00');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a down payment: what it was for, what paid later from it, and what of it is still his — the server’s figure', async () => {
    const one = {
      ...pay('a', '2026-12-17'), amount: '100000.00', note: 'for about 400 headsets', left: '35000.00',
      allocations: [
        { id: 'al-1', saleOrderId: 's-1', amount: '40000.00', appliedOn: null, saleOrder: { orderNo: 'ORD-1' } },
        { id: 'al-2', saleOrderId: 's-2', amount: '20000.00', appliedOn: '2026-12-20', saleOrder: { orderNo: 'ORD-2' } },
      ],
    };
    state.payments = [one];
    state.detail = { a: one };
    show();
    await screen.findByText('ORD-2');
    expect(screen.getByTestId('payment-note').textContent).toBe('for about 400 headsets');
    // Only the later one came from the balance.
    const later = screen.getAllByTestId('allocation-from-balance');
    expect(later).toHaveLength(1);
    expect(later[0].textContent).toContain('Dec 20, 2026');
    // 100,000 less 60,000 on orders is 40,000, but 5,000 of it was given back: only the server knows.
    expect(screen.getByTestId('payment-loose').textContent).toContain('35,000.00');
    expect(screen.getByTestId('payment-loose').textContent).toContain(en.customerBalance.stillHis);
  });

  it('all of it given back or used: nothing is said to be still his', async () => {
    const one = { ...pay('a', '2026-12-17'), left: '0.00', allocations: [] };
    state.payments = [one];
    state.detail = { a: one };
    show();
    await pane();
    await waitFor(() => expect(screen.queryByTestId('payment-loose')).toBeNull());
  });

  it('a reversed payment pays for nothing and offers neither Allocate nor Reverse', async () => {
    show();
    await screen.findAllByTestId('payment-row');
    open(1);
    expect(await screen.findByText(en.payments.appliedReversed)).toBeTruthy();
    expect(screen.queryByText('ORD-2')).toBeNull();
    expect(within(await pane()).queryByRole('button')).toBeNull();
  });

  it('reversing asks for a reason, sends it for the chosen payment, and a payment that cannot be read says why', async () => {
    delete state.detail.c;
    show();
    await screen.findAllByTestId('payment-row');
    open(2);
    expect(await within(await pane()).findByRole('alert')).toBeTruthy();
    fireEvent.click(within(await pane()).getByRole('button', { name: en.payments.reverse }));
    const reason = document.querySelector<HTMLTextAreaElement>('#payments-2-form textarea')!;
    fireEvent.change(reason, { target: { value: 'Entered twice' } });
    fireEvent.submit(document.getElementById('payments-2-form')!);
    await waitFor(() => expect(state.post).toHaveBeenCalledWith('/payments/c/reverse', { reason: 'Entered twice' }));
  });

  it('where there is no room beside, nothing opens by itself; a payment chosen opens in a dialog, and closes', async () => {
    state.wide = false;
    show();
    await screen.findAllByTestId('payment-row');
    expect(screen.queryByTestId('payment-pane')).toBeNull();
    open(2);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('payment-pane').dataset.payment).toBe('c');
    fireEvent.click(within(dialog).getByRole('button', { name: en.payments.allocate }));
    // Allocate takes its place rather than opening on top of it.
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(document.getElementById('payments-1-form')).toBeTruthy();
  });

  it('the cards: this month with other currencies beside it, the largest, what is owed, and what was reversed', async () => {
    show();
    const cards = await screen.findAllByTestId('summary-card');
    const text = cards.map((c) => c.textContent);
    expect(text).toHaveLength(4);
    expect(text[0]).toMatch(/In this month1,200\.00.*Dec 1, 2026.*\+.*70\.00.*AED/);
    expect(text[1]).toMatch(/Largest payment8,000\.00.*Shop z/);
    expect(text[2]).toMatch(/Still owed to us1,268,800\.00.*6 customers/);
    expect(text[3]).toMatch(/Reversed9,999\.00.*1 payment received this month/);
  });

  it('in Arabic the day, the count and the words are Arabic', async () => {
    show('ar');
    const [first] = await screen.findAllByTestId('payment-day');
    expect(within(first).getByRole('heading').textContent).toBe('الخميس 17 ديسمبر 2026');
    expect(within(first).getByTestId('payment-day-total').textContent).toContain('7 دفعات');
  });
});

describe('byPaymentDay', () => {
  it('keeps the order given and makes one group of a day', () => {
    expect(byPaymentDay([pay('1', '2026-12-17'), pay('2', '2026-12-17'), pay('3', '2026-12-15')]).map((d) => [d.day, d.payments.length]))
      .toEqual([['2026-12-17', 2], ['2026-12-15', 1]]);
    expect(byPaymentDay([])).toEqual([]);
  });
});
