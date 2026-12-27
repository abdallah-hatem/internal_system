import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ToastBridge, ToastProvider } from '@/components/ui/toast';
import type { OfficeShopOrder, ShopReturnLine } from '@/shared-contract/shop';
import { OnlineOrderDetail } from './online-order-detail';
import { GLOVES, HELMET, makeOrder, refusal, stillOut } from './fixtures.test-util';

/** Return, and the condition question it shares with Refused at the door (§24, 2026-12-27). */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let current: OfficeShopOrder;
const post = vi.fn();
type Quote = { lines: ShopReturnLine[]; giveFeeBack: boolean };
const PRICE: Record<string, number> = { [HELMET]: 1000, [GLOVES]: 200 };
/** The API's answer: the page never works money out, so what it shows can only come from here. */
let quote: (q: Quote) => Promise<unknown>;
let answer: () => Promise<unknown>;
vi.mock('@/lib/api', () => ({
  api: {
    get: () => Promise.resolve({ data: { data: current, meta: { total: 0, needsAction: 0 } } }),
    post: (url: string, body: unknown) => {
      if (url.endsWith('/return-quote')) return quote(body as Quote);
      post(url, body);
      return answer();
    },
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  post.mockReset();
  answer = () => new Promise(() => {});
  quote = ({ lines, giveFeeBack }) => {
    const goods = lines.reduce((sum, l) => sum + PRICE[l.saleItemId] * l.qty, 0);
    const fee = giveFeeBack ? 25 : 0;
    return Promise.resolve({ data: { data: { goodsEgp: `${goods}.00`, feeEgp: `${fee}.00`, totalEgp: `${goods + fee}.00` } } });
  };
});
afterEach(cleanup);

function open(over: Partial<OfficeShopOrder>, action: 'return' | 'returned', locale: 'en' | 'ar' = 'en') {
  current = makeOrder({ saleOrderId: '33333333-3333-4333-8333-333333333333', returnable: stillOut(), ...over });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <ToastBridge />
          <OnlineOrderDetail id={current.id} placeholder={current} onClose={() => {}} onShowPhone={() => {}} />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByTestId('online-order-actions').querySelector(`button[data-action="${action}"]`)!);
}
const delivered = { paymentMethod: 'COD', status: 'DELIVERED' } as const;
const words = en.onlineOrders;
const plain = (el: Element) => el.textContent!.replace(/[\u2066-\u2069]/g, '');
const pop = () => screen.queryByTestId('shop-return-dialog') ?? screen.getByTestId('shop-action-dialog');
const line = (id: string) => within(pop()).getAllByTestId('came-back-line').find((l) => l.dataset.line === id)!;
const box = (id: string, condition: string) => line(id).querySelector<HTMLInputElement>(`input[data-condition="${condition}"]`)!;
const type = (id: string, condition: string, value: string) => fireEvent.change(box(id, condition), { target: { value } });
const pick = (scope: HTMLElement, value: string) =>
  fireEvent.click(within(within(scope).getAllByTestId('choice-card').find((c) => c.dataset.value === value)!).getByRole('radio'));
const fee = (value: 'yes' | 'no') => pick(within(pop()).getByTestId('choice-giveFeeBack'), value);
const reason = () => fireEvent.change(pop().querySelector('textarea')!, { target: { value: 'Cracked visor' } });
const submit = () => fireEvent.click(within(pop()).getAllByRole('button').at(-1)!);
const problem = async () => (await screen.findByTestId('shop-action-error')).textContent;
const total = async () => plain(await screen.findByTestId('return-total'));

describe('Return', () => {
  it('asks what came back, about the fee, then shows the amount; nothing goes without each answer', async () => {
    open(delivered, 'return');
    submit();
    expect(await problem()).toBe(words.returning.nothingBack);
    expect(screen.queryByTestId('return-total')).toBeNull();

    type(HELMET, 'DAMAGED', '1');
    submit();
    expect(await problem()).toBe(words.returning.feeRequired);
    fee('no');
    expect(await total()).toBe('1,000.00 EGP');
    submit();
    expect(await problem()).toBe(words.refundRequired);
    fireEvent.click(within(pop()).getByRole('checkbox'));
    submit();
    expect(await problem()).toBe(words.reasonTooShort);
    expect(post).not.toHaveBeenCalled();

    reason();
    submit();
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith(`/shop/orders/${current.id}/return`, {
      version: 7,
      reason: 'Cracked visor',
      lines: [{ saleItemId: HELMET, qty: 1, condition: 'DAMAGED' }],
      giveFeeBack: false,
      refunded: true,
      refundEgp: '1000.00',
    });
  });

  it('one line in more than one condition, and the fee too', async () => {
    open(delivered, 'return');
    type(HELMET, 'GOOD', '1');
    type(HELMET, 'LOST', '1');
    pick(line(GLOVES), 'DAMAGED');
    fee('yes');
    expect(await total()).toBe('2,225.00 EGP');
    expect(plain(screen.getByTestId('return-amount'))).toContain('Goods2,200.00 EGP');
    fireEvent.click(within(pop()).getByRole('checkbox'));
    reason();
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({
      giveFeeBack: true,
      refundEgp: '2225.00',
      lines: [
        { saleItemId: HELMET, qty: 1, condition: 'GOOD' },
        { saleItemId: HELMET, qty: 1, condition: 'LOST' },
        { saleItemId: GLOVES, qty: 1, condition: 'DAMAGED' },
      ],
    });
  });

  it('"I sent it" is for the amount it was ticked for: another amount has to be ticked again', async () => {
    open(delivered, 'return');
    type(HELMET, 'GOOD', '1');
    fee('no');
    expect(await total()).toBe('1,000.00 EGP');
    fireEvent.click(within(pop()).getByRole('checkbox'));
    fee('yes');
    await waitFor(async () => expect(await total()).toBe('1,025.00 EGP'));
    reason();
    submit();
    expect(await problem()).toBe(words.refundRequired);
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ['more than is out', '3'],
    ['less than nothing', '-1'],
    ['half a unit', '1.5'],
    ['words', 'two'],
  ])('%s is never asked about or sent', async (_name, typed) => {
    open(delivered, 'return');
    const asked = vi.fn();
    quote = (q) => (asked(q), new Promise(() => {}));
    fee('no');
    type(HELMET, 'GOOD', typed);
    expect(within(line(HELMET)).getByTestId('came-back-left').textContent).toBe(words.cameBack.tooMany.replace('{out}', '2'));
    reason();
    submit();
    expect(await problem()).toBe(words.returning.sayEach);
    expect(asked).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('two conditions together are held to what is out', () => {
    open(delivered, 'return');
    type(HELMET, 'GOOD', '2');
    const more = within(line(HELMET)).getByRole('button', { name: `One more: LS2 FF353 helmet · ${words.cameBack.condition.DAMAGED}` });
    expect((more as HTMLButtonElement).disabled).toBe(true);
    type(HELMET, 'DAMAGED', '1');
    expect(within(line(HELMET)).getByTestId('came-back-left').textContent).toBe(words.cameBack.tooMany.replace('{out}', '2'));
  });

  it('no fee with us (free, never paid, or given back before): it is not asked about', async () => {
    open({ ...delivered, returnable: stillOut({ feeEgp: null }) }, 'return');
    expect(within(pop()).queryByTestId('choice-giveFeeBack')).toBeNull();
    type(HELMET, 'GOOD', '2');
    expect(await total()).toBe('2,000.00 EGP');
  });

  it('InstaPay, still with the courier: every unit is answered for, and none can be left with the buyer', async () => {
    open({ status: 'SHIPPED', returnable: stillOut({ whole: true }) }, 'return');
    expect(plain(screen.getByTestId('money-effect'))).toContain(words.returning.whole);
    expect(within(line(GLOVES)).getAllByRole('radio')).toHaveLength(3);
    expect(within(line(GLOVES)).getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false);
    fee('no');
    type(HELMET, 'LOST', '2');
    submit();
    expect(await problem()).toBe(words.returning.sayEach);
    pick(line(GLOVES), 'LOST');
    expect(await total()).toBe('2,200.00 EGP');
  });

  it('every unit already came back by hand: it only closes the order, with nothing to send', async () => {
    open({ ...delivered, returnable: stillOut({ lines: [] }) }, 'return');
    expect(within(pop()).queryByTestId('came-back')).toBeNull();
    expect(plain(screen.getByTestId('money-effect'))).toBe(words.effect.returnedClosed);
    fee('no');
    expect(await total()).toBe('0.00 EGP');
    expect(within(pop()).queryByRole('checkbox')).toBeNull();
    reason();
    submit();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toEqual({ version: 7, reason: 'Cracked visor', lines: [], giveFeeBack: false, refundEgp: '0.00' });
  });

  it('the amount changed before the press: closed, said why, and the order read again', async () => {
    open(delivered, 'return');
    type(HELMET, 'GOOD', '1');
    fee('no');
    await total();
    fireEvent.click(within(pop()).getByRole('checkbox'));
    reason();
    answer = () => refusal('SHOP_REFUND_CHANGED', { order: 'SHOP-2026-00042', total: '900.00' });
    submit();
    expect(await screen.findByText(en.errors.SHOP_REFUND_CHANGED.replace('{order}', 'SHOP-2026-00042').replace('{total}', '900.00'))).toBeTruthy();
    expect(screen.queryByTestId('shop-return-dialog')).toBeNull();
  });

  it('the units came back by hand meanwhile: the question itself is refused, and the order read again', async () => {
    open(delivered, 'return');
    quote = () => refusal('RETURN_EXCEEDS_RETURNABLE', { wanted: '2', product: 'LS2', sold: '2', returned: '1', returnable: '1' });
    type(HELMET, 'GOOD', '2');
    fee('no');
    await waitFor(() => expect(screen.queryByTestId('shop-return-dialog')).toBeNull());
    expect(post).not.toHaveBeenCalled();
  });

  it('the amount could not be read: nothing can be recorded on a guess', async () => {
    open(delivered, 'return');
    quote = () => Promise.reject(new Error('offline'));
    type(HELMET, 'GOOD', '1');
    fee('no');
    await waitFor(() => expect(within(screen.getByTestId('return-amount')).getByRole('alert')).toBeTruthy());
    reason();
    submit();
    await problem();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('Refused at the door: what condition it came back in', () => {
  const refused = { paymentMethod: 'COD', status: 'SHIPPED', cashDueEgp: '2225.00', returnable: stillOut({ whole: true, feeEgp: null }) } as const;
  const answerFee = (value: string) => pick(within(pop()).getByTestId('choice-refusedFee'), value);
  const sent = async () => {
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    return post.mock.calls[0][1];
  };

  it('good unless said otherwise, and it is what is sent', async () => {
    open(refused, 'returned');
    answerFee('PAID');
    expect(box(HELMET, 'GOOD').value).toBe('2');
    reason();
    submit();
    expect(await sent()).toEqual({
      version: 7,
      reason: 'Cracked visor',
      fee: 'PAID',
      lines: [
        { saleItemId: HELMET, qty: 2, condition: 'GOOD' },
        { saleItemId: GLOVES, qty: 1, condition: 'GOOD' },
      ],
    });
  });

  it('faulty, or our mistake: nothing is assumed good, each unit has to be said', async () => {
    open(refused, 'returned');
    answerFee('NOT_OWED');
    expect(box(HELMET, 'GOOD').value).toBe('');
    expect(within(line(GLOVES)).getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false);
    reason();
    submit();
    expect(await problem()).toBe(words.cameBack.required);
    expect(post).not.toHaveBeenCalled();
    type(HELMET, 'GOOD', '1');
    type(HELMET, 'DAMAGED', '1');
    pick(line(GLOVES), 'GOOD');
    submit();
    expect(await sent()).toMatchObject({
      fee: 'NOT_OWED',
      lines: [
        { saleItemId: HELMET, qty: 1, condition: 'GOOD' },
        { saleItemId: HELMET, qty: 1, condition: 'DAMAGED' },
        { saleItemId: GLOVES, qty: 1, condition: 'GOOD' },
      ],
    });
  });

  it('what the partner said stays when the fee answer changes', () => {
    open(refused, 'returned');
    answerFee('PAID');
    type(HELMET, 'GOOD', '1');
    type(HELMET, 'DAMAGED', '1');
    answerFee('NOT_OWED');
    expect([box(HELMET, 'GOOD').value, box(HELMET, 'DAMAGED').value]).toEqual(['1', '1']);
  });

  it('the courier lost all of it: the fee is not asked for, and none is sent', async () => {
    open(refused, 'returned');
    answerFee('PAID');
    type(HELMET, 'GOOD', '');
    type(HELMET, 'LOST', '2');
    pick(line(GLOVES), 'LOST');
    expect(plain(within(pop()).getByTestId('money-effect'))).toMatch(/^No money is recorded\./);
    expect(within(pop()).getByText(words.refusedFee.lost)).toBeTruthy();
    reason();
    submit();
    expect(await sent()).not.toHaveProperty('fee');
  });
});

describe('what the order says afterwards', () => {
  const back: Partial<OfficeShopOrder> = {
    returnable: null,
    cameBack: { lines: [{ name: 'Gloves', nameAr: 'قفازات', qty: 1 }], sentBackEgp: '225.00', feeSentBack: true },
    returns: [
      {
        id: '66666666-6666-4666-8666-666666666666',
        reference: 'RET-2026-00009',
        at: '2026-12-27T10:00:00.000Z',
        lines: [{ name: 'Gloves', nameAr: 'قفازات', qty: 1, condition: 'DAMAGED' }],
        sentBackEgp: '200.00',
      },
    ],
  };
  const show = (over: Partial<OfficeShopOrder>, locale: 'en' | 'ar' = 'en') => {
    current = makeOrder({ paymentMethod: 'COD', ...over });
    render(
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
        <QueryClientProvider client={new QueryClient()}>
          <OnlineOrderDetail id={current.id} placeholder={current} onClose={() => {}} onShowPhone={() => {}} />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
  };

  it.each([
    ['REFUSED', words.returnedAs.REFUSED],
    ['LOST', words.returnedAs.LOST],
    ['RETURNED', en.codes.shopOrderStatus.RETURNED],
    [undefined, en.codes.shopOrderStatus.RETURNED],
  ] as const)('%s reads as what it was', (returnedAs, says) => {
    show({ status: 'RETURNED', returnedAs });
    expect(screen.getAllByTestId('shop-status')[0].textContent).toBe(says);
  });

  it.each(['en', 'ar'] as const)('part of it back (%s): still delivered, what came back, in what condition, and the money', (locale) => {
    const m = (locale === 'en' ? en : ar).onlineOrders;
    show(
      {
        ...back,
        status: 'DELIVERED',
        history: [
          { status: 'DELIVERED', at: '2026-12-26T10:00:00.000Z', by: 'Shady', note: null, money: null },
          { status: 'DELIVERED', at: '2026-12-27T10:00:00.000Z', by: 'Shady', note: 'Cracked', money: 'FEE_GIVEN_BACK', returnId: back.returns![0].id },
        ],
      },
      locale,
    );
    // Beside the status, and as a step of its own.
    expect(screen.getAllByTestId('part-returned')).toHaveLength(2);
    expect(plain(screen.getByTestId('sent-back'))).toContain('225.00');
    const row = plain(screen.getByTestId('came-back-return'));
    expect(row).toContain('RET-2026-00009');
    expect(row).toContain(m.cameBack.condition.DAMAGED);
    expect(row).toContain('200.00');
    expect(screen.getByTestId('history-money').textContent).toBe(m.detail.feeGivenBack);
  });

  it('nothing came back: none of it is there', () => {
    show({ status: 'DELIVERED', cameBack: null, returns: [] });
    expect(screen.queryByTestId('part-returned')).toBeNull();
    expect(screen.queryByTestId('came-back-list')).toBeNull();
    expect(screen.queryByTestId('sent-back')).toBeNull();
  });
});
