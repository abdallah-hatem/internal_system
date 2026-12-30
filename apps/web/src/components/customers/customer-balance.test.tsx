import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAddress } from '@/test/address';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastProvider } from '@/components/ui/toast';
import { businessToday } from '@/lib/dates';
import type { CustomerBalance } from '@/lib/customer-balance';

/**
 * A customer's balance with us, on his own page (BUSINESS_LOGIC §7c, owner
 * 2026-12-30): a merchant pays before anything is agreed. His page says what he
 * has with us beside what he owes, and that money can be added to, used on what
 * he owes, or given back — by whoever may, and never more than there is.
 */

const role = vi.hoisted(() => ({ value: 'CORE_PARTNER' }));
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u-1', email: 'x@y.z', role: role.value }, isLoading: false }),
}));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useParams: () => ({ id: 'cust-1', locale: 'en' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/en/customers/cust-1',
  useSearchParams: () => useAddress(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const state = vi.hoisted(() => ({
  customer: {} as Record<string, unknown>,
  balance: null as unknown,
  balanceFails: false,
  balanceGets: 0,
  answer: (() => new Promise(() => {})) as (url: string) => Promise<unknown>,
}));
const post = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      if (url === '/customers/cust-1/balance') {
        state.balanceGets += 1;
        return state.balanceFails
          ? Promise.reject({ response: { status: 500, data: { error: { code: 'ERROR', message: 'x' } } } })
          : Promise.resolve({ data: { data: state.balance } });
      }
      return Promise.resolve({
        data: { meta: { noBranchOwed: '0.00', totalOwed: '0.00' }, data: url === '/customers/cust-1' ? state.customer : [] },
      });
    },
    post: (url: string, body: unknown, config?: unknown) => {
      post(url, body, config);
      return state.answer(url);
    },
  },
}));
const lists = vi.hoisted(() => ({ orders: [] as unknown[] }));
vi.mock('@/lib/list-all', () => ({
  useAllRecords: (_key: unknown, path: string) => ({
    items: path === '/sales/orders' ? lists.orders : [],
    capped: false,
    isLoading: false,
  }),
}));
vi.mock('@/components/customers/customer-statement', () => ({ CustomerStatement: () => null }));
vi.mock('@/components/payments/contracts-list', () => ({ ContractsList: () => null }));

import CustomerPage from '@/app/[locale]/customers/[id]/page';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

const NOTHING: CustomerBalance = {
  balance: '0.00',
  owes: '0.00',
  samples: { units: 0, costEgp: '0.00' },
  downPayments: [],
  givenBack: [],
};
const DOWN = {
  paymentId: 'pay-1',
  receivedOn: '2026-12-14',
  amount: '100000.00',
  method: 'INSTAPAY',
  note: 'for about 400 headsets',
  used: '0.00',
  givenBack: '0.00',
  left: '100000.00',
  orders: [],
};
/** Two lots left with him, no price agreed, and 100,000 in hand: the case it was built for. */
const PAID_UP_FRONT: CustomerBalance = {
  ...NOTHING,
  balance: '100000.00',
  samples: { units: 118, costEgp: '95000.00' },
  downPayments: [DOWN],
};

beforeEach(() => {
  role.value = 'CORE_PARTNER';
  state.customer = { id: 'cust-1', displayName: 'Nile Motors', type: 'B2B', currency: 'EGP', creditBalance: '100000.00' };
  state.balance = PAID_UP_FRONT;
  state.balanceFails = false;
  state.balanceGets = 0;
  state.answer = () => new Promise(() => {});
  lists.orders = [];
  post.mockClear();
});
afterEach(cleanup);

