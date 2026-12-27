import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastBridge, ToastProvider } from '@/components/ui/toast';
import type { OfficeShopDetailsResult, OfficeShopOrder, ShopOrderStatus } from '@/shared-contract/shop';
import { OnlineOrderDetail } from './online-order-detail';
import { makeOrder, refusal } from './fixtures.test-util';

/** The buyer's name, phone and address, corrected before the parcel leaves (§24, owner 2026-12-27). */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let current: OfficeShopOrder;
let answer: () => Promise<unknown>;
const post = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    get: () => Promise.resolve({ data: { data: current, meta: { total: 0, needsAction: 0 } } }),
    post: (url: string, body: unknown) => {
      post(url, body);
      return answer();
    },
  },
}));

const words = en.onlineOrders.editDetails;
beforeEach(() => {
  post.mockReset();
  answer = () => new Promise(() => {});
});
afterEach(cleanup);

function open(order: OfficeShopOrder = makeOrder(), locale: 'en' | 'ar' = 'en') {
  current = order;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ToastBridge />
          <OnlineOrderDetail id={order.id} onClose={() => {}} onShowPhone={() => {}} />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const press = async () => {
  fireEvent.click(await screen.findByTestId('edit-details'));
  return screen.getByTestId('edit-details-dialog');
};
const box = (label: string) => within(screen.getByTestId('edit-details-dialog')).getByLabelText<HTMLInputElement>(new RegExp(`^${label}`));
const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: words.save });
const saved = (order: OfficeShopOrder, customer: OfficeShopDetailsResult['customer'] = null) => () => {
  current = order;
  return Promise.resolve({ data: { data: { order, customer } } });
};

