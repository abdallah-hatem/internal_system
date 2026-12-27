import type { PublicShopOrder, ShopOrderStatus } from '@sf/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { rememberOrderPhone } from '@/lib/session';
import { config } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { OrderView } from './order-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, order: vi.fn(), sendProof: vi.fn() } };
});

const en = messages.en;
const NUMBER = 'SF-1234567';
const PHONE = '01012345678';
const orderConfig = { instapay: config.instapay, whatsappNumber: '201000000000', phoneNumber: '', contactEmail: '', deliveryFees: config.deliveryFees };

const MIN = 60e3;
const DAY = 86_400e3;

function order(paymentMethod: 'INSTAPAY' | 'COD', status: ShopOrderStatus, past: ShopOrderStatus[] = []): PublicShopOrder {
  const at = '2026-12-17T10:00:00.000Z';
  return {
    number: NUMBER,
    status,
    paymentMethod,
    createdAt: at,
    holdExpiresAt: status === 'AWAITING_PAYMENT' ? new Date(Date.now() + 15 * MIN).toISOString() : null,
    readAt: new Date().toISOString(),
    paidLate: false,
    lateProofUntil: null,
    cancelMoney: null,
    buyerName: 'Karim',
    governorate: 'CAI',
    city: 'Nasr City',
    lines: [{ productId: 'p-1', name: 'Y30 Headset', nameAr: 'سماعة Y30', qty: 1, unitPriceEgp: '1500.00', lineTotalEgp: '1500.00' }] as PublicShopOrder['lines'],
    subtotalEgp: '1500.00',
    deliveryFeeEgp: '75.00',
    totalEgp: '1575.00',
    reason: null,
    proofsSent: past.includes('PAYMENT_SUBMITTED') || status === 'PAYMENT_SUBMITTED' ? 1 : 0,
    timeline: [...past, status].map((s) => ({ status: s, at })),
  };
}

async function open(o: PublicShopOrder, locale: 'en' | 'ar' = 'en', contact: Partial<typeof orderConfig> = {}) {
  vi.mocked(api.order).mockResolvedValue(o);
  rememberOrderPhone(NUMBER, PHONE);
  renderIntl(<OrderView number={NUMBER} config={{ ...orderConfig, ...contact }} />, locale);
  await screen.findByRole('heading', { level: 1 });
}

const refresh = () => screen.queryByRole('button', { name: en.order.refresh });
const statusCard = () => screen.getByTestId('order-status');
const tripSteps = () => within(screen.getByRole('list', { name: en.order.trip })).getAllByRole('listitem').map((li) => li.textContent);

beforeEach(() => {
  vi.mocked(api.order).mockReset();
});

describe('order page: cash on delivery never talks about a transfer', () => {
  it.each(['AWAITING_CONFIRMATION', 'CONFIRMED', 'SHIPPED'] as const)('%s', async (status) => {
    await open(order('COD', status, ['AWAITING_CONFIRMATION'].filter((s) => s !== status) as ShopOrderStatus[]));
    expect(document.body.textContent).not.toMatch(/transfer|InstaPay app|own app/i);
    expect(screen.getByText(en.order.helpTitleOrder)).toBeVisible();
  });

  it('Arabic too: no التحويل on a cash order', async () => {
    await open(order('COD', 'CONFIRMED', ['AWAITING_CONFIRMATION']), 'ar');
    expect(document.body.textContent).not.toMatch(/تحويل|التحويل|تطبيقك/);
  });

  it('shipped: says to have the total ready in cash', async () => {
    await open(order('COD', 'SHIPPED', ['AWAITING_CONFIRMATION', 'CONFIRMED']));
    expect(statusCard()).toHaveTextContent('1,575.00');
    expect(statusCard()).toHaveTextContent(/cash/i);
  });
});

