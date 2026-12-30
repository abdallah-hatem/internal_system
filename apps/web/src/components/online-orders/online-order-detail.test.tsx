import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastBridge, ToastProvider } from '@/components/ui/toast';
import type { OfficeShopActionResult, OfficeShopOrder } from '@/shared-contract/shop';
import { OnlineOrderDetail } from './online-order-detail';
import { makeOrder, refusal } from './fixtures.test-util';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// `get` serves the order as the server holds it now; `post` records each action
// and `answer` decides its reply.
let current: OfficeShopOrder;
const get = vi.fn();
const post = vi.fn();
let answer: (url: string, body: unknown) => Promise<unknown> = () => new Promise(() => {});
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string, opts?: unknown) => {
      get(url, opts);
      if (url.startsWith('http')) return Promise.resolve({ data: new Blob(['x'], { type: 'image/png' }) });
      return Promise.resolve({ data: { data: current, meta: { total: 0, needsAction: 0 } } });
    },
    post: (url: string, body: unknown) => {
      post(url, body);
      return answer(url, body);
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  URL.createObjectURL ??= () => 'blob:proof';
  URL.revokeObjectURL ??= () => {};
});

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  answer = () => new Promise(() => {});
});
afterEach(cleanup);

function renderDetail(order: OfficeShopOrder, locale: 'en' | 'ar' = 'en') {
  current = order;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ToastBridge />
          <OnlineOrderDetail id={order.id} placeholder={order} onClose={() => {}} onShowPhone={() => {}} />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const actionButtons = () =>
  Array.from(screen.getByTestId('online-order-actions').querySelectorAll('button[data-action]')).map((b) =>
    b.getAttribute('data-action'),
  );
const press = (action: string) =>
  fireEvent.click(screen.getByTestId('online-order-actions').querySelector(`button[data-action="${action}"]`)!);
const dialog = () => screen.getByTestId('shop-action-dialog');
const confirm = () => {
  const buttons = within(dialog()).getAllByRole('button');
  fireEvent.click(buttons[buttons.length - 1]);
};

/** Let a mutation that was started reach the API mock: `mutate` calls it a tick later. */
const flush = () => new Promise((r) => setTimeout(r, 10));

const RESULT = (order: OfficeShopOrder): OfficeShopActionResult => ({
  order,
  whatsappText: 'تم استلام المبلغ لطلبك SHOP-2026-00042',
  whatsappUrl: 'https://wa.me/201012345678?text=%D8%AA%D9%85',
  emailSent: false,
});

describe('which buttons an order offers', () => {
  const cases: [Partial<OfficeShopOrder>, string[]][] = [
    [{ paymentMethod: 'INSTAPAY', status: 'AWAITING_PAYMENT' }, ['cancel']],
    [{ paymentMethod: 'INSTAPAY', status: 'PAYMENT_SUBMITTED' }, ['payment-received', 'payment-not-found', 'cancel']],
    [{ paymentMethod: 'INSTAPAY', status: 'PAID' }, ['ship', 'cancel']],
    [{ paymentMethod: 'INSTAPAY', status: 'SHIPPED' }, ['deliver', 'return']],
    [{ paymentMethod: 'COD', status: 'AWAITING_CONFIRMATION' }, ['confirm', 'cancel']],
    [{ paymentMethod: 'COD', status: 'CONFIRMED' }, ['ship', 'cancel']],
    [{ paymentMethod: 'COD', status: 'SHIPPED' }, ['deliver', 'returned']],
    // Owner 2026-12-27: a return "can happen to any finished order".
    [{ paymentMethod: 'COD', status: 'DELIVERED' }, ['return']],
    [{ paymentMethod: 'INSTAPAY', status: 'DELIVERED' }, ['return']],
    [{ paymentMethod: 'COD', status: 'RETURNED' }, []],
    [{ paymentMethod: 'INSTAPAY', status: 'CANCELLED' }, []],
    [{ paymentMethod: 'COD', status: 'EXPIRED' }, []],
  ];
  for (const [over, expected] of cases) {
    it(`${over.paymentMethod} ${over.status}: ${expected.join(', ') || 'nothing'}`, () => {
      renderDetail(makeOrder(over));
      expect(actionButtons()).toEqual(expected);
    });
  }

  it('an InstaPay order never offers "refused at the door", a cash order never "payment received"', () => {
    renderDetail(makeOrder({ paymentMethod: 'INSTAPAY', status: 'SHIPPED' }));
    expect(actionButtons()).not.toContain('returned');
    cleanup();
    renderDetail(makeOrder({ paymentMethod: 'COD', status: 'AWAITING_CONFIRMATION' }));
    expect(actionButtons()).not.toContain('payment-received');
  });
});

describe('the confirm dialog says what the money does', () => {
  it('InstaPay payment received: records the total by InstaPay and creates the sale', () => {
    renderDetail(makeOrder());
    press('payment-received');
    // Figures are isolated runs (U+2066…U+2069) so they read right inside Arabic.
    const effect = screen.getByTestId('money-effect').textContent!.replace(/[\u2066\u2069]/g, '');
    expect(effect).toContain('Records');
    expect(effect).toContain('2,225.00 EGP');
    expect(effect).toContain('received by InstaPay and creates the sale for Mostafa Adel');
    // The fee is not the sale's: it is booked beside it.
    expect(effect).toContain('The sale takes');
    expect(effect).toContain('2,200.00 EGP');
    expect(effect).toContain('25.00 EGP delivery fee is booked as other income');
  });

  it('cash on delivery: delivering records the total in cash; confirming records nothing yet', () => {
    renderDetail(makeOrder({ paymentMethod: 'COD', status: 'SHIPPED' }));
    expect(screen.getByRole('button', { name: 'Delivered — cash received' })).toBeTruthy();
    press('deliver');
    expect(screen.getByTestId('money-effect').textContent).toMatch(/Records .*2,225\.00 EGP.* received in cash/);
    cleanup();
    renderDetail(makeOrder({ paymentMethod: 'COD', status: 'AWAITING_CONFIRMATION' }));
    press('confirm');
    const effect = screen.getByTestId('money-effect').textContent!;
    expect(effect).toMatch(/unpaid/);
    expect(effect).not.toMatch(/^Records/);
  });

  it('an InstaPay order delivered moves no money: it was received before', () => {
    renderDetail(makeOrder({ status: 'SHIPPED' }));
    press('deliver');
    expect(screen.getByTestId('money-effect').textContent).toMatch(/^No money moves/);
  });

  it('cancelling a paid order says it records the refund; an unpaid one only releases the units', () => {
    renderDetail(makeOrder({ status: 'PAID', saleOrderId: '33333333-3333-4333-8333-333333333333' }));
    press('cancel');
    expect(screen.getByTestId('money-effect').textContent).toMatch(/Records a refund of .*2,225\.00 EGP/);
    cleanup();
    renderDetail(makeOrder({ status: 'AWAITING_PAYMENT', proofsSent: 0 }));
    press('cancel');
    expect(screen.getByTestId('money-effect').textContent).toMatch(/held units are released/);
  });
});

/** A picture sent after the time to pay ran out (§24, 2026-12-24): kept, but the partner must see it is late. */
describe('a payment that came late', () => {
  const late = (over: Partial<OfficeShopOrder> = {}) => makeOrder({ paidLate: true, ...over });

  it('says so beside the status, and whether its units are held again', () => {
    renderDetail(late());
    expect(screen.getByTestId('paid-late').textContent).toBe(en.onlineOrders.paidLate);
    expect(screen.getByTestId('late-payment').textContent).toBe(en.onlineOrders.detail.lateHeld);
    cleanup();
    renderDetail(late({ unitsHeld: false }), 'ar');
    expect(screen.getByTestId('paid-late').textContent).toBe(ar.onlineOrders.paidLate);
    expect(screen.getByTestId('late-payment').textContent).toBe(ar.onlineOrders.detail.lateNotHeld);
  });

  it('one in time says nothing of the kind, nor does one that ended', () => {
    renderDetail(makeOrder());
    expect(screen.queryByTestId('paid-late')).toBeNull();
    expect(screen.queryByTestId('late-payment')).toBeNull();
    cleanup();
    for (const status of ['EXPIRED', 'CANCELLED'] as const) {
      renderDetail(late({ status, unitsHeld: false }));
      expect(screen.queryByTestId('paid-late')).toBeNull();
      expect(screen.queryByTestId('late-payment')).toBeNull();
      cleanup();
    }
  });

  it('"Payment received" says the stock is taken now only when the units are not held', () => {
    renderDetail(late({ unitsHeld: false }));
    press('payment-received');
    expect(screen.getByTestId('money-effect').textContent).toContain('refused if it sold meanwhile');
    cleanup();
    renderDetail(late());
    press('payment-received');
    expect(screen.getByTestId('money-effect').textContent).not.toContain('sold meanwhile');
  });

  it('"Payment not found" says it goes back to expired, not to 20 more minutes', () => {
    renderDetail(late());
    press('payment-not-found');
    const effect = screen.getByTestId('money-effect').textContent!;
    expect(effect).toContain('back to expired');
    expect(effect).toContain('7 days');
    expect(effect).not.toContain('20');
    cleanup();
    renderDetail(makeOrder());
    press('payment-not-found');
    expect(screen.getByTestId('money-effect').textContent).toContain('another 20 minutes');
  });

  it('refused because the stock went: the dialog says to cancel and send the money back', async () => {
    renderDetail(late({ unitsHeld: false }));
    answer = () => refusal('SHOP_PAID_LATE_NO_STOCK', { order: 'SHOP-2026-00042', product: 'LS2 FF353 helmet' });
    press('payment-received');
    confirm();
    const alert = await screen.findByTestId('shop-action-error');
    expect(alert.textContent).toBe(
      'The payment for SHOP-2026-00042 came late and LS2 FF353 helmet was sold meanwhile. Cancel the order and send the money back by InstaPay.',
    );
  });
});

/** The buyer kept part of a cash order, and the rest is recorded on its sale (§24, 2026-12-24). */
describe('a cash order whose sale changed', () => {
  const shipped = (over: Partial<OfficeShopOrder> = {}) =>
    makeOrder({ paymentMethod: 'COD', status: 'SHIPPED', saleOrderId: '33333333-3333-4333-8333-333333333333', cashDueEgp: '2225.00', ...over });
  const plain = (el: Element) => el.textContent!.replace(/[\u2066-\u2069]/g, '');

  it('untouched: the total, with no second figure', () => {
    renderDetail(shipped());
    expect(screen.queryByTestId('cash-due')).toBeNull();
    press('deliver');
    expect(plain(screen.getByTestId('money-effect'))).toContain('Records 2,225.00 EGP received in cash');
    expect(screen.queryByTestId('cash-less')).toBeNull();
  });

  it('part came back: the exact cash is shown before confirming, why it is less, and it is what is sent', async () => {
    renderDetail(shipped({ cashDueEgp: '1125.00' }));
    expect(plain(screen.getByTestId('cash-due'))).toBe('Cash to take1,125.00 EGP');
    press('deliver');
    const effect = plain(screen.getByTestId('money-effect'));
    expect(effect).toContain('Records 1,125.00 EGP received in cash');
    expect(effect).toContain('The sale takes 1,100.00 EGP');
    expect(effect).toContain('25.00 EGP delivery fee');
    expect(plain(screen.getByTestId('cash-less'))).toBe('Less than the 2,225.00 EGP it was ordered for: part of it came back, or its price was lowered.');
    confirm();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toEqual({ version: 7, cashEgp: '1125.00' });
  });

  it('an InstaPay order sends no cash', async () => {
    renderDetail(makeOrder({ status: 'SHIPPED' }));
    press('deliver');
    confirm();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toEqual({ version: 7 });
  });

  it('it changed while the dialog was open: closed, said why, and the new amount read', async () => {
    renderDetail(shipped());
    answer = () => {
      current = shipped({ cashDueEgp: '1125.00' });
      return refusal('SHOP_CASH_CHANGED', { order: 'SHOP-2026-00042', total: '1125.00' });
    };
    press('deliver');
    confirm();
    expect(await screen.findByText('The cash to take for SHOP-2026-00042 is now 1125.00 EGP: its sale changed. Check the amount and press again.')).toBeTruthy();
    expect(screen.queryByTestId('shop-action-dialog')).toBeNull();
    await waitFor(() => expect(plain(screen.getByTestId('cash-due'))).toContain('1,125.00 EGP'));
  });

  it.each(['en', 'ar'] as const)('everything came back (%s): no "Delivered", what to press instead, and nothing returned again', (locale) => {
    const m = locale === 'en' ? en : ar;
    renderDetail(shipped({ cashDueEgp: null, cashRefusal: 'SHOP_SALE_RETURNED' }), locale);
    expect(actionButtons()).toEqual(['returned']);
    expect(screen.getByTestId('cash-refusal').textContent).toBe(m.errors.SHOP_SALE_RETURNED.replace('{order}', 'SHOP-2026-00042'));
    press('returned');
    expect(screen.getByTestId('money-effect').textContent).toBe(m.onlineOrders.effect.returnedClosed);
  });

  it('money recorded by hand: no "Delivered" until it is reversed, and it says so', () => {
    renderDetail(shipped({ cashDueEgp: null, cashRefusal: 'SHOP_SALE_ALREADY_PAID' }));
    expect(actionButtons()).toEqual(['returned']);
    expect(screen.getByTestId('cash-refusal').textContent).toContain('Reverse that payment');
    press('returned');
    expect(screen.getByTestId('money-effect').textContent).toBe(en.onlineOrders.effect.returned);
  });

  /** Owner 2026-12-26: "when refused on door the client should pay the delivery". */
  describe('refused at the door: did the buyer pay the delivery', () => {
    const card = (value: string) => within(dialog()).getAllByTestId('choice-card').find((c) => c.dataset.value === value)!;
    const reason = () => fireEvent.change(within(dialog()).getByRole('textbox'), { target: { value: 'Too small' } });

    it('nothing is sent until it is answered', async () => {
      renderDetail(shipped());
      press('returned');
      expect(within(dialog()).getByTestId('choice-refusedFee').textContent).toContain('25.00');
      expect(within(dialog()).getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false);
      reason();
      confirm();
      expect((await screen.findByTestId('shop-action-error')).textContent).toBe(en.onlineOrders.refusedFee.required);
      expect(post).not.toHaveBeenCalled();
    });

    it.each([
      ['PAID', /^Records the .*25\.00.* delivery fee received in cash\./],
      ['NOT_OWED', /^No money is recorded\./],
      ['NOT_PAID', /^No money is recorded\./],
    ] as const)('%s: says what the money does before the press, and sends the answer', async (fee, says) => {
      renderDetail(shipped({ version: 7 }));
      press('returned');
      expect(screen.getByTestId('money-effect').textContent).not.toMatch(/recorded|Records/);
      fireEvent.click(within(card(fee)).getByRole('radio'));
      expect(plain(screen.getByTestId('money-effect'))).toMatch(says);
      reason();
      confirm();
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Too small', fee });
    });

    it('delivery was free: nothing is asked, and no money is recorded', async () => {
      renderDetail(shipped({ version: 7, deliveryFeeEgp: '0.00' }));
      press('returned');
      expect(within(dialog()).queryByRole('radio')).toBeNull();
      expect(screen.getByTestId('money-effect').textContent).toContain(en.onlineOrders.refusedFee.nothing);
      reason();
      confirm();
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Too small' });
    });

    it('delivery was free but it was faulty: said, so it is not held against the phone, and the condition is asked', async () => {
      const line = { saleItemId: '33333333-3333-4333-8333-333333333333', name: 'LS2 helmet', nameAr: null, out: 2 };
      renderDetail(shipped({ version: 7, deliveryFeeEgp: '0.00', returnable: { whole: true, lines: [line], feeEgp: null } }));
      press('returned');
      const ours = () => within(dialog()).getByTestId('not-theirs') as HTMLInputElement;
      expect(ours().checked).toBe(false);
      fireEvent.click(ours());
      fireEvent.change(dialog().querySelector('textarea')!, { target: { value: 'Too small' } });
      confirm();
      // Something was wrong with it: nobody's silence says it is good.
      expect((await screen.findByTestId('shop-action-error')).textContent).toBe(en.onlineOrders.cameBack.required);
      expect(post).not.toHaveBeenCalled();
      fireEvent.change(dialog().querySelector('input[data-condition="DAMAGED"]')!, { target: { value: '2' } });
      confirm();
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(post.mock.calls[0][1]).toEqual({
        version: 7,
        reason: 'Too small',
        fee: 'NOT_OWED',
        lines: [{ saleItemId: line.saleItemId, qty: 2, condition: 'DAMAGED' }],
      });
    });

    it('a delivery fee has its own question: that one is not asked beside it', () => {
      renderDetail(shipped());
      press('returned');
      expect(within(dialog()).queryByTestId('not-theirs')).toBeNull();
    });

    it.each(['en', 'ar'] as const)('the answer stays in the history, in words (%s)', (locale) => {
      const words = (locale === 'en' ? en : ar).onlineOrders.detail;
      for (const [money, says] of [['FEE_PAID', words.feePaid], ['FEE_NOT_OWED', words.feeNotOwed], ['FEE_NOT_PAID', words.feeNotPaid]] as const) {
        renderDetail(shipped({ status: 'RETURNED', history: [{ status: 'RETURNED', at: '2026-12-26T10:00:00.000Z', by: 'Shady', note: 'Too small', money }] }), locale);
        expect(screen.getByTestId('history-money').textContent).toBe(says);
        cleanup();
      }
    });
  });

  it('confirmed and all of it back: cancelling only closes the order', () => {
    renderDetail(shipped({ status: 'CONFIRMED', cashDueEgp: null, cashRefusal: 'SHOP_SALE_RETURNED' }));
    press('cancel');
    expect(screen.getByTestId('money-effect').textContent).toBe(en.onlineOrders.effect.cancelSaleClosed);
  });
});

describe('sending an action', () => {
  it('sends the version the screen showed, once, however often it is pressed', async () => {
    renderDetail(makeOrder({ version: 7 }));
    press('payment-received');
    confirm();
    confirm();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith(`/shop/orders/${makeOrder().id}/payment-received`, { version: 7 });
  });

  it('a reason is required where the buyer is told one, and is sent', async () => {
    renderDetail(makeOrder());
    press('payment-not-found');
    confirm();
    await flush();
    expect(screen.getByTestId('shop-action-error').textContent).toBe(en.onlineOrders.reasonTooShort);
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(within(dialog()).getByRole('textbox'), { target: { value: '  Nothing arrived today  ' } });
    confirm();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Nothing arrived today' });
  });

  it('cancelling a paid order needs the refund ticked, and sends refunded: true', async () => {
    renderDetail(makeOrder({ status: 'PAID', saleOrderId: '33333333-3333-4333-8333-333333333333' }));
    press('cancel');
    fireEvent.change(within(dialog()).getByRole('textbox'), { target: { value: 'Buyer asked to cancel' } });
    confirm();
    await flush();
    expect(screen.getByTestId('shop-action-error').textContent).toBe(en.onlineOrders.refundRequired);
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole('checkbox'));
    confirm();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Buyer asked to cancel', refunded: true });
  });

  describe('cancelling with a picture sent (§24, 2026-12-24)', () => {
    const cancel = (locale: 'en' | 'ar' = 'en', over: Partial<OfficeShopOrder> = {}) => {
      renderDetail(makeOrder(over), locale);
      press('cancel');
      fireEvent.change(within(dialog()).getByRole('textbox'), { target: { value: 'Sold out' } });
    };
    const answer_ = (name: string) => fireEvent.click(within(dialog()).getByRole('radio', { name }));
    const problem = () => screen.getByTestId('shop-action-error').textContent;

    it.each(['en', 'ar'] as const)('asks whether the money arrived (%s), and sends nothing until it is answered', async (locale) => {
      const words = (locale === 'en' ? en : ar).onlineOrders;
      cancel(locale);
      expect(within(dialog()).getByRole('radiogroup', { name: words.moneyArrived.question })).toBeTruthy();
      // Nothing is chosen for the partner, and the refund is not asked for yet.
      expect(within(dialog()).getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false);
      expect(within(dialog()).queryByRole('checkbox')).toBeNull();
      confirm();
      await flush();
      expect(problem()).toBe(words.moneyArrived.required);
      expect(post).not.toHaveBeenCalled();
    });

    it('it did not arrive: sent as that', async () => {
      cancel();
      expect(screen.getByTestId('money-effect').textContent).toContain('No money is recorded in the books');
      answer_('No, it did not arrive');
      confirm();
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Sold out', moneyArrived: false });
    });

    it('it arrived: only once the partner says it was sent back', async () => {
      cancel();
      answer_('Yes, it arrived');
      confirm();
      await flush();
      expect(problem()).toBe(en.onlineOrders.refundRequired);
      expect(post).not.toHaveBeenCalled();
      fireEvent.click(within(dialog()).getByRole('checkbox', { name: en.onlineOrders.moneyArrived.sentBack }));
      confirm();
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Sold out', moneyArrived: true, refunded: true });
    });

    it('ticked, then changed to "no": a refund is not claimed', async () => {
      cancel();
      answer_('Yes, it arrived');
      fireEvent.click(within(dialog()).getByRole('checkbox'));
      answer_('No, it did not arrive');
      confirm();
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Sold out', moneyArrived: false });
    });

    it('not asked with no picture, of a paid order, or of cash on delivery', () => {
      for (const over of [
        { status: 'AWAITING_PAYMENT', proofsSent: 0 },
        { status: 'PAID', saleOrderId: '33333333-3333-4333-8333-333333333333' },
        { status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD', proofsSent: 0 },
      ] as Partial<OfficeShopOrder>[]) {
        cancel('en', over);
        expect(within(dialog()).queryByRole('radio')).toBeNull();
        cleanup();
      }
      // A picture not found before, cancelled while waiting for the right one: asked.
      cancel('en', { status: 'AWAITING_PAYMENT', proofsSent: 1 });
      expect(within(dialog()).getAllByRole('radio')).toHaveLength(2);
    });

    it('the answer is in the history afterwards, in words', () => {
      const at = '2026-12-17T10:00:00.000Z';
      const history = [{ status: 'CANCELLED' as const, at, by: 'Shady', note: 'Sold out', money: 'SENT_BACK' as const }];
      renderDetail(makeOrder({ status: 'CANCELLED', history }));
      expect(screen.getByTestId('history-money').textContent).toBe(en.onlineOrders.detail.moneySentBack);
      cleanup();
      renderDetail(makeOrder({ status: 'CANCELLED', history: [{ ...history[0], money: 'NOT_ARRIVED' }] }), 'ar');
      expect(screen.getByTestId('history-money').textContent).toBe(ar.onlineOrders.detail.moneyNotArrived);
      cleanup();
      renderDetail(makeOrder());
      expect(screen.queryByTestId('history-money')).toBeNull();
    });
  });

  it('STALE_VERSION closes the dialog, says why, and reads the order again', async () => {
    renderDetail(makeOrder({ version: 7 }));
    await waitFor(() => expect(get).toHaveBeenCalled());
    const before = get.mock.calls.filter(([u]) => u === `/shop/orders/${makeOrder().id}`).length;
    // Meanwhile another partner received it: the server now holds version 8, PAID.
    answer = () => {
      current = makeOrder({ version: 8, status: 'PAID' });
      return refusal('STALE_VERSION', { order: 'SHOP-2026-00042' });
    };
    press('payment-received');
    confirm();
    await waitFor(() => expect(screen.queryByTestId('shop-action-dialog')).toBeNull());
    const after = get.mock.calls.filter(([u]) => u === `/shop/orders/${makeOrder().id}`).length;
    expect(after).toBeGreaterThan(before);
    expect(
      await screen.findByText('Order SHOP-2026-00042 was changed by someone else meanwhile. Open it again.'),
    ).toBeTruthy();
    // The screen now offers what the order allows now.
    await waitFor(() => expect(actionButtons()).toEqual(['ship', 'cancel']));
  });

  it('another coded refusal stays in the dialog, translated, in Arabic too', async () => {
    renderDetail(makeOrder(), 'ar');
    answer = () => refusal('SHOP_PAID_LATE_NO_STOCK', { order: 'SHOP-2026-00042', product: 'LS2' });
    press('payment-received');
    confirm();
    const alert = await screen.findByTestId('shop-action-error');
    expect(alert.textContent).toBe(ar.errors.SHOP_PAID_LATE_NO_STOCK.replace('{order}', 'SHOP-2026-00042').replace('{product}', 'LS2'));
    expect(screen.getByTestId('shop-action-dialog')).toBeTruthy();
  });
});

describe('after an action', () => {
  it('offers Send on WhatsApp with the returned link, and says no email went', async () => {
    const paid = makeOrder({ status: 'PAID', version: 8, saleOrderId: '33333333-3333-4333-8333-333333333333', saleOrderNo: 'ORD-2026-00099' });
    answer = () => {
      current = paid;
      return Promise.resolve({ data: { data: RESULT(paid) } });
    };
    renderDetail(makeOrder());
    expect(screen.queryByTestId('send-whatsapp')).toBeNull();
    press('payment-received');
    confirm();
    const link = await screen.findByTestId('send-whatsapp');
    expect(link.getAttribute('href')).toBe('https://wa.me/201012345678?text=%D8%AA%D9%85');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.getByTestId('email-status').textContent).toBe(en.onlineOrders.result.emailNotSent);
    // The order on screen is the one the action returned: its sale, its next buttons.
    expect(screen.getByTestId('linked-sale').getAttribute('href')).toBe('/sales?order=33333333-3333-4333-8333-333333333333');
    expect(actionButtons()).toEqual(['ship', 'cancel']);
  });
});