describe('Edit details', () => {
  it('is offered until the order ships, and never after', async () => {
    const offered: [ShopOrderStatus, boolean][] = [
      ['AWAITING_PAYMENT', true],
      ['PAYMENT_SUBMITTED', true],
      ['PAID', true],
      ['AWAITING_CONFIRMATION', true],
      ['CONFIRMED', true],
      ['SHIPPED', false],
      ['DELIVERED', false],
      ['RETURNED', false],
      ['CANCELLED', false],
      ['EXPIRED', false],
    ];
    for (const [status, yes] of offered) {
      open(makeOrder({ status }));
      await screen.findByTestId('call-buyer');
      expect([status, screen.queryByTestId('edit-details') !== null]).toEqual([status, yes]);
      cleanup();
    }
  });

  it('opens with what is stored, saves only a change, and sends every detail with the version it was read at', async () => {
    open(makeOrder({ addressNotes: 'Ring twice' }));
    await press();
    expect([box(words.name).value, box(words.phone).value, box(words.city).value]).toEqual(['Mostafa Adel', '01012345678', 'Dokki']);
    expect(save().disabled).toBe(true);
    type(words.city, 'Mohandessin');
    expect(save().disabled).toBe(false);
    // Typed back: nothing to save again.
    type(words.city, 'Dokki ');
    expect(save().disabled).toBe(true);
    type(words.city, 'Mohandessin');
    type(words.notes, '');
    fireEvent.click(save());
    fireEvent.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith(`/shop/orders/${current.id}/details`, {
      version: 7,
      name: 'Mostafa Adel',
      phone: '01012345678',
      city: 'Mohandessin',
      line: '12 Tahrir St, flat 4',
      notes: undefined,
    });
  });

  it('shows the governorate and does not offer it: another one is another delivery fee', async () => {
    open();
    const pop = await press();
    expect(pop.textContent).toContain('Giza');
    expect(pop.textContent).toContain(words.governorateStays);
    expect(within(pop).queryByLabelText(new RegExp(words.governorate))).toBeNull();
  });

  it('the phone takes an Egyptian mobile and nothing else, and says what a new one does', async () => {
    open();
    const pop = await press();
    expect(pop.textContent).not.toContain('will no longer open');
    type(words.phone, '٠١٠١٢٣٤٥٦٧٩');
    expect(box(words.phone).value).toBe('01012345678');
    expect(pop.textContent).toContain(words.wrong.englishDigits);
    type(words.phone, '010123456789');
    expect(box(words.phone).value).toBe('01012345678');
    type(words.phone, '0223456789');
    expect(box(words.phone).value).toBe('01012345678');
    type(words.phone, '+20 110 000 1111');
    expect(box(words.phone).value).toBe('01100001111');
    expect(pop.textContent).toContain('01012345678');
    expect(pop.textContent).toContain('will no longer open this order');
    type(words.phone, '0110');
    fireEvent.click(save());
    expect(box(words.phone).getAttribute('aria-invalid')).toBe('true');
    expect(pop.textContent).toContain(words.wrong.phone);
    expect(post).not.toHaveBeenCalled();
  });

  it('says what is wrong under each field, as checkout does, and sends nothing', async () => {
    open();
    const pop = await press();
    type(words.name, 'M');
    type(words.city, ' ');
    type(words.line, 'St 9');
    fireEvent.click(save());
    for (const said of [words.wrong.name, words.wrong.required, words.wrong.line]) expect(pop.textContent).toContain(said);
    expect(document.activeElement).toBe(box(words.name));
    expect(post).not.toHaveBeenCalled();
    type(words.name, 'Mona');
    expect(pop.textContent).not.toContain(words.wrong.name);
  });

  it('saved: the page shows it, the history keeps what it was, and a cash order is offered to be asked again', async () => {
    const ask = (phone: string) => ({ text: `to ${phone}`, url: `https://wa.me/2${phone}` });
    const waiting = makeOrder({
      status: 'AWAITING_CONFIRMATION',
      paymentMethod: 'COD',
      confirmAskedAt: new Date().toISOString(),
      confirmAskedBy: 'Shady',
      confirmAsk: ask('01012345678'),
    });
    open(waiting);
    await waitFor(() => expect(screen.getByTestId('ask-to-confirm').dataset.state).toBe('SENT'));
    await press();
    type(words.phone, '01100001111');
    answer = saved({
      ...waiting,
      version: 8,
      buyerPhone: '01100001111',
      confirmAskedAt: null,
      confirmAskedBy: null,
      confirmAsk: ask('01100001111'),
      history: [
        ...waiting.history,
        {
          status: 'AWAITING_CONFIRMATION', at: '2026-12-17T10:00:00.000Z', by: 'Shady', note: null, money: null,
          changedFrom: { phone: '01012345678', notes: null },
        },
      ],
    });
    fireEvent.click(save());
    await screen.findByTestId('details-saved');
    expect(screen.queryByTestId('edit-details-dialog')).toBeNull();
    expect(screen.getByTestId('call-buyer').textContent).toContain('01100001111');
    expect(screen.getByTestId('ask-to-confirm').dataset.state).toBe('NOT_SENT');
    expect(screen.getByTestId('ask-on-whatsapp').getAttribute('href')).toContain('01100001111');
    const was = screen.getByTestId('changed-from');
    expect(was.textContent).toContain(`${words.before.phone} 01012345678`);
    expect(was.textContent).toContain(`${words.before.notes} ${words.none}`);
    expect(was.closest('li')!.textContent).toContain(words.corrected);
    expect(was.closest('li')!.textContent).not.toContain(en.codes.shopOrderStatus.AWAITING_CONFIRMATION);
  });

  it.each([
    ['CORRECTED', 'was corrected too'],
    ['HAS_MORE', 'more than this order'],
    ['NUMBER_TAKEN', 'another customer already has this number'],
  ] as const)('says what became of the customer on its sale: %s', async (outcome, said) => {
    const order = makeOrder({ status: 'PAID', saleOrderId: '66666666-6666-4666-8666-666666666666', saleOrderNo: 'SO-1', customerId: 'c1' });
    open(order);
    await press();
    type(words.phone, '01100001111');
    answer = saved({ ...order, version: 8, buyerPhone: '01100001111' }, { outcome, id: 'c1', name: 'Mona', phone: '01012345678' });
    fireEvent.click(save());
    const panel = await screen.findByTestId('details-saved');
    expect(panel.textContent).toContain('Mona');
    expect(panel.textContent).toContain(said);
    fireEvent.click(within(panel).getByRole('button', { name: words.dismiss }));
    expect(screen.queryByTestId('details-saved')).toBeNull();
  });

  it('a message written to the number before is gone once the number is another', async () => {
    const order = makeOrder({ status: 'PAYMENT_SUBMITTED' });
    open(order);
    fireEvent.click(await screen.findByText(en.onlineOrders.action.paymentReceived));
    const paid = { ...order, status: 'PAID' as const, version: 8 };
    answer = () => {
      current = paid;
      return Promise.resolve({ data: { data: { order: paid, whatsappText: 'Hi', whatsappUrl: 'https://wa.me/201012345678', emailSent: false } } });
    };
    fireEvent.click(within(screen.getByTestId('shop-action-dialog')).getByRole('button', { name: en.onlineOrders.action.paymentReceived }));
    await screen.findByTestId('send-whatsapp');
    await press();
    type(words.phone, '01100001111');
    answer = saved({ ...paid, version: 9, buyerPhone: '01100001111' });
    fireEvent.click(save());
    await screen.findByTestId('details-saved');
    expect(screen.queryByTestId('send-whatsapp')).toBeNull();
  });

  it('changed by somebody else meanwhile: says so and reads it again; anything else stays in the pop-up', async () => {
    open();
    await press();
    type(words.city, 'Giza');
    answer = () => refusal('PHONE_INVALID');
    fireEvent.click(save());
    expect((await screen.findByTestId('edit-details-error')).textContent).toBe(en.errors.PHONE_INVALID);
    expect(box(words.city).value).toBe('Giza');
    answer = () => refusal('STALE_VERSION', { order: current.number });
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByTestId('edit-details-dialog')).toBeNull());
  });

  it('reads in Arabic', async () => {
    open(makeOrder(), 'ar');
    const pop = await press();
    expect(pop.textContent).toContain(ar.onlineOrders.editDetails.governorateStays);
    expect(pop.textContent).toContain('الجيزة');
  });
});