function show(locale: 'en' | 'ar' = 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <CustomerPage />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const text = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ');
function typeInto(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}
const refused = (code: string, params: Record<string, string> = {}) =>
  Promise.reject({ response: { data: { error: { code, message: 'English fallback', params } } } });

describe('what he has with us', () => {
  it('his balance, what he owes, and what is with him with no price yet, side by side', async () => {
    show();
    await screen.findByTestId('customer-money');
    expect(text('customer-credit')).toContain('100,000.00');
    expect(text('customer-balance')).toContain('0.00');
    expect(text('customer-samples')).toContain('118 pieces');
    expect(text('customer-samples')).toContain('cost us 95,000.00 EGP');
    expect(text('customer-samples')).not.toContain('more than');
  });

  it('a line per down payment: its day, how it came, what it was for and how much', async () => {
    show();
    const line = await screen.findByTestId('down-payment-line');
    expect(line.textContent).toContain('Dec 14, 2026');
    expect(line.textContent).toContain(`${en.customerBalance.downPayment} · ${en.codes.paymentMethod.INSTAPAY}`);
    expect(line.textContent).toContain('for about 400 headsets');
    expect(line.textContent).toContain('+100,000.00');
    // Untouched, there is nothing to say about where it went.
    expect(within(line).queryByTestId('money-went')).toBeNull();
  });

  it('partly used and partly given back: it says where each part went and what is left', async () => {
    state.balance = {
      ...PAID_UP_FRONT,
      balance: '15000.00',
      downPayments: [{ ...DOWN, used: '80000.00', givenBack: '5000.00', left: '15000.00', orders: [{ id: 'o', orderNo: 'ORD-2026-00031', amount: '80000.00' }] }],
      givenBack: [{ id: 'g-1', givenOn: '2026-12-20', amount: '5000.00', method: 'CASH', note: 'asked for it', status: 'RECORDED' }],
    };
    show();
    const went = await screen.findByTestId('money-went');
    expect(went.textContent).toContain('80,000.00 EGP paid for ORD-2026-00031');
    expect(went.textContent).toContain('5,000.00 EGP given back');
    expect(went.textContent).toContain('15,000.00 EGP still with us');
    // The newest day first: what went back is above the money it came from.
    const rows = within(screen.getByTestId('customer-money')).getAllByRole('listitem').map((r) => r.getAttribute('data-testid'));
    expect(rows).toEqual(['given-back-line', 'down-payment-line']);
    expect(screen.getByTestId('given-back-line').textContent).toContain('-5,000.00');
  });

  it('goods that cost us more than he has with us turn the box orange; to the cent, the same does not', async () => {
    state.balance = { ...PAID_UP_FRONT, samples: { units: 118, costEgp: '100000.01' } };
    show();
    await screen.findByTestId('customer-money');
    expect(text('customer-samples')).toContain('more than his balance');
    expect(document.querySelector('.bg-warning\\/10')).toBeTruthy();
    cleanup();
    state.balance = { ...PAID_UP_FRONT, samples: { units: 118, costEgp: '100000.00' } };
    show();
    await screen.findByTestId('customer-money');
    expect(text('customer-samples')).not.toContain('more than');
    expect(document.querySelector('.bg-warning\\/10')).toBeNull();
  });

  it('one piece is a piece', async () => {
    state.balance = { ...PAID_UP_FRONT, samples: { units: 1, costEgp: '800.00' } };
    show();
    await screen.findByTestId('customer-money');
    expect(text('customer-samples')).toMatch(/1 piece(?!s)/);
  });

  it('never left money with us: no list and nothing to give back, only the way to add some', async () => {
    state.customer = { ...state.customer, creditBalance: '0.00' };
    state.balance = NOTHING;
    show();
    await screen.findByTestId('add-down-payment');
    await waitFor(() => expect(text('customer-samples')).toContain('0'));
    expect(screen.queryByTestId('customer-money')).toBeNull();
    expect(screen.queryByTestId('give-back')).toBeNull();
    expect(screen.queryByTestId('use-balance')).toBeNull();
  });

  it('all used up: what it paid stays listed, with nothing left to use or give back', async () => {
    state.balance = { ...NOTHING, owes: '700.00', downPayments: [{ ...DOWN, used: '100000.00', left: '0.00', orders: [{ id: 'o', orderNo: 'ORD-2026-00031', amount: '100000.00' }] }] };
    show();
    expect(await screen.findByTestId('down-payment-line')).toBeTruthy();
    expect(screen.queryByTestId('give-back')).toBeNull();
    expect(screen.queryByTestId('use-balance')).toBeNull();
  });

  it('a long list is short until asked, and closes again', async () => {
    state.balance = {
      ...PAID_UP_FRONT,
      downPayments: Array.from({ length: 6 }, (_, i) => ({ ...DOWN, paymentId: `p-${i}`, receivedOn: `2026-12-0${i + 1}` })),
    };
    show();
    expect(await screen.findAllByTestId('down-payment-line')).toHaveLength(4);
    fireEvent.click(screen.getByTestId('customer-money-all'));
    expect(screen.getAllByTestId('down-payment-line')).toHaveLength(6);
    fireEvent.click(screen.getByTestId('customer-money-all'));
    expect(screen.getAllByTestId('down-payment-line')).toHaveLength(4);
  });

  it('could not be read: it says so with a way to try again, and never shows a zero', async () => {
    state.balanceFails = true;
    show();
    const failed = await screen.findByTestId('customer-money-failed');
    // His row's own figure still stands.
    expect(text('customer-credit')).toContain('100,000.00');
    state.balanceFails = false;
    fireEvent.click(within(failed).getByRole('button', { name: en.customerBalance.retry }));
    expect(await screen.findByTestId('down-payment-line')).toBeTruthy();
  });

  it('the walk-in record has no balance: it is not asked for, and nothing offers one', async () => {
    state.customer = { id: 'cust-1', displayName: 'Walk-in', type: 'B2C', currency: 'EGP', isWalkIn: true };
    show();
    await screen.findByTestId('customer-tab-orders');
    await waitFor(() => expect(screen.queryByTestId('add-down-payment')).toBeNull());
    expect(screen.queryByTestId('customer-credit')).toBeNull();
    expect(screen.queryByTestId('customer-money')).toBeNull();
    expect(state.balanceGets).toBe(0);
  });

  it('in Arabic every word is Arabic, with the amounts whole', async () => {
    show('ar');
    await screen.findByTestId('customer-money');
    expect(text('customer-credit')).toContain(ar.customerBalance.withUs);
    expect(text('customer-credit')).toContain('100,000.00');
    expect(screen.getByTestId('down-payment-line').textContent).toContain(ar.customerBalance.downPayment);
    expect(ar.customerBalance.downPayment).toContain('دفعة');
    expect(screen.getByTestId('add-down-payment').textContent).toContain(ar.customerBalance.add);
  });
});

describe('who may do what', () => {
  it('the office sees his balance and may take money or use it, but not give it back or undo that', async () => {
    role.value = 'ADMIN_SUPPORT';
    state.balance = { ...PAID_UP_FRONT, owes: '500.00', givenBack: [{ id: 'g-1', givenOn: '2026-12-20', amount: '5.00', method: null, note: null, status: 'RECORDED' }] };
    show();
    await screen.findByTestId('given-back-line');
    expect(screen.getByTestId('add-down-payment')).toBeTruthy();
    expect(screen.getByTestId('use-balance')).toBeTruthy();
    expect(screen.queryByTestId('give-back')).toBeNull();
    expect(screen.queryByTestId('give-back-undo')).toBeNull();
  });

  it('a role the server does not tell is not asked about', async () => {
    role.value = 'INVESTOR';
    show();
    await screen.findByTestId('customer-tab-orders');
    expect(state.balanceGets).toBe(0);
    expect(screen.queryByTestId('give-back')).toBeNull();
  });
});

describe('Add down payment', () => {
  async function open() {
    show();
    await screen.findByTestId('customer-money');
    fireEvent.click(screen.getByTestId('add-down-payment'));
    return screen.findByTestId('down-payment-dialog');
  }
  const save = () => screen.getByTestId('down-payment-save');

  it('owing nothing, it is all kept: sent once, as a payment that keeps the extra', async () => {
    await open();
    typeInto('#down-payment-amount', '50000');
    expect(text('down-payment-after')).toContain('150,000.00');
    expect(text('down-payment-says')).toBe(en.customerBalance.notASale);
    expect(screen.queryByTestId('down-payment-owes')).toBeNull();
    fireEvent.click(within(screen.getByTestId('down-payment-dialog')).getByText(en.codes.paymentMethod.INSTAPAY));
    const note = document.querySelector<HTMLTextAreaElement>('#down-payment-note')!;
    fireEvent.change(note, { target: { value: '  for the next order ' } });
    state.answer = () => Promise.resolve({ data: { data: { id: 'pay-2', kept: '50000.00' } } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByTestId('down-payment-dialog')).toBeNull());
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body, config] = post.mock.calls[0];
    expect(url).toBe('/payments');
    expect(body).toEqual({
      customerId: 'cust-1', amount: 50000, currency: 'EGP', method: 'INSTAPAY',
      receivedOn: businessToday(), keepExtra: true, note: 'for the next order',
    });
    expect((config as { headers: Record<string, string> }).headers['Idempotency-Key']).toBeTruthy();
    expect(document.body.textContent).toContain('50,000.00 EGP is kept as his balance');
    // His page reads his money again.
    await waitFor(() => expect(state.balanceGets).toBeGreaterThan(1));
  });

  it('old debt is paid first, and it says so before saving', async () => {
    state.balance = { ...NOTHING, owes: '30000.00' };
    state.customer = { ...state.customer, creditBalance: '0.00' };
    show();
    await screen.findByTestId('add-down-payment');
    await waitFor(() => expect(text('customer-samples')).toContain('0'));
    fireEvent.click(screen.getByTestId('add-down-payment'));
    await screen.findByTestId('down-payment-dialog');
    typeInto('#down-payment-amount', '100000');
    expect(text('down-payment-owes')).toContain('30,000.00');
    expect(text('down-payment-pays')).toContain('30,000.00');
    expect(text('down-payment-after')).toContain('70,000.00');
    // One cent more than the debt keeps one cent.
    typeInto('#down-payment-amount', '30000.01');
    expect(text('down-payment-after')).toContain('0.01');
    // No more than the debt: nothing is kept, and it does not pretend otherwise.
    typeInto('#down-payment-amount', '30000');
    expect(text('down-payment-after')).toContain('0.00');
    expect(text('down-payment-says')).toBe(en.customerBalance.allPaysDebt);
  });

  it.each(['', '0'])('an amount of "%s" is refused before it is sent', async (amount) => {
    await open();
    if (amount) typeInto('#down-payment-amount', amount);
    fireEvent.click(save());
    expect((await screen.findByTestId('down-payment-refusal')).textContent).toBe(en.errors.AMOUNT_NOT_POSITIVE);
    expect(post).not.toHaveBeenCalled();
  });

  it('refused by the server: said in words, everything typed stays, and the retry carries the same key', async () => {
    await open();
    typeInto('#down-payment-amount', '700');
    state.answer = () => refused('DATE_IN_FUTURE', { label: 'PAYMENT_RECEIVED', day: '2027-01-01' });
    fireEvent.click(save());
    expect((await screen.findByTestId('down-payment-refusal')).textContent).not.toContain('DATE_IN_FUTURE');
    expect(document.querySelector<HTMLInputElement>('#down-payment-amount')!.value).toContain('700');
    state.answer = () => Promise.resolve({ data: { data: { kept: '700.00' } } });
    fireEvent.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    const key = (call: unknown[]) => (call[2] as { headers: Record<string, string> }).headers['Idempotency-Key'];
    expect(key(post.mock.calls[0])).toBe(key(post.mock.calls[1]));
  });

  it('a second visit starts empty, with a key of its own', async () => {
    await open();
    typeInto('#down-payment-amount', '700');
    state.answer = () => Promise.resolve({ data: { data: { kept: '700.00' } } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByTestId('down-payment-dialog')).toBeNull());
    fireEvent.click(screen.getByTestId('add-down-payment'));
    await screen.findByTestId('down-payment-dialog');
    expect(document.querySelector<HTMLInputElement>('#down-payment-amount')!.value).toBe('');
    typeInto('#down-payment-amount', '700');
    fireEvent.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    const key = (call: unknown[]) => (call[2] as { headers: Record<string, string> }).headers['Idempotency-Key'];
    expect(key(post.mock.calls[0])).not.toBe(key(post.mock.calls[1]));
  });
});