describe('the drawer on a phone (UI audit 2026-12-17)', () => {
  const THREE = makeOrder({
    lines: [
      { productId: 'a1111111-1111-4111-8111-111111111111', slug: 'a', name: 'Tactical Knight motorcycle bag (leg bag)', nameAr: null, image: null, qty: 2, unitPriceEgp: '1250.00', lineTotalEgp: '2500.00' },
      { productId: 'a2222222-2222-4222-8222-222222222222', slug: 'b', name: 'Universal motorcycle screws 177 pcs', nameAr: null, image: null, qty: 3, unitPriceEgp: '650.00', lineTotalEgp: '1950.00' },
    ],
    subtotalEgp: '4450.00',
    deliveryFeeEgp: '0.00',
    totalEgp: '4450.00',
  });
  const text = (el: Element) => el.textContent!.replace(/[\u2066-\u2069]/g, '');

  it('the items stack, one block per line, with every price and the totals in it — no sideways table', () => {
    renderDetail(THREE);
    const stacked = screen.getByTestId('order-lines-stacked');
    expect(within(stacked).getAllByTitle(en.products.noPhoto)).toHaveLength(2);
    // Below md only; the four-column table is md and up only.
    expect(stacked.className).toMatch(/(^|\s)md:hidden(\s|$)/);
    const table = screen.getByTestId('order-lines').querySelector('table')!.parentElement!;
    expect(table.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(table.className).toMatch(/(^|\s)md:block(\s|$)/);
    // Nothing in the section scrolls sideways or needs a minimum width.
    expect(screen.getByTestId('order-lines').innerHTML).not.toMatch(/overflow-x-auto|min-w-\[/);

    const lines = within(stacked).getAllByTestId('order-line');
    expect(lines).toHaveLength(2);
    expect(text(lines[0])).toContain('Tactical Knight motorcycle bag (leg bag)');
    expect(text(lines[0])).toContain('1,250.00 EGP');
    expect(text(lines[0])).toContain('2,500.00 EGP');
    expect(text(lines[1])).toContain('650.00 EGP');
    expect(text(lines[1])).toContain('1,950.00 EGP');
    const totals = text(stacked.querySelector('dl')!);
    expect(totals).toContain(en.onlineOrders.detail.subtotal);
    expect(totals).toContain(en.onlineOrders.detail.free);
    expect(text(screen.getByTestId('order-total-stacked'))).toBe('4,450.00 EGP');
    // The same figure as the table's.
    expect(text(screen.getByTestId('order-total'))).toBe('4,450.00 EGP');
  });

  it('after an action, the drawer says what happened itself — no toast over its header', async () => {
    const paid = makeOrder({ status: 'PAID', version: 8 });
    answer = () => {
      current = paid;
      return Promise.resolve({ data: { data: RESULT(paid) } });
    };
    renderDetail(makeOrder());
    press('payment-received');
    confirm();
    const done = await screen.findByTestId('shop-action-done');
    expect(done.getAttribute('role')).toBe('status');
    expect(done.textContent).toBe('SHOP-2026-00042 is now: Paid — preparing');
    await flush();
    expect(screen.getByTestId('toast-viewport').textContent).toBe('');
  });

  it('the confirm dialog over the drawer is inset, outlined and over a deeper shade', () => {
    renderDetail(makeOrder({ paymentMethod: 'COD', status: 'SHIPPED' }));
    press('returned');
    const card = dialog();
    expect(card.className).toMatch(/(^|\s)border(\s|$)/);
    const layer = card.closest('[data-dialog]') as HTMLElement;
    expect(layer.className).toMatch(/(^|\s)px-6(\s|$)/);
    expect(layer.style.backgroundColor).not.toBe('');
  });
});

describe('the payment proof', () => {
  it('is fetched through the API client (it needs the login), never a bare link', async () => {
    // The API names it by its own address, which the live gateway shuts to everybody (403, found 2026-12-31).
    const url = 'https://api.shop.test/api/v1/shop/orders/1/proofs/9';
    renderDetail(
      makeOrder({ proofs: [{ id: '99999999-9999-4999-8999-999999999999', url, reference: 'IPN123', sentAt: '2026-12-17T09:30:00.000Z' }] }),
    );
    await waitFor(() => expect(get).toHaveBeenCalledWith('/shop/orders/1/proofs/9', { responseType: 'blob' }));
    const img = await within(screen.getByTestId('payment-proof')).findByRole('img');
    expect(img.getAttribute('src')).not.toBe(url);
    expect(screen.getByTestId('payment-proof').textContent).toContain('IPN123');
  });
});

describe('the hold, in minutes (owner 2026-12-17: 20 minutes)', () => {
  const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
  it('counts the minutes left on an unpaid InstaPay order', async () => {
    renderDetail(makeOrder({ status: 'AWAITING_PAYMENT', holdExpiresAt: inMinutes(12.5), proofsSent: 0 }));
    const hold = await screen.findByTestId('hold-left');
    expect(hold.textContent).toContain('12 min');
    expect(hold.textContent).not.toMatch(/\bh\b/);
  });
  it('a cash order past its hold says the stock is no longer held and confirming re-checks it', async () => {
    renderDetail(
      makeOrder({ status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD', holdExpiresAt: inMinutes(-3), proofsSent: 0, saleOrderId: null }),
    );
    const hold = await screen.findByTestId('hold-left');
    expect(hold.getAttribute('data-hold')).toBe('released');
    expect(hold.textContent).toContain(en.onlineOrders.holdReleased);
    press('confirm');
    expect(dialog().textContent).toContain('Its hold ran out, so the stock is taken now');
  });
  it('in the list\'s narrow column, the released hold is the short words, the sentence on hover', async () => {
    const { HoldLeft } = await import('./hold-left');
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
        <HoldLeft order={{ status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD', holdExpiresAt: inMinutes(-3) }} compact />
      </NextIntlClientProvider>,
    );
    const hold = screen.getByTestId('hold-left');
    expect(hold.textContent).toBe(en.onlineOrders.holdReleasedShort);
    expect(hold.getAttribute('title')).toBe(en.onlineOrders.holdReleased);
    expect(hold.className).toMatch(/(^|\s)truncate(\s|$)/);
  });
  it('an InstaPay order past its deadline reads as run out', async () => {
    renderDetail(makeOrder({ status: 'AWAITING_PAYMENT', holdExpiresAt: inMinutes(-3), proofsSent: 0 }));
    const hold = await screen.findByTestId('hold-left');
    expect(hold.getAttribute('data-hold')).toBe('expired');
    expect(hold.textContent).toContain(en.onlineOrders.holdExpired);
  });
});
