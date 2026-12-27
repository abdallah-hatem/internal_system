import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastBridge, ToastProvider } from '@/components/ui/toast';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { SHOP_CONFIRM_REPLY_HOURS } from '@/shared-contract/shop';
import { AskedPill } from './ask-to-confirm';
import { OnlineOrderDetail } from './online-order-detail';
import { makeOrder, refusal } from './fixtures.test-util';

/** The WhatsApp message that asks a cash order's buyer to confirm (§24, owner 2026-12-25). */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let current: OfficeShopOrder;
let load: () => Promise<unknown>;
let answer: () => Promise<unknown>;
const get = vi.fn();
const post = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => {
      get(url);
      return load();
    },
    post: (url: string, body: unknown) => {
      post(url, body);
      return answer();
    },
  },
}));

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const ASK = { text: 'Hello Mostafa,\nhttps://shop.test/en/confirm/SF-1234567#abc', url: 'https://wa.me/201012345678?text=Hello' };
const cash = (over: Partial<OfficeShopOrder> = {}) =>
  makeOrder({ status: 'AWAITING_CONFIRMATION', paymentMethod: 'COD', proofsSent: 0, history: [], confirmAsk: ASK, ...over });

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  load = () => Promise.resolve({ data: { data: current, meta: { total: 0, needsAction: 0 } } });
  answer = () => new Promise(() => {});
});
afterEach(cleanup);

function open(order: OfficeShopOrder, locale: 'en' | 'ar' = 'en', row: OfficeShopOrder = { ...order, confirmAsk: null }) {
  current = order;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retryDelay: 1 } } });
  // A link a test taps must not take jsdom anywhere.
  document.body.onclick = (e) => e.preventDefault();
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ToastBridge />
          <OnlineOrderDetail id={order.id} placeholder={row} onClose={() => {}} onShowPhone={() => {}} />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const card = () => screen.getByTestId('ask-to-confirm');
const link = () => screen.findByTestId('ask-on-whatsapp');