describe('Give money back', () => {
  async function open() {
    show();
    await screen.findByTestId('customer-money');
    fireEvent.click(screen.getByTestId('give-back'));
    return screen.findByTestId('give-back-dialog');
  }
  const save = () => screen.getByTestId('give-back-save') as HTMLButtonElement;

  it('one cent more than his balance is never sent, and it says how much he has', async () => {
    const dialog = await open();
    typeInto('#give-back-amount', '100000.01');
    expect(dialog.textContent).toContain('100,000.00 EGP with us');
    expect(text('give-back-left')).toContain('—');
    expect(save().disabled).toBe(true);
    fireEvent.submit(dialog.closest('form') ?? dialog.querySelector('form')!);
    expect(post).not.toHaveBeenCalled();
  });

  it('all of it fills the whole balance, to the cent, and leaves nothing', async () => {
    state.balance = { ...PAID_UP_FRONT, balance: '99999.99' };
    await open();
    fireEvent.click(screen.getByTestId('give-back-all'));
    expect(text('give-back-left')).toContain('0.00');
    state.answer = () => Promise.resolve({ data: { data: { id: 'g-1' } } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByTestId('give-back-dialog')).toBeNull());
    const [url, body, config] = post.mock.calls[0];
    expect(url).toBe('/customers/cust-1/balance/give-back');
    expect(body).toEqual({ amount: 99999.99, givenOn: businessToday(), method: 'CASH' });
    expect((config as { headers: Record<string, string> }).headers['Idempotency-Key']).toBeTruthy();
  });

  it('nothing typed is refused before it is sent', async () => {
    await open();
    fireEvent.click(save());
    expect((await screen.findByTestId('give-back-refusal')).textContent).toBe(en.errors.AMOUNT_NOT_POSITIVE);
    expect(post).not.toHaveBeenCalled();
  });

  it('a day before the money came in: the server’s refusal in the reader’s words, and it stays open', async () => {
    await open();
    typeInto('#give-back-amount', '10');
    state.answer = () => refused('GIVE_BACK_BEFORE_RECEIVED', { customer: 'Nile Motors', day: '2026-12-01', balance: '0.00' });
    fireEvent.click(save());
    expect((await screen.findByTestId('give-back-refusal')).textContent).toBe(
      'Nile Motors had only 0.00 with us on 2026-12-01. Choose a later day or a smaller amount.',
    );
    expect(document.querySelector<HTMLInputElement>('#give-back-amount')!.value).toContain('10');
  });

  it('undone with a reason, and only with one; an undone one cannot be undone again', async () => {
    state.balance = {
      ...PAID_UP_FRONT,
      givenBack: [
        { id: 'g-1', givenOn: '2026-12-20', amount: '5000.00', method: 'CASH', note: null, status: 'RECORDED' },
        { id: 'g-0', givenOn: '2026-12-18', amount: '40.00', method: null, note: null, status: 'REVERSED' },
      ],
    };
    show();
    const [live, undone] = await screen.findAllByTestId('given-back-line');
    expect(undone.textContent).toContain(en.customerBalance.undone);
    expect(within(undone).queryByTestId('give-back-undo')).toBeNull();
    fireEvent.click(within(live).getByTestId('give-back-undo'));
    const confirm = (await screen.findByTestId('undo-give-back-confirm')) as HTMLButtonElement;
    fireEvent.click(confirm);
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('undo-give-back-reason'), { target: { value: 'typed twice' } });
    state.answer = () => Promise.resolve({ data: { data: { success: true } } });
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByTestId('undo-give-back-confirm')).toBeNull());
    expect(post.mock.calls[0].slice(0, 2)).toEqual(['/customers/cust-1/balance/give-back/g-1/undo', { reason: 'typed twice' }]);
  });
});

