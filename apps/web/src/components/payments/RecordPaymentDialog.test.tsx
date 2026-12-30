import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastProvider } from '@/components/ui/toast';
import { RecordPaymentDialog, oldestFirst, type PaymentOrder } from './RecordPaymentDialog';

// `post` records calls; `answer` decides the reply, per URL. Kept apart because
// a vi.fn returning a rejected promise chains its own copy nobody listens to.
const post = vi.fn();
let answer: (url: string, body: unknown) => Promise<unknown> = () => new Promise(() => {});
let orders: unknown[] = [];
vi.mock('@/lib/api', () => ({
  api: {
    post: (url: string, body: unknown) => {
      post(url, body);
      return answer(url, body);
    },
    get: (url: string) =>
      Promise.resolve({ data: { data: url.startsWith('/sales/orders') ? orders : [] } }),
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

const ORDER: PaymentOrder = {
  id: 'o-chosen',
  orderNo: 'ORD-2026-00042',
  customerId: 'c-shop',
  customer: { displayName: 'Nile Motors' },
  status: 'PARTIALLY_PAID',
  outstanding: '800.00',
  currency: 'EGP',
};

function renderDialog(props: Partial<React.ComponentProps<typeof RecordPaymentDialog>> = {}) {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <RecordPaymentDialog open onClose={onClose} {...props} />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return { onClose };
}

const amountInput = () => document.querySelector<HTMLInputElement>('#payment-amount')!;
const hidden = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)!;
const save = () => screen.getByRole('button', { name: 'Save payment' });

function typeInto(input: HTMLInputElement, value: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

const refusal = (code: string, params: Record<string, string>) =>
  Promise.reject({ response: { data: { error: { code, message: 'English fallback', params } } } });

beforeEach(() => {
  post.mockReset();
  answer = () => new Promise(() => {});
  orders = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('RecordPaymentDialog opened from an order', () => {
  it("shows that order's outstanding and defaults the amount to it", () => {
    renderDialog({ order: ORDER });
    expect(screen.getByRole('heading', { name: /ORD-2026-00042/ })).toBeTruthy();
    expect(screen.getByTestId('payment-owed').textContent).toMatch(/ORD-2026-00042 owes/);
    expect(screen.getByTestId('payment-owed').textContent).toMatch(/800\.00/);
    expect(hidden('amount').value).toBe('800.00');
    expect(amountInput().value).toBe('800.00');
  });

  it("the date defaults to Cairo's today, not the browser's", () => {
    // 23:30 UTC on 15 Dec is 01:30 on the 16th in Cairo; the test machine is UTC.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T23:30:00Z'));
    renderDialog({ order: ORDER });
    expect(hidden('receivedOn').value).toBe('2026-12-16');
  });

  it('posts with orderId, so the money goes on that order', async () => {
    answer = () => Promise.resolve({ data: { data: { id: 'pay-1' } } });
    const { onClose } = renderDialog({ order: ORDER });
    typeInto(amountInput(), '500');
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/payments');
    expect(post.mock.calls[0][1]).toMatchObject({
      customerId: 'c-shop',
      orderId: 'o-chosen',
      amount: 500,
      method: 'CASH',
    });
  });

  it('stays open with every value on a refusal, and says it translated', async () => {
    answer = () => refusal('PAYMENT_EXCEEDS_ORDER', { order: 'ORD-2026-00042', owed: '300.00', asked: '500.00' });
    const { onClose } = renderDialog({ order: ORDER });
    typeInto(amountInput(), '500');
    typeInto(document.querySelector<HTMLInputElement>('#payment-reference')!, 'RCPT-7');
    fireEvent.click(save());

    const alert = await screen.findByTestId('payment-refusal');
    expect(alert.textContent).toBe('Order ORD-2026-00042 owes 300.00, so 500.00 cannot be paid on it.');
    expect(onClose).not.toHaveBeenCalled();
    expect(amountInput().value).toBe('500');
    expect(document.querySelector<HTMLInputElement>('#payment-reference')!.value).toBe('RCPT-7');
    // And it can be sent again once fixed.
    expect((save() as HTMLButtonElement).disabled).toBe(false);
  });

  it('more than the order owes is caught before it is sent, in the server’s words', () => {
    renderDialog({ order: ORDER });
    typeInto(amountInput(), '900');
    fireEvent.click(save());
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByTestId('payment-refusal').textContent).toBe(
      'Order ORD-2026-00042 owes 800.00, so 900.00 cannot be paid on it.',
    );
  });

  it('zero is caught before it is sent', () => {
    renderDialog({ order: ORDER });
    typeInto(amountInput(), '0');
    fireEvent.click(save());
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByTestId('payment-refusal').textContent).toBe('A payment must be more than zero.');
  });

  it('Double submit → one payment', () => {
    renderDialog({ order: ORDER });
    // Two submits inside one frame: React has not re-rendered, so the button is
    // not yet disabled for the second — only the synchronous guard stops it.
    const form = save().closest('form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(post).toHaveBeenCalledTimes(1);
    // And once re-rendered, the button itself is disabled.
    expect((save() as HTMLButtonElement).disabled).toBe(true);
  });

  it('methods read as words, the same as everywhere else', () => {
    renderDialog({ order: ORDER });
    expect(screen.getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual([
      'Cash',
      'Bank transfer',
      'Cheque',
      'Mobile wallet',
    ]);
    expect((screen.getByRole('radio', { name: 'Cash' }) as HTMLInputElement).checked).toBe(true);
  });

  it('the method chosen is the one sent', () => {
    renderDialog({ order: ORDER });
    fireEvent.click(screen.getByRole('radio', { name: 'Cheque' }));
    fireEvent.click(save());
    expect(post.mock.calls[0][1]).toMatchObject({ method: 'CHEQUE' });
  });
});

describe('RecordPaymentDialog opened from a customer', () => {
  it('shows what they owe in all and applies the money oldest first, drafts ignored', async () => {
    orders = [
      { id: 'o-new', status: 'CONFIRMED', outstanding: '800', createdAt: '2026-06-01T00:00:00Z' },
      { id: 'o-draft', status: 'DRAFT', outstanding: '999', createdAt: '2025-01-01T00:00:00Z' },
      { id: 'o-old', status: 'PARTIALLY_PAID', outstanding: '500', createdAt: '2026-01-01T00:00:00Z' },
    ];
    answer = (url) =>
      Promise.resolve({ data: { data: url === '/payments' ? { id: 'pay-1' } : {} } });
    const { onClose } = renderDialog({ customer: { id: 'c-shop', displayName: 'Nile Motors' } });

    await waitFor(() =>
      expect(screen.getByTestId('payment-owed').textContent).toMatch(/1,300\.00/),
    );
    // No amount is guessed for a customer: what they pay is what they say.
    expect(amountInput().value).toBe('');

    typeInto(amountInput(), '700');
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    // One request: the server records it and applies it oldest first in the
    // same transaction (§7), so it is never recorded but applied to nothing.
    expect(post.mock.calls.map((c) => c[0])).toEqual(['/payments']);
    expect(post.mock.calls[0][1]).not.toHaveProperty('orderId');
    expect(post.mock.calls[0][1]).toMatchObject({
      customerId: 'c-shop',
      amount: 700,
      applyOldestFirst: true,
    });
  });
});

/**
 * L7 (found by L6): Escape inside an open picker closed the whole payment
 * form — the method list, the date — and everything typed in it was lost.
 * The dialog listened on the document, after Radix had already taken the
 * picker out of the page, so it could not tell the key was the picker's.
 */
describe('Where it goes (owner 2026-12-22)', () => {
  const OPEN = [
    { id: 'o-new', orderNo: 'ORD-2', status: 'CONFIRMED', outstanding: '800', createdAt: '2026-06-01T09:00:00Z', branch: { id: 'b-2', name: 'Giza' } },
    { id: 'o-old', orderNo: 'ORD-1', status: 'PARTIALLY_PAID', outstanding: '500', createdAt: '2026-01-01T09:00:00Z', branch: { id: 'b-1', name: 'Dokki' } },
  ];
  const shop = { id: 'c-shop', displayName: 'Nile Motors' };
  const rows = () => screen.getAllByTestId('payment-goes-order').map((r) => [r.dataset.orderId, Number(r.dataset.cents)]);
  const stillOwe = () => screen.getByTestId('payment-goes').lastElementChild!.textContent;

  it('fills the oldest order, then the next, as the amount is typed', async () => {
    orders = OPEN;
    renderDialog({ customer: shop });
    await waitFor(() => expect(rows()).toEqual([['o-old', 0], ['o-new', 0]]));
    typeInto(amountInput(), '700.01');
    expect(rows()).toEqual([['o-old', 50000], ['o-new', 20001]]);
    expect(stillOwe()).toMatch(/599\.99/);
    // Less than before takes it back off: the second visit is not the first plus.
    typeInto(amountInput(), '10');
    expect(rows()).toEqual([['o-old', 1000], ['o-new', 0]]);
  });

  it('one tap fills everything owed, or the oldest order alone; what is typed after it stands', async () => {
    orders = OPEN;
    renderDialog({ customer: shop });
    fireEvent.click(await screen.findByTestId('payment-fill-all'));
    expect(hidden('amount').value).toBe('1300.00');
    fireEvent.click(screen.getByTestId('payment-fill-oldest'));
    expect(hidden('amount').value).toBe('500.00');
    typeInto(amountInput(), '42');
    expect(hidden('amount').value).toBe('42');
  });

  it('a fill shows in the field though the caret is still in it (Safari does not move it on a tap)', async () => {
    orders = OPEN;
    renderDialog({ customer: shop });
    const fill = await screen.findByTestId('payment-fill-all');
    act(() => amountInput().focus());
    fireEvent.change(amountInput(), { target: { value: '7' } });
    fireEvent.click(fill);
    expect(amountInput().value).toBe('1,300.00');
    expect(hidden('amount').value).toBe('1300.00');
  });

  it('more than is owed says so, never fills an order past what it owes, and still asks the server', async () => {
    orders = OPEN;
    renderDialog({ customer: shop });
    await screen.findByTestId('payment-fill-all');
    typeInto(amountInput(), '5000');
    expect(rows()).toEqual([['o-old', 50000], ['o-new', 80000]]);
    expect(screen.getByTestId('payment-over').textContent).toMatch(/1,300\.00/);
    expect(stillOwe()).toMatch(/ 0\.00|owe0\.00/);
    fireEvent.click(save());
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('a branch: only its orders fill, and the customer still owes the rest', async () => {
    orders = OPEN;
    renderDialog({ customer: shop, branches: [{ id: 'b-1', name: 'Dokki', owed: '500' }, { id: 'b-2', name: 'Giza', owed: '800' }] as never });
    await screen.findByTestId('payment-fill-all');
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: /Giza/ }));
    expect(rows()).toEqual([['o-new', 0]]);
    typeInto(amountInput(), '800');
    expect(rows()).toEqual([['o-new', 80000]]);
    expect(stillOwe()).toMatch(/500\.00/);
  });

  it('an order’s own payment goes on it, though an older one is unpaid', async () => {
    orders = OPEN;
    renderDialog({ order: { ...ORDER, id: 'o-new', orderNo: 'ORD-2' } });
    await waitFor(() => expect(stillOwe()).toMatch(/500\.00/));
    expect(rows()).toEqual([['o-new', 80000]]);
  });

  it('an order sold after the money came in takes none of it, and the refusal is said before saving', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-01T09:00:00Z'));
    orders = OPEN;
    renderDialog({ customer: shop });
    await screen.findByTestId('payment-fill-all');
    typeInto(amountInput(), '500');
    expect(screen.queryByTestId('payment-blocked')).toBeNull();
    typeInto(amountInput(), '501');
    expect(rows()).toEqual([['o-old', 50000], ['o-new', 0]]);
    expect(screen.getByTestId('payment-blocked').textContent).toMatch(/ORD-2/);
  });

  it('no customer: nothing to fill, and it says to choose one', () => {
    renderDialog();
    expect(screen.getByTestId('payment-goes').textContent).toMatch(/Choose a customer/);
    expect(screen.queryByTestId('payment-fill-all')).toBeNull();
    expect((save() as HTMLButtonElement).disabled).toBe(true);
  });
});

/**
 * More than is owed (§7c, owner 2026-12-30): still refused as the typing
 * mistake it usually is, unless the question is answered — and the answer is
 * for that figure only.
 */
describe('Keep the extra as his balance?', () => {
  const OPEN = [
    { id: 'o-new', orderNo: 'ORD-2', status: 'CONFIRMED', outstanding: '800', createdAt: '2026-06-01T09:00:00Z', branch: { id: 'b-2', name: 'Giza' } },
    { id: 'o-old', orderNo: 'ORD-1', status: 'PARTIALLY_PAID', outstanding: '500', createdAt: '2026-01-01T09:00:00Z', branch: { id: 'b-1', name: 'Dokki' } },
  ];
  const shop = { id: 'c-shop', displayName: 'Nile Motors' };
  const question = () => screen.queryByTestId('payment-keep-extra');
  const keep = () => screen.getByTestId('payment-keep-extra-switch') as HTMLInputElement;
  const rows = () => screen.getAllByTestId('payment-goes-order').map((r) => [r.dataset.orderId, Number(r.dataset.cents)]);
  const plain = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ');
  async function open(props: Partial<React.ComponentProps<typeof RecordPaymentDialog>> = { customer: shop }) {
    orders = OPEN;
    const r = renderDialog(props);
    await screen.findAllByTestId('payment-goes-order');
    return r;
  }

  it('all he owes, or less, is not a question; one cent more is, for that cent', async () => {
    await open();
    typeInto(amountInput(), '1300');
    expect(question()).toBeNull();
    typeInto(amountInput(), '1300.01');
    expect(plain(question()!)).toContain('Keep the extra 0.01 EGP as his balance?');
    expect(keep().checked).toBe(false);
  });

  /** What the server says to more than he owes, when it was not told to keep the rest. */
  const tooMuch = () => refusal('PAYMENT_EXCEEDS_OWED', { customer: 'Nile Motors', owed: '1300.00', amount: '6300.00' });

  it('unanswered, it is refused as before: never kept without being asked', async () => {
    answer = tooMuch;
    const { onClose } = await open();
    typeInto(amountInput(), '6300');
    fireEvent.click(save());
    expect(await screen.findByTestId('payment-refusal')).toBeTruthy();
    expect('keepExtra' in post.mock.calls[0][1]).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    // And the way out is there, unanswered still.
    expect(keep().checked).toBe(false);
  });

  it('all he owes, paid to the cent, is not too much: his orders are added up in cents, not floats', async () => {
    // 0.10 + 0.70 is 0.7999999999999999 as a float, so 0.80 would read as more than he owes.
    orders = [{ ...OPEN[0], outstanding: '0.70' }, { ...OPEN[1], outstanding: '0.10' }];
    renderDialog({ customer: shop });
    await screen.findAllByTestId('payment-goes-order');
    typeInto(amountInput(), '0.8');
    expect(question()).toBeNull();
    expect(screen.queryByTestId('payment-over')).toBeNull();
  });

  it('answered: the refusal goes, it says what is kept, and it is sent as agreed', async () => {
    answer = tooMuch;
    const { onClose } = await open();
    typeInto(amountInput(), '6300');
    fireEvent.click(save());
    await screen.findByTestId('payment-refusal');
    fireEvent.click(keep());
    expect(screen.queryByTestId('payment-refusal')).toBeNull();
    expect(screen.queryByTestId('payment-over')).toBeNull();
    expect(rows()).toEqual([['o-old', 50000], ['o-new', 80000]]);
    expect(plain(screen.getByTestId('payment-kept'))).toContain('5,000.00');
    answer = () => Promise.resolve({ data: { data: { id: 'p', kept: '5000.00' } } });
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post.mock.calls[1][1]).toMatchObject({ customerId: 'c-shop', amount: 6300, applyOldestFirst: true, keepExtra: true });
    expect(document.body.textContent).toContain('5,000.00 EGP is kept as his balance');
  });

  it('another amount is another question: a yes to 5,000 is not a yes to 50,000', async () => {
    await open();
    typeInto(amountInput(), '6300');
    fireEvent.click(keep());
    typeInto(amountInput(), '51300');
    expect(keep().checked).toBe(false);
    expect(screen.queryByTestId('payment-kept')).toBeNull();
    fireEvent.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect('keepExtra' in post.mock.calls[0][1]).toBe(false);
  });

  it('back to what he owes, the yes is gone with the question and nothing is kept', async () => {
    await open();
    typeInto(amountInput(), '6300');
    fireEvent.click(keep());
    typeInto(amountInput(), '1300');
    expect(question()).toBeNull();
    fireEvent.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect('keepExtra' in post.mock.calls[0][1]).toBe(false);
  });

  it('one order of several: the extra may pay his other orders, and only what is over all of them is kept', async () => {
    await open({ order: { ...ORDER, id: 'o-new', orderNo: 'ORD-2', outstanding: '800.00', status: 'CONFIRMED' } });
    typeInto(amountInput(), '1000');
    await waitFor(() => expect(plain(question()!)).toContain('Pay his other orders with the extra 200.00 EGP?'));
    fireEvent.click(keep());
    // The chosen order first, then the oldest of the rest.
    expect(rows()).toEqual([['o-new', 80000], ['o-old', 20000]]);
    expect(screen.queryByTestId('payment-kept')).toBeNull();
    typeInto(amountInput(), '1400');
    expect(plain(question()!)).toContain('Keep the extra 100.00 EGP as his balance?');
    fireEvent.click(keep());
    fireEvent.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ orderId: 'o-new', amount: 1400, keepExtra: true });
  });

  it('the shared walk-in record holds no balance, so it is never asked', async () => {
    await open({ customer: { ...shop, isWalkIn: true } });
    typeInto(amountInput(), '6300');
    expect(question()).toBeNull();
  });
});

describe('Escape', () => {
  it('inside the open date picker closes the picker, not the form', async () => {
    const { onClose } = renderDialog({ order: ORDER });
    typeInto(amountInput(), '500');
    fireEvent.click(document.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!);
    await screen.findByRole('grid');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(amountInput().value).toBe('500');
  });

  it('with nothing open closes the form', () => {
    const { onClose } = renderDialog({ order: ORDER });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('while the payment is being saved, nothing closes', () => {
    const { onClose } = renderDialog({ order: ORDER });
    fireEvent.click(save());
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('one form for recording a payment (rule 11)', () => {
  const read = (rel: string) =>
    readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

  it('The payments page form and the customer page form are the same component', () => {
    const pages = [
      read('../../app/[locale]/payments/page.tsx'),
      read('../../app/[locale]/customers/[id]/page.tsx'),
      read('../../app/[locale]/sales/page.tsx'),
    ];
    for (const source of pages) {
      expect(source).toMatch(/<RecordPaymentDialog\b/);
      // None of them records a payment by its own hand.
      expect(source).not.toMatch(/api\.post\(\s*['`]\/payments['`]/);
    }
  });
});

describe('oldest first is sold first (§4, §7, 2026-10-16)', () => {
  it('a back-dated sale typed in today comes before an order typed in earlier for a later day — as the server applies money', () => {
    const typedFirst = { id: 'typed-first', status: 'CONFIRMED', outstanding: '500', createdAt: '2026-03-08T10:00:00Z', orderedAt: '2026-03-08T10:00:00Z' };
    const soldFirst = { id: 'sold-first', status: 'CONFIRMED', outstanding: '500', createdAt: '2026-10-16T08:00:00Z', orderedAt: '2026-03-01T10:00:00Z' };
    const paid = { id: 'paid', status: 'PAID', outstanding: '0', createdAt: '2026-01-01T10:00:00Z', orderedAt: '2026-01-01T10:00:00Z' };
    expect(oldestFirst([typedFirst, paid, soldFirst]).map((o) => o.id)).toEqual(['sold-first', 'typed-first']);
  });

  it('one day apart from nothing: the one written first goes first; an order from before the day was stored falls back to when it was written', () => {
    const a = { id: 'a', status: 'CONFIRMED', outstanding: '1', createdAt: '2026-03-01T09:00:00Z', orderedAt: '2026-03-01T10:00:00Z' };
    const b = { id: 'b', status: 'CONFIRMED', outstanding: '1', createdAt: '2026-03-01T08:00:00Z', orderedAt: '2026-03-01T10:00:00Z' };
    const old = { id: 'old', status: 'CONFIRMED', outstanding: '1', createdAt: '2026-02-01T08:00:00Z' };
    expect(oldestFirst([a, b, old]).map((o) => o.id)).toEqual(['old', 'b', 'a']);
  });
});