describe('asking a cash order\'s buyer to confirm', () => {
  it('shows the message as it will be sent, and one tap opens WhatsApp and keeps when it was sent', async () => {
    open(cash());
    const a = await link();
    expect(a.getAttribute('href')).toBe(ASK.url);
    expect(screen.getByTestId('ask-text').textContent).toBe(ASK.text);
    expect(card().dataset.state).toBe('NOT_SENT');
    answer = () => {
      current = cash({ confirmAskedAt: ago(0), confirmAskedBy: 'Shady' });
      return Promise.resolve({ data: { data: current } });
    };
    fireEvent.click(a);
    await waitFor(() => expect(card().dataset.state).toBe('SENT'));
    expect(post).toHaveBeenCalledWith(`/shop/orders/${current.id}/confirm-asked`, {});
    expect(card().textContent).toContain('by Shady');
    expect(screen.queryByTestId('ask-text')).toBeNull();
    // It can be sent again, or they can be called.
    expect(screen.getByTestId('ask-on-whatsapp').textContent).toContain(en.onlineOrders.ask.again);
    expect(within(card()).getByText(en.onlineOrders.ask.call).closest('a')!.getAttribute('href')).toBe('tel:01012345678');
  });

  it('draws bold and italics as WhatsApp will, and leaves every other star and line as it is', async () => {
    const text = '*S&F Moto* 🏍️\n\nHi Ali\n• Screws M5*20 × 1, M6*30 × 2\n💵 *300.00 EGP* in cash\nhttps://shop.test/en/confirm/SF-1#a_b_c\n\n_Cancel there._';
    open(cash({ confirmAsk: { text, url: 'https://api.whatsapp.com/send?phone=201012345678&text=x' } }));
    const shown = await screen.findByTestId('ask-text');
    expect([...shown.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['S&F Moto', '300.00 EGP']);
    expect([...shown.querySelectorAll('i')].map((b) => b.textContent)).toEqual(['Cancel there.']);
    expect(shown.textContent).toBe(text.replace('*S&F Moto*', 'S&F Moto').replace('*300.00 EGP*', '300.00 EGP').replace('_Cancel there._', 'Cancel there.'));
  });

  it('opening WhatsApp puts the page to sleep: what did not go through is sent again', async () => {
    open(cash());
    let tries = 0;
    answer = () => {
      tries += 1;
      if (tries < 3) return Promise.reject(new Error('Network Error'));
      current = cash({ confirmAskedAt: ago(0), confirmAskedBy: 'Shady' });
      return Promise.resolve({ data: { data: current } });
    };
    fireEvent.click(await link());
    await waitFor(() => expect(card().dataset.state).toBe('SENT'));
    expect(tries).toBe(3);
  });

  it('a refusal is not repeated: the buyer had answered, and the order is read again', async () => {
    open(cash());
    const a = await link();
    current = cash({ status: 'CONFIRMED', confirmAsk: null });
    answer = () => refusal('SHOP_ORDER_WRONG_STATUS', { order: current.number, status: 'CONFIRMED', action: 'confirm' });
    fireEvent.click(a);
    await waitFor(() => expect(screen.queryByTestId('ask-to-confirm')).toBeNull());
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('while only the list\'s row is here it waits for the message, and never says there is none', async () => {
    load = () => new Promise(() => {});
    open(cash());
    expect(card().getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByTestId('ask-unavailable')).toBeNull();
    expect(screen.queryByTestId('ask-on-whatsapp')).toBeNull();
  });

  it('with no link to send, says to call them, and the order can still be confirmed', async () => {
    open(cash({ confirmAsk: null }));
    expect((await screen.findByTestId('ask-unavailable')).textContent).toBe(en.onlineOrders.ask.unavailable);
    expect(screen.getByTestId('online-order-actions').querySelector('[data-action="confirm"]')).not.toBeNull();
  });

  it.each(['CONFIRMED', 'SHIPPED', 'CANCELLED', 'DELIVERED'] as const)('is gone once the order is %s, even if it was sent', async (status) => {
    open(cash({ status, confirmAsk: null, confirmAskedAt: ago(9 * HOUR) }));
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.queryByTestId('ask-to-confirm')).toBeNull();
  });

  it('never on an InstaPay order', async () => {
    open(makeOrder());
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(screen.queryByTestId('ask-to-confirm')).toBeNull();
  });

  it('the buyer answers while it is open: the list behind it is read again', async () => {
    open(cash({ status: 'CONFIRMED', confirmAsk: null }), 'en', cash({ confirmAskedAt: ago(HOUR), confirmAsk: null }));
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(1));
  });

  describe('once asked, the answer comes while a partner is looking', () => {
    beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => void vi.useRealTimers());
    const reads = () => get.mock.calls.filter(([url]) => url === `/shop/orders/${current.id}`).length;
    const act = (action: string) => fireEvent.click(document.querySelector(`[data-action="${action}"]`)!);

    it('reads the order again every 15 seconds, and not before it was asked', async () => {
      open(cash({ confirmAskedAt: ago(HOUR) }));
      await link();
      const before = reads();
      current = cash({ status: 'CONFIRMED', confirmAsk: null, confirmAskedAt: ago(HOUR) });
      await vi.advanceTimersByTimeAsync(16_000);
      expect(reads()).toBeGreaterThan(before);
      await waitFor(() => expect(screen.queryByTestId('ask-to-confirm')).toBeNull());
      cleanup();
      open(cash());
      await link();
      const still = reads();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(reads()).toBe(still);
    });

    it('a Cancel being written carries the order the partner saw, so it cannot undo a sale made since', async () => {
      open(cash({ version: 3, confirmAskedAt: ago(HOUR) }));
      await link();
      act('cancel');
      const before = reads();
      current = cash({ status: 'CONFIRMED', version: 4, confirmAsk: null, confirmAskedAt: ago(HOUR) });
      await vi.advanceTimersByTimeAsync(16_000);
      expect(reads()).toBeGreaterThan(before);
      const dialog = screen.getByTestId('shop-action-dialog');
      fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'No reply' } });
      // Submitted, not clicked: `open` stops every click's own effect.
      fireEvent.submit(within(dialog).getByRole('textbox').closest('form')!);
      await waitFor(() => expect(post).toHaveBeenCalled());
      expect(post).toHaveBeenCalledWith(`/shop/orders/${current.id}/cancel`, expect.objectContaining({ version: 3 }));
    });
  });

  it('the history says the buyer did it, and keeps the address they corrected', async () => {
    const at = ago(HOUR);
    open(
      cash({
        status: 'CONFIRMED',
        confirmAsk: null,
        history: [
          { status: 'AWAITING_CONFIRMATION', at, by: null, note: null, money: null },
          { status: 'CONFIRMED', at, by: null, note: 'Nasr City, 12 Abbas El Akkad', money: null },
        ],
      }),
    );
    expect(await screen.findByText(en.onlineOrders.detail.byBuyer)).toBeTruthy();
    expect(screen.getByText('Nasr City, 12 Abbas El Akkad').closest('p')!.textContent).toBe('Address before: Nasr City, 12 Abbas El Akkad');
    // Placing it is not an answer.
    expect(screen.getAllByText(en.onlineOrders.detail.byShop)).toHaveLength(1);
  });

  it('cancelled because nobody answered for a week: the shop did it, not the buyer', async () => {
    const note = 'It was not confirmed within 7 days.';
    open(cash({ status: 'CANCELLED', confirmAsk: null, history: [{ status: 'CANCELLED', at: ago(HOUR), by: null, byClock: true, note, money: null }] }));
    expect(await screen.findByText(en.onlineOrders.detail.byClock)).toBeTruthy();
    expect(screen.queryByText(en.onlineOrders.detail.byBuyer)).toBeNull();
    // The reason, and not an address that was replaced.
    expect(screen.getAllByText(note).at(-1)!.closest('p')!.textContent).toBe(note);
  });

  it('a partner who confirmed by phone is named, and their note is not an address', async () => {
    open(cash({ status: 'CANCELLED', confirmAsk: null, history: [{ status: 'CANCELLED', at: ago(HOUR), by: 'Shady', note: 'Wrong number', money: null }] }));
    expect(await screen.findByText('by Shady')).toBeTruthy();
    expect(screen.getByText('Wrong number').closest('p')!.textContent).toBe('Wrong number');
  });

  it('in Arabic', async () => {
    open(cash({ confirmAskedAt: ago(HOUR), confirmAskedBy: 'Shady' }), 'ar');
    expect((await link()).textContent).toContain(ar.onlineOrders.ask.again);
    expect(card().textContent).toContain(ar.onlineOrders.ask.sentTitle);
  });
});

describe('the pill in the list', () => {
  const pill = (order: Partial<OfficeShopOrder>) => {
    cleanup();
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
        <AskedPill order={cash(order)} />
      </NextIntlClientProvider>,
    );
    return screen.queryByTestId('asked-pill')?.textContent ?? null;
  };
  it('says sent, then no reply after the hours agreed, and nothing before or after', () => {
    expect(pill({})).toBeNull();
    expect(pill({ confirmAskedAt: ago(0) })).toBe('Sent');
    expect(pill({ confirmAskedAt: ago(SHOP_CONFIRM_REPLY_HOURS * HOUR - 60_000) })).toBe('Sent');
    expect(pill({ confirmAskedAt: ago(SHOP_CONFIRM_REPLY_HOURS * HOUR) })).toBe('No reply');
    expect(pill({ confirmAskedAt: ago(99 * HOUR), status: 'CONFIRMED' })).toBeNull();
  });
});