describe('Use his balance', () => {
  it('only when he both owes and has money with us', async () => {
    show();
    await screen.findByTestId('customer-money');
    expect(screen.queryByTestId('use-balance')).toBeNull();
  });

  it('says what will be paid and what is left, then pays it once', async () => {
    state.balance = { ...PAID_UP_FRONT, balance: '1000.00', owes: '1500.50' };
    show();
    fireEvent.click(await screen.findByTestId('use-balance'));
    const dialog = await screen.findByTestId('use-balance-dialog');
    expect(dialog.textContent).toContain('1,000.00 EGP from his balance');
    expect(dialog.textContent).toContain('He still owes 500.50 EGP');
    expect(dialog.textContent).toContain(en.customerBalance.useNoCash);
    state.answer = () => Promise.resolve({ data: { data: { used: '1000.00', orders: [] } } });
    fireEvent.click(screen.getByTestId('use-balance-confirm'));
    await waitFor(() => expect(screen.queryByTestId('use-balance-dialog')).toBeNull());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0].slice(0, 2)).toEqual(['/customers/cust-1/balance/use', {}]);
  });

  it('spent meanwhile somewhere else: refused in words, still open', async () => {
    state.balance = { ...PAID_UP_FRONT, owes: '50.00' };
    show();
    fireEvent.click(await screen.findByTestId('use-balance'));
    expect((await screen.findByTestId('use-balance-dialog')).textContent).toContain('99,950.00 EGP of his balance');
    state.answer = () => refused('BALANCE_EMPTY', { customer: 'Nile Motors' });
    fireEvent.click(screen.getByTestId('use-balance-confirm'));
    expect((await screen.findByTestId('use-balance-refusal')).textContent).toContain('Nile Motors has no money with us.');
  });
});