describe('order page: InstaPay copy follows where the money is', () => {
  it('awaiting payment: the transfer help and "After you send the proof"', async () => {
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'));
    expect(screen.getByText(en.order.helpTitle)).toBeVisible();
    expect(screen.getByText(en.order.nextTitle)).toBeVisible();
  });

  it('paid: no "After you send the proof", no transfer help, no transfer instructions', async () => {
    await open(order('INSTAPAY', 'PAID', ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED']));
    expect(screen.queryByText(en.order.nextTitle)).toBeNull();
    expect(screen.queryByText(en.order.helpTitle)).toBeNull();
    expect(statusCard()).toHaveTextContent(en.status.PAIDBody);
  });

  it('shipped: says there is nothing to pay at the door', async () => {
    await open(order('INSTAPAY', 'SHIPPED', ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAID']));
    expect(statusCard()).toHaveTextContent(en.status.SHIPPEDBodyInstapay);
    expect(statusCard()).not.toHaveTextContent(/cash/i);
  });

  it('the trip meter ends at Delivered, as the cash one does', async () => {
    await open(order('INSTAPAY', 'PAID', ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED']));
    expect(tripSteps().at(-1)).toBe(en.trip.DELIVERED);
  });
});

describe('order page: the status card', () => {
  it.each([
    ['COD', 'AWAITING_CONFIRMATION'],
    ['COD', 'CONFIRMED'],
    ['INSTAPAY', 'PAID'],
    ['INSTAPAY', 'SHIPPED'],
  ] as const)('%s %s says what is happening, and offers Refresh', async (method, status) => {
    await open(order(method, status));
    expect(within(statusCard()).getAllByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').length > 30).length).toBeGreaterThan(0);
    expect(refresh()).toBeVisible();
  });

  it.each(['DELIVERED', 'CANCELLED', 'EXPIRED', 'RETURNED'] as const)('%s is final: no Refresh status', async (status) => {
    await open(order('COD', status, ['AWAITING_CONFIRMATION']));
    expect(statusCard()).toHaveTextContent(en.status[`${status}Body`]);
    expect(refresh()).toBeNull();
  });
});

describe('after the transfer picture is sent', () => {
  const send = () => {
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    const form = input.closest('form')!;
    fireEvent.change(input, { target: { files: [new File(['x'], 'transfer.jpg', { type: 'image/jpeg' })] } });
    fireEvent.submit(form);
  };

  // The form sits low on the page and the next page is shorter: a buyer was left at the footer, never told it arrived (2026-12-23).
  it('the page goes back to its top, where it says the picture arrived', async () => {
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'));
    top.mockClear();
    vi.mocked(api.sendProof).mockResolvedValue(order('INSTAPAY', 'PAYMENT_SUBMITTED', ['AWAITING_PAYMENT']));
    send();
    await screen.findByTestId('order-status');
    await waitFor(() => expect(top).toHaveBeenCalledWith(0, 0));
    top.mockRestore();
  });

  it('a refused picture leaves the buyer at the form, where the reason is', async () => {
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'));
    top.mockClear();
    vi.mocked(api.sendProof).mockRejectedValue(new Error('offline'));
    send();
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(top).not.toHaveBeenCalled();
    top.mockRestore();
  });
});

/**
 * The time to pay ran out (2026-12-24). The buyer may have sent the money: they were shown where to send it to the last
 * second and after, their picture was refused, and they were told to order again.
 */
describe('the time to pay runs out', () => {
  const choose = () => fireEvent.change(document.querySelector<HTMLInputElement>('input[type=file]')!, { target: { files: [new File(['x'], 'transfer.jpg', { type: 'image/jpeg' })] } });
  const send = () => fireEvent.submit(document.querySelector<HTMLInputElement>('#proof-ref')!.closest('form')!);
  const pass = async (ms: number) => {
    // The page's own clock starts in an effect, a moment after the page is there: time moved before it moves nothing.
    while (vi.getTimerCount() === 0) await new Promise((r) => setTimeout(r));
    act(() => void vi.advanceTimersByTime(ms));
  };
  const text = () => document.body.textContent!;
  const address = config.instapay!.address;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.mocked(api.sendProof).mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['en', 'ar'] as const)('while the page is open (%s): where and how much to transfer goes, the picture chosen stays and can be sent', async (locale) => {
    const m = messages[locale].order;
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'), locale);
    choose();
    expect(text()).toContain(address);
    expect(screen.queryByTestId('time-over')).toBeNull();

    await pass(15 * MIN - 1000);
    expect(screen.getByTestId('instapay-details')).toBeVisible();
    await pass(2000);
    expect(screen.queryByTestId('instapay-details')).toBeNull();
    expect(text()).not.toContain(address);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByTestId('time-over')).toHaveTextContent(m.timeOverBody);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(m.timeOverTitle);
    // Never told to transfer, only to send the picture of one already made.
    expect(text()).not.toContain(m.placedTitle);

    expect(screen.getByTestId('proof-file')).toHaveTextContent('transfer.jpg');
    vi.mocked(api.sendProof).mockResolvedValue({ ...order('INSTAPAY', 'PAYMENT_SUBMITTED', ['AWAITING_PAYMENT', 'EXPIRED']), paidLate: true });
    send();
    expect(await screen.findByTestId('order-status')).toHaveTextContent(m.proofSentLate);
    expect(api.sendProof).toHaveBeenCalledTimes(1);
  });

  it('opened when it is already over: the details are never shown', async () => {
    await open({ ...order('INSTAPAY', 'AWAITING_PAYMENT'), holdExpiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(screen.queryByTestId('instapay-details')).toBeNull();
    expect(screen.getByTestId('time-over')).toBeVisible();
  });

  it('is counted by the shop\'s clock: a phone an hour fast or slow has the same 15 minutes', async () => {
    for (const wrong of [60 * MIN, -60 * MIN]) {
      const shop = Date.now() - wrong;
      await open({ ...order('INSTAPAY', 'AWAITING_PAYMENT'), readAt: new Date(shop).toISOString(), holdExpiresAt: new Date(shop + 15 * MIN).toISOString() });
      await pass(15 * MIN - 2000);
      expect(screen.getByTestId('instapay-details')).toBeVisible();
      expect(screen.getAllByRole('timer')[0]).toHaveTextContent(/^00:0\d$/);
      await pass(4000);
      expect(screen.queryByTestId('instapay-details')).toBeNull();
      cleanup();
    }
  });

  it('an expired order takes the picture for as long as the shop says, and says until when', async () => {
    const until = new Date(Date.now() + 7 * DAY).toISOString();
    await open({ ...order('INSTAPAY', 'EXPIRED', ['AWAITING_PAYMENT']), lateProofUntil: until });
    expect(statusCard()).toHaveTextContent(en.status.EXPIREDBodySend.replace('{time}', formatDateTime(until, 'en')));
    expect(statusCard()).toHaveTextContent(/do not pay again/i);
    choose();
    vi.mocked(api.sendProof).mockResolvedValue({ ...order('INSTAPAY', 'PAYMENT_SUBMITTED', ['AWAITING_PAYMENT', 'EXPIRED']), paidLate: true });
    send();
    await waitFor(() => expect(statusCard()).toHaveTextContent(en.order.proofSentLate));
    expect(vi.mocked(api.sendProof).mock.calls[0]).toEqual([NUMBER, expect.objectContaining({ phone: PHONE })]);
  });

  it('once the days are over: no form, but still not "order again" alone — who to write to', async () => {
    await open(order('INSTAPAY', 'EXPIRED', ['AWAITING_PAYMENT']));
    expect(document.querySelector('input[type=file]')).toBeNull();
    expect(statusCard()).toHaveTextContent(en.status.EXPIREDBodyWrite);
    expect(statusCard()).toHaveTextContent(/WhatsApp/);
  });

  it('not found after a late picture: the reason, until when, and the form again', async () => {
    const until = new Date(Date.now() + 7 * DAY).toISOString();
    await open({ ...order('INSTAPAY', 'EXPIRED', ['AWAITING_PAYMENT', 'EXPIRED', 'PAYMENT_SUBMITTED']), paidLate: true, reason: 'Nothing arrived', lateProofUntil: until });
    expect(statusCard()).toHaveTextContent(en.order.notFoundPayment.replace('{time}', formatDateTime(until, 'en')));
    expect(statusCard()).toHaveTextContent('Nothing arrived');
    expect(document.querySelector('input[type=file]')).not.toBeNull();
  });

  /** 2026-12-24: the only button in view was "Order again", and the form lay under the tabs: a buyer who had paid could pay twice. */
  describe('the picture comes before "Order again"', () => {
    const again = (locale: 'en' | 'ar') => screen.getAllByRole('link', { name: messages[locale].status.orderAgain });
    const inOrder = (...els: Element[]) => els.slice(1).every((el, i) => els[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    const input = () => document.querySelector<HTMLInputElement>('input[type=file]')!;

    it.each(['en', 'ar'] as const)('an expired order that still takes it (%s): what happened, the form, then "Order again", once', async (locale) => {
      await open({ ...order('INSTAPAY', 'EXPIRED', ['AWAITING_PAYMENT']), lateProofUntil: new Date(Date.now() + 7 * DAY).toISOString() }, locale);
      expect(again(locale)).toHaveLength(1);
      expect(inOrder(statusCard(), input(), again(locale)[0]!)).toBe(true);
      expect(statusCard()).not.toContainElement(again(locale)[0]!);
    });

    it.each(['en', 'ar'] as const)('the time runs out with the page open (%s): the same order', async (locale) => {
      await open(order('INSTAPAY', 'AWAITING_PAYMENT'), locale);
      expect(screen.queryByRole('link', { name: messages[locale].status.orderAgain })).toBeNull();
      await pass(15 * MIN + 1000);
      expect(again(locale)).toHaveLength(1);
      expect(inOrder(screen.getByTestId('time-over'), input(), again(locale)[0]!)).toBe(true);
    });

    it.each([0, 60 * MIN, -60 * MIN])('the days to send it end with the page open (phone out by %i ms): it is no longer asked for', async (wrong) => {
      const shop = Date.now() - wrong;
      await open({ ...order('INSTAPAY', 'EXPIRED', ['AWAITING_PAYMENT']), readAt: new Date(shop).toISOString(), lateProofUntil: new Date(shop + 5 * MIN).toISOString() });
      await pass(5 * MIN - 2000);
      expect(input()).not.toBeNull();
      await pass(4000);
      expect(input()).toBeNull();
      expect(statusCard()).toHaveTextContent(en.status.EXPIREDBodyWrite);
      expect(statusCard()).not.toHaveTextContent(/send the picture/);
      expect(again('en')).toHaveLength(1);
    });

    it('sent once, it is not asked for again: not after sending, and not on coming back', async () => {
      await open({ ...order('INSTAPAY', 'EXPIRED', ['AWAITING_PAYMENT']), lateProofUntil: new Date(Date.now() + 7 * DAY).toISOString() });
      const after = { ...order('INSTAPAY', 'PAYMENT_SUBMITTED', ['AWAITING_PAYMENT', 'EXPIRED']), paidLate: true };
      vi.mocked(api.sendProof).mockResolvedValue(after);
      choose();
      send();
      await waitFor(() => expect(statusCard()).toHaveTextContent(en.order.proofSentLate));
      expect(input()).toBeNull();
      cleanup();
      await open(after);
      expect(input()).toBeNull();
      expect(screen.queryByRole('link', { name: en.status.orderAgain })).toBeNull();
    });

    it('a cash order that expired has only "Order again", in its card', async () => {
      await open(order('COD', 'EXPIRED', ['AWAITING_CONFIRMATION']));
      expect(statusCard()).toContainElement(again('en')[0]!);
    });
  });

  it('a cash order that expired never speaks of a transfer', async () => {
    await open(order('COD', 'EXPIRED', ['AWAITING_CONFIRMATION']));
    expect(text()).not.toMatch(/transfer|InstaPay|pay again/i);
    expect(document.querySelector('input[type=file]')).toBeNull();
  });
});

describe('order page: what it says about money that has not arrived', () => {
  it('a picture in time is not called late', async () => {
    await open(order('INSTAPAY', 'PAYMENT_SUBMITTED', ['AWAITING_PAYMENT']));
    expect(statusCard()).toHaveTextContent(en.order.proofSent);
    expect(statusCard()).not.toHaveTextContent(/ran out/);
  });

  it('"not found" names the time to send the right picture by, and says not to pay twice', async () => {
    const o = { ...order('INSTAPAY', 'AWAITING_PAYMENT', ['PAYMENT_SUBMITTED']), reason: 'Nothing arrived' };
    await open(o);
    const said = en.order.notFoundPayment.replace('{time}', formatDateTime(o.holdExpiresAt!, 'en'));
    expect(document.body.textContent).toContain(said);
    expect(said).toMatch(/do not pay again/);
  });

  it.each(['en', 'ar'] as const)('cancelled (%s): how much was sent back, or what to do if they already transferred', async (locale) => {
    const s = messages[locale].status;
    const said: Record<string, string> = {};
    for (const cancelMoney of ['REFUNDED', 'SENT_BACK', 'IF_SENT'] as const) {
      await open({ ...order('INSTAPAY', 'CANCELLED', ['AWAITING_PAYMENT']), cancelMoney }, locale);
      said[cancelMoney] = statusCard().textContent!;
      cleanup();
    }
    expect(said.REFUNDED).toContain(s.CANCELLEDBodyREFUNDED.replace('{amount}', `1,575.00 ${locale === 'ar' ? 'ج.م' : 'EGP'}`));
    expect(said.SENT_BACK).toContain(s.CANCELLEDBodySENT_BACK);
    expect(said.SENT_BACK).not.toContain('1,575');
    expect(said.IF_SENT).toContain(s.CANCELLEDBodyIF_SENT);
    // "Nothing more is needed" is never told to someone whose money may be with us.
    expect(said.IF_SENT).not.toMatch(/Nothing more is needed|لا يلزمك/);
  });

  it('a cancelled cash order needs nothing more, and never speaks of a transfer', async () => {
    await open(order('COD', 'CANCELLED', ['AWAITING_CONFIRMATION']));
    expect(statusCard()).toHaveTextContent(en.status.CANCELLEDBody);
    expect(statusCard()).not.toHaveTextContent(/transfer|InstaPay/);
  });

});

/** Owner 2026-12-26: "that card thast sais we will never ask you for a card number or otp remove it its useless". */
it.each([
  ['a cash order', order('COD', 'AWAITING_CONFIRMATION')],
  ['a transfer to make', order('INSTAPAY', 'AWAITING_PAYMENT')],
  ['a paid order', order('INSTAPAY', 'PAID', ['AWAITING_PAYMENT', 'PAYMENT_SUBMITTED'])],
])('%s has no warning about card numbers and codes, in either language', async (_, o) => {
  for (const locale of ['en', 'ar'] as const) {
    await open(o, locale);
    expect(document.body.textContent).not.toMatch(/card number|OTP|رقم بطاقة|كلمة مرور/);
    cleanup();
  }
});

/** Owner 2026-12-26: a buyer who refuses the parcel pays the delivery. */
it.each(['en', 'ar'] as const)('refused at the door (%s): says the delivery is all they paid, or that nothing was charged', async (locale) => {
  const m = messages[locale];
  const back = order('COD', 'RETURNED', ['AWAITING_CONFIRMATION', 'CONFIRMED', 'SHIPPED']);
  await open({ ...back, refusedFeePaid: true }, locale);
  expect(statusCard()).toHaveTextContent('75.00');
  expect(statusCard()).not.toHaveTextContent(m.status.RETURNEDBody);
  cleanup();
  await open({ ...back, refusedFeePaid: false }, locale);
  expect(statusCard()).toHaveTextContent(m.status.RETURNEDBody);
  expect(statusCard()).not.toHaveTextContent('75.00');
});

/** Owner 2026-12-27: a finished order can come back, all of it or part. */
describe.each(['en', 'ar'] as const)('what came back (%s)', (locale) => {
  const m = messages[locale];
  const delivered = order('COD', 'DELIVERED', ['AWAITING_CONFIRMATION', 'CONFIRMED', 'SHIPPED']);
  const line = { name: 'Y30 Headset', nameAr: 'سماعة Y30', qty: 1 };
  const plain = (words: string) => words.replace('<amount></amount>', '').split('  ')[0]!.trim();
  const said = () => screen.getByTestId('came-back').textContent!;

  it('part of it: still delivered, with what came back and what was sent back', async () => {
    await open({ ...delivered, cameBack: { lines: [line], sentBackEgp: '500.00', feeSentBack: false } }, locale);
    expect(statusCard()).toHaveTextContent(m.status.DELIVEREDBody);
    expect(said()).toContain(locale === 'en' ? 'Y30 Headset' : 'سماعة Y30');
    expect(said()).toContain('×1');
    expect(said()).toContain('500.00');
    expect(said()).not.toContain(m.order.sentBackWithFee.split('</amount>')[1]);
  });

  it('all of it: "Returned", never "refused" or "nothing was charged", and the fee sent back is said', async () => {
    await open({ ...delivered, status: 'RETURNED', returnedAs: 'RETURNED', cameBack: { lines: [line], sentBackEgp: '1575.00', feeSentBack: true } }, locale);
    expect(statusCard()).toHaveTextContent(m.status.RETURNED);
    expect(statusCard()).toHaveTextContent(m.status.RETURNEDBodyAfter);
    expect(statusCard()).not.toHaveTextContent(m.status.RETURNEDBody);
    expect(said()).toContain('1,575.00');
    expect(said()).toContain(plain(m.order.sentBackWithFee.split('</amount>')[1]!));
  });

  it('lost by the courier: says so, and "nothing to pay" only to a buyer who paid nothing', async () => {
    const lost = { ...order('COD', 'RETURNED', ['SHIPPED']), returnedAs: 'LOST' as const };
    await open({ ...lost, cameBack: { lines: [line], sentBackEgp: '0.00', feeSentBack: false } }, locale);
    expect(statusCard()).toHaveTextContent(m.status.LOST);
    expect(statusCard()).toHaveTextContent(m.status.LOSTBody);
    expect(screen.queryByTestId('came-back')).toBeNull();
    cleanup();
    await open({ ...lost, paymentMethod: 'INSTAPAY', cameBack: { lines: [line], sentBackEgp: '1575.00', feeSentBack: true } }, locale);
    expect(statusCard()).toHaveTextContent(m.status.LOSTBodyPaid);
    expect(statusCard()).not.toHaveTextContent(m.status.LOSTBody);
    expect(said()).toContain('1,575.00');
  });

  it('refused at the door, or nothing came back: no list', async () => {
    await open({ ...order('COD', 'RETURNED', ['SHIPPED']), returnedAs: 'REFUSED', cameBack: { lines: [line], sentBackEgp: '0.00', feeSentBack: false } }, locale);
    expect(screen.queryByTestId('came-back')).toBeNull();
    expect(statusCard()).toHaveTextContent(m.status.RETURNEDBody);
    cleanup();
    await open({ ...delivered, cameBack: null }, locale);
    expect(screen.queryByTestId('came-back')).toBeNull();
  });
});

describe('reaching the shop from an order', () => {
  const at = () => screen.getByTestId('order-contact');

  it.each(['AWAITING_PAYMENT', 'SHIPPED'] as const)('%s: the phone and the email are under WhatsApp', async (status) => {
    await open(order('INSTAPAY', status), 'en', { phoneNumber: '01000000000', contactEmail: 'shop@example.com' });
    expect(within(at()).getByRole('link', { name: /01000000000/ })).toHaveAttribute('href', 'tel:01000000000');
    expect(within(at()).getByRole('link', { name: /shop@example.com/ })).toHaveAttribute('href', 'mailto:shop@example.com');
    // Every WhatsApp link here carries the order's number: it is never offered without it.
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="wa.me"]')];
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) expect(decodeURIComponent(a.href)).toContain(NUMBER);
  });

  it('with no WhatsApp the others still show; with nothing set there is no empty box', async () => {
    await open(order('COD', 'SHIPPED'), 'en', { whatsappNumber: '', phoneNumber: '01000000000' });
    expect(within(at()).getAllByRole('link')).toHaveLength(1);
    cleanup();
    await open(order('COD', 'SHIPPED'), 'en', { whatsappNumber: '', phoneNumber: '  ' });
    expect(screen.queryByTestId('order-contact')).toBeNull();
  });
});

/** Owner 2026-12-24: "see his order so we can put in local storage ?" A browser hides its history; the order's own page may keep it. */
describe('an order opened on another phone is kept there too', () => {
  const kept = () => localStorage.getItem('sf-recent-orders');
  beforeEach(() => localStorage.clear());

  it('with the right mobile: its number and the day it was placed, and nothing about the buyer', async () => {
    const o = order('COD', 'CONFIRMED');
    vi.mocked(api.order).mockResolvedValue(o);
    renderIntl(<OrderView number={NUMBER} config={orderConfig} />, 'en');
    expect(kept()).toBeNull();
    await userEvent.type(await screen.findByRole('textbox'), `${PHONE}{Enter}`);
    await screen.findByTestId('order-status');
    expect(JSON.parse(kept()!)).toEqual([{ number: NUMBER, at: new Date(o.createdAt).toISOString() }]);
  });

  it('with the wrong mobile: nothing is kept', async () => {
    vi.mocked(api.order).mockRejectedValue(new ApiError('NOT_FOUND', 'no', 404));
    renderIntl(<OrderView number={NUMBER} config={orderConfig} />, 'en');
    await userEvent.type(await screen.findByRole('textbox'), '01099999999{Enter}');
    await screen.findByText(en.order.notFound);
    expect(kept()).toBeNull();
  });
});

/** 2026-12-24: paying took more than four screens, with the picture's form far down. */
/** Owner 2026-12-25: "save order to whatsapp sends to our number its not logical, remove it". */
it.each([['INSTAPAY', 'AWAITING_PAYMENT'], ['INSTAPAY', 'PAID'], ['COD', 'AWAITING_CONFIRMATION'], ['COD', 'SHIPPED']] as const)('%s %s: the only WhatsApp link is the one that asks us for help', async (method, status) => {
  await open(order(method, status));
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="wa.me"]')].map((a) => new URL(a.href).searchParams.get('text'));
  expect(links).toEqual([en.order.helpMessage.replace('{number}', NUMBER)]);
});

describe('paying: everything to copy, then the picture, then the rest', () => {
  const button = (name: string) => screen.getByRole('button', { name });

  it.each(['en', 'ar'] as const)('%s: amount, address and number each have their own Copy; the form is next', async (locale) => {
    const m = messages[locale].order;
    await open(order('INSTAPAY', 'AWAITING_PAYMENT'), locale);
    const box = screen.getByTestId('instapay-details');
    const steps = [button(m.copyAmount), button(m.copyAddress), button(m.copyNumber), document.querySelector('input[type=file]')!];
    steps.slice(0, 3).forEach((b) => expect(box).toContainElement(b as HTMLElement));
    steps.slice(1).forEach((el, i) => expect(steps[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    // The warning about another name, and the time left, stay.
    expect(box).toHaveTextContent(config.instapay!.accountName);
    expect(screen.getAllByRole('timer').length).toBeGreaterThan(0);
  });

  it('each copies its own value whole, says so, and can be pressed again', async () => {
    const user = userEvent.setup();
    const address = `${'a'.repeat(40)}.motorcycles@instapay`;
    await open({ ...order('INSTAPAY', 'AWAITING_PAYMENT'), totalEgp: '116250.00' }, 'en', { instapay: { ...config.instapay!, address } });
    for (const [name, value] of [[en.order.copyAmount, '116250.00'], [en.order.copyAddress, address], [en.order.copyNumber, NUMBER]] as const) {
      const copy = button(name);
      await user.click(copy);
      expect(await navigator.clipboard.readText()).toBe(value);
      expect(copy).toHaveTextContent(en.common.copied);
    }
    await user.click(await screen.findByRole('button', { name: en.order.copyAmount }, { timeout: 3000 }));
    expect(await navigator.clipboard.readText()).toBe('116250.00');
  });
});

describe('what a person typed keeps its own direction', () => {
  it('an area outside the list, and our note, are each set apart from the English around them', async () => {
    await open({ ...order('COD', 'CANCELLED'), governorate: 'XX', city: '12 شارع النصر', reason: 'لم نصل إليك 3 مرات' } as unknown as PublicShopOrder);
    for (const typed of ['12 شارع النصر', 'لم نصل إليك 3 مرات']) expect(screen.getByText(typed).tagName).toBe('BDI');
  });
});
