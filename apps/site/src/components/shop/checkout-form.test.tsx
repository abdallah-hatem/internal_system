import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { recentOrders } from '@/lib/recent-orders';
import { forgetDetails, rememberDetails, savedDetails } from '@/lib/saved-details';
import { clearShopSession, orderPhone } from '@/lib/session';
import { config, y30 } from '@/test/fixtures';
import { messages, push, renderIntl } from '@/test/render';
import { CheckoutForm } from './checkout-form';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, product: vi.fn(), placeOrder: vi.fn() } };
});

const ar = messages.ar;
const placed = { number: 'SF-10427', status: 'AWAITING_PAYMENT', paymentMethod: 'INSTAPAY', lines: [] } as never;

async function fillValid(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(ar.checkout.name, { exact: false }), 'أحمد مصطفى');
  await user.type(screen.getByLabelText(ar.checkout.phone, { exact: false }), '01012345678');
  await user.click(screen.getByRole('combobox', { name: ar.checkout.governorate }));
  await user.click(await screen.findByRole('option', { name: 'القاهرة' }));
  await user.type(screen.getByLabelText(ar.checkout.city, { exact: false }), 'مدينة نصر');
  await user.type(screen.getByLabelText(ar.checkout.address, { exact: false }), '12 شارع عباس العقاد');
}

const placeButton = () => screen.getByRole('button', { name: ar.checkout.place });

beforeEach(() => {
  vi.mocked(api.product).mockReset().mockResolvedValue(y30);
  vi.mocked(api.placeOrder).mockReset();
  push.mockReset();
  useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 1 }] });
});

describe('how long the delivery takes, once a governorate is chosen', () => {
  const at = (governorate: string) =>
    renderIntl(<CheckoutForm config={config} initial={{ name: 'Ahmed', phone: '01012345678', governorate, city: 'x', line: 'y' }} />, 'en');
  it.each([['CAI', '1 to 3 days'], ['ASN', '3 to 7 days']])('%s: %s', (governorate, days) => {
    at(governorate);
    expect(screen.getByText(new RegExp(days))).toBeInTheDocument();
  });
  it('promises nothing before one is chosen, or for one we do not deliver to', () => {
    at('');
    expect(screen.queryByText(/days after we confirm/)).toBeNull();
    at('MAT');
    expect(screen.queryByText(/days after we confirm/)).toBeNull();
  });
});

describe('checkout', () => {
  it('starts with saved details, respects edits, and sends the active session on checkout', async () => {
    const user = userEvent.setup();
    const initial = { email: 'shopper@privaterelay.appleid.com', name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street' };
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    renderIntl(<CheckoutForm config={config} initial={initial} sid="signed" />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    const name = screen.getByLabelText(ar.checkout.name, { exact: false });
    expect(name).toHaveValue('Ahmed');
    const email = screen.getByRole('textbox', { name: ar.checkout.email });
    expect(email).toBeRequired();
    expect(email).toHaveValue(initial.email);
    await user.clear(email);
    await user.click(placeButton());
    expect(email).toHaveFocus();
    expect(api.placeOrder).not.toHaveBeenCalled();
    await user.type(email, initial.email);
    await user.type(name, ' Ali');
    await user.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledWith(expect.objectContaining({
      buyer: expect.objectContaining({ name: 'Ahmed Ali', phone: initial.phone, email: initial.email }),
    }), 'signed'));
  });

  it('offers the last order’s pin again, and sends it only once confirmed', async () => {
    const user = userEvent.setup();
    const pin = { lat: 30.043432, lng: 31.235123 };
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    renderIntl(<CheckoutForm config={config} initialPin={pin} initial={{ name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street' }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await user.click(placeButton());
    expect(api.placeOrder).not.toHaveBeenCalled();
    const confirm = screen.getByRole('button', { name: ar.deliveryMap.confirm });
    expect(confirm).toHaveFocus();
    await user.click(confirm);
    await user.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledWith(expect.objectContaining({ address: expect.objectContaining({ pin }) })));
  });

  it('says why it does not go on when the pin is not confirmed, each time, until it is', async () => {
    const user = userEvent.setup();
    const pending = ar.deliveryMap.pending;
    const { container } = renderIntl(<CheckoutForm config={config} initialPin={{ lat: 30, lng: 31 }} initial={{ name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street' }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    const bar = container.querySelector('.checkout-action')!;
    const map = container.querySelector('.delivery-map')!;
    const said = () => screen.queryAllByRole('alert').filter((el) => bar.contains(el) && el.textContent === pending);
    // Not before they try: the pin was only just put there.
    expect(said()).toHaveLength(0);
    expect(map).not.toHaveAttribute('data-wrong');
    await user.click(placeButton());
    expect(said()).toHaveLength(1);
    expect(map).toHaveAttribute('data-wrong', 'true');
    const first = said()[0];
    await user.click(placeButton());
    // A new one, so a screen reader says it again.
    expect(said()).toHaveLength(1);
    expect(said()[0]).not.toBe(first);
    expect(api.placeOrder).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: ar.deliveryMap.confirm }));
    expect(said()).toHaveLength(0);
    expect(map).not.toHaveAttribute('data-wrong');
  });

  it('a pin taken off instead also takes the words away, and the order goes', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    const { container } = renderIntl(<CheckoutForm config={config} initialPin={{ lat: 30, lng: 31 }} initial={{ name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street' }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await user.click(placeButton());
    expect(container.querySelector('.checkout-action')).toHaveTextContent(ar.deliveryMap.pending);
    await user.click(screen.getByRole('button', { name: ar.deliveryMap.remove }));
    expect(container.querySelector('.checkout-action')).not.toHaveTextContent(ar.deliveryMap.pending);
    await user.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(1));
  });

  it('a removed saved pin is not sent', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    renderIntl(<CheckoutForm config={config} initialPin={{ lat: 30, lng: 31 }} initial={{ name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street' }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await user.click(screen.getByRole('button', { name: ar.deliveryMap.remove }));
    await user.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalled());
    expect(vi.mocked(api.placeOrder).mock.calls[0]![0].address.pin).toBeUndefined();
  });

  it('shows each broken rule beside its field and sends nothing', async () => {
    const user = userEvent.setup();
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await user.type(screen.getByLabelText(ar.checkout.name, { exact: false }), 'أ');
    await user.click(placeButton());
    expect(await screen.findByText(ar.field.nameShort)).toBeInTheDocument();
    expect(screen.getAllByText(ar.field.required).length).toBeGreaterThanOrEqual(3); // phone, city, address
    expect(screen.getByText(ar.field.governorate)).toBeInTheDocument();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it('a pasted +20 number is normalised in the field and sent as 01…', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await fillValid(user);
    const phone = screen.getByLabelText(ar.checkout.phone, { exact: false });
    await user.clear(phone);
    await user.click(phone);
    await user.paste('+20 111 234 5678');
    expect(phone).toHaveValue('01112345678');
    await user.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.placeOrder).mock.calls[0]![0].buyer.email).toBeUndefined();
    expect(vi.mocked(api.placeOrder).mock.calls[0]![0].buyer.phone).toBe('01112345678');
    await waitFor(() => expect(push).toHaveBeenCalledWith('/order/SF-10427'));
    expect(useCart.getState().lines).toEqual([]);
  });

  it('a double tap places one order, and a retry after a failure reuses the same idempotency key', async () => {
    const user = userEvent.setup();
    let release: (v: unknown) => void = () => undefined;
    vi.mocked(api.placeOrder)
      .mockRejectedValueOnce(new ApiError('NETWORK', 'offline', 0))
      .mockImplementationOnce(() => new Promise((r) => (release = r as never)));
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await fillValid(user);

    await user.click(placeButton());
    expect(await screen.findByText(ar.errors.NETWORK)).toBeInTheDocument();

    // Retry, tapped twice quickly while the request is out.
    const button = placeButton();
    await user.dblClick(button);
    await user.click(button);
    expect(api.placeOrder).toHaveBeenCalledTimes(2);
    const [first, second] = vi.mocked(api.placeOrder).mock.calls.map((c) => c[0].idempotencyKey);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toBe(first);
    await act(async () => release(placed));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/order/SF-10427'));
  });

  it('a key that answered to another phone is dropped, so the next tap is a new checkout', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(new ApiError('IDEMPOTENCY_KEY_REUSED', 'reused', 409)).mockResolvedValueOnce(placed);
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await fillValid(user);
    await user.click(placeButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.errors.IDEMPOTENCY_KEY_REUSED);
    await user.click(placeButton());
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(api.placeOrder).mock.calls.map((c) => c[0].idempotencyKey);
    expect(second).not.toBe(first);
  });

  it('two taps landing before the screen updates still send one order', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockImplementation(() => new Promise(() => undefined));
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await fillValid(user);
    const form = placeButton().closest('form')!;
    act(() => {
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(api.placeOrder).toHaveBeenCalledTimes(1);
  });

  // Statuses as the real API sends them: almost everything 400, a reused key 409. The site reads only the code.
  it.each([
    ['COD_LIMIT', 400, {}, ar.errors.COD_LIMIT],
    ['SHOP_CLOSED', 400, {}, ar.errors.SHOP_CLOSED],
    // The API names the product in English; the buyer reads the name in their cart.
    ['NOT_ENOUGH_STOCK', 400, { product: 'Y30 Headset' }, 'الكمية المتبقية من سماعة Y30 لا تكفي لهذا الطلب. قلّل الكمية أو أزل المنتج.'],
    // A product that does not exist is named by its id, which nobody should read.
    ['PRODUCT_UNAVAILABLE', 400, { product: '3f6a1e40-0000-4000-8000-000000000000' }, 'توقّف بيع هذا المنتج. أزله من السلة.'],
    ['SHOP_QTY_LIMIT', 400, { max: 10 }, 'الحد الأقصى 10 من المنتج الواحد في الطلب. قلّل الكمية.'],
    ['TOO_MANY_REQUESTS', 429, {}, ar.errors.TOO_MANY_REQUESTS],
    ['SOMETHING_NEW', 400, {}, ar.errors.GENERIC],
  ])('the refusal %s (HTTP %s) is told in the buyer’s words', async (code, status, params, text) => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValue(new ApiError(code, 'English from the API', status, params));
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await fillValid(user);
    await user.click(placeButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(push).not.toHaveBeenCalled();
  });

  it('cash on delivery is offered under the cap and disabled above it', async () => {
    useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 4 }] }); // 6,000 > 5,000 cap
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    const cod = screen.getByRole('radio', { name: new RegExp(ar.checkout.COD) });
    expect(cod).toBeDisabled();
    expect(screen.getByRole('radio', { name: new RegExp(ar.checkout.INSTAPAY) })).toBeChecked();
    expect(screen.getByText(/الدفع عند الاستلام متاح للطلبات حتى 5,000.00/)).toBeInTheDocument();
  });

  /** Owner 2026-12-26: refused at the door, the buyer pays the delivery. Said before they order, with its amount. */
  it('cash says who pays the delivery of a refused parcel; InstaPay, no governorate and a free delivery do not', async () => {
    const says = /تدفع للمندوب رسوم التوصيل/;
    const user = userEvent.setup();
    const initial = { name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'x', line: 'y' };
    const cod = () => user.click(screen.getByRole('radio', { name: new RegExp(ar.checkout.COD) }));
    const { unmount } = renderIntl(<CheckoutForm config={config} initial={initial} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    expect(screen.queryByText(says)).toBeNull();
    await cod();
    const fee = config.deliveryFees.find((f) => f.governorate === 'CAI')!.feeEgp;
    expect(screen.getByText(says)).toHaveTextContent(Number(fee).toFixed(2));
    unmount();
    for (const [over, at] of [
      [{}, { ...initial, governorate: '' }],
      [{ deliveryFees: config.deliveryFees.map((f) => ({ ...f, feeEgp: '0.00' })) }, initial],
    ] as const) {
      const shown = renderIntl(<CheckoutForm config={{ ...config, ...over }} initial={at} />);
      await screen.findAllByRole('link', { name: 'سماعة Y30' });
      await cod();
      expect(screen.queryByText(says)).toBeNull();
      shown.unmount();
    }
  });

  it('with no InstaPay set up, only cash on delivery is shown', async () => {
    renderIntl(<CheckoutForm config={{ ...config, instapay: null }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    expect(screen.queryByRole('radio', { name: new RegExp(ar.checkout.INSTAPAY) })).toBeNull();
    expect(screen.getByRole('radio', { name: new RegExp(ar.checkout.COD) })).toBeChecked();
  });

  /** Owner 2026-12-24, the phone audit: the whole form was there, and the reason was three screens down. */
  it.each([
    ['closed', { ordersOpen: false }, ar.checkout.closed],
    ['counting down to its opening', { ordersOpen: false, opensAt: '2026-12-31T22:00:00.000Z' }, ar.checkout.notOpenYet],
    ['past the end of its countdown', { ordersOpen: false, opensAt: '2020-01-01T00:00:00.000Z' }, ar.checkout.notOpenYet],
    ['with no way to pay', { instapay: null, codEnabled: false }, ar.checkout.noMethods],
    ['with no delivery fees', { deliveryFees: [] }, ar.performance.noFees],
  ])('a shop %s says so before anything else, with no form to fill and nothing to press', async (_why, over, says) => {
    renderIntl(<CheckoutForm config={{ ...config, ...over }} />);
    await screen.findByRole('link', { name: 'سماعة Y30' });
    const reason = screen.getByRole('alert');
    expect(reason).toHaveTextContent(says);
    expect(reason.compareDocumentPosition(screen.getByTestId('cart-line')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button', { name: ar.checkout.place })).toBeNull();
    expect(screen.queryByText(ar.checkout.holdHint.replace('{minutes}', '20'))).toBeNull();
    expect(screen.getByRole('link', { name: ar.cart.emptyCta })).toHaveAttribute('href', '/products');
    expect(screen.getByRole('link', { name: ar.footer.contact })).toHaveAttribute('href', expect.stringContaining('wa.me'));
  });

  it('a shop that closes while they check out keeps what they typed for when it opens', async () => {
    const user = userEvent.setup();
    const at = (ordersOpen: boolean) => <CheckoutForm config={{ ...config, ordersOpen }} />;
    const first = renderIntl(at(true));
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await fillValid(user);
    first.unmount();
    const closed = renderIntl(at(false));
    expect(await screen.findByText(ar.checkout.closed)).toBeInTheDocument();
    closed.unmount();
    renderIntl(at(true));
    expect(screen.getByLabelText(ar.checkout.name, { exact: false })).toHaveValue('أحمد مصطفى');
    expect(screen.getByRole('combobox', { name: ar.checkout.governorate })).toHaveTextContent('القاهرة');
  });

  it('free-text fields take their direction from what is typed, so Arabic on /en reads in order', async () => {
    renderIntl(<CheckoutForm config={config} />, 'en');
    for (const id of ['co-name', 'co-city', 'co-line', 'co-notes']) expect(document.getElementById(id), id).toHaveAttribute('dir', 'auto');
    for (const id of ['co-phone', 'co-email']) expect(document.getElementById(id), id).toHaveAttribute('dir', 'ltr');
  });

  it('the honeypot is out of reach: not in the tab order and hidden from assistive tech', async () => {
    renderIntl(<CheckoutForm config={config} />);
    const hp = document.getElementById('co-website')!;
    expect(hp).toHaveAttribute('tabindex', '-1');
    expect(hp.closest('[aria-hidden="true"]')).not.toBeNull();
  });
  it('gives InstaPay 20 minutes to send the transfer, and says nothing is held (owner 2026-12-17)', async () => {
    renderIntl(<CheckoutForm config={config} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    const hint = screen.getByText(/حوّل المبلغ خلال/);
    expect(hint.textContent).toContain('20 دقيقة');
    expect(hint.textContent).not.toMatch(/ساعة|محجوز|حجز/);
  });
});

/** §24, 2026-12-24: an order shown at 565 was placed at 765 without a word. */
describe('checkout: the total the buyer saw', () => {
  const filled = { name: 'أحمد مصطفى', phone: '01012345678', governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد' };
  const priceChanged = (subtotalEgp: string, deliveryFeeEgp: string, totalEgp: string) =>
    new ApiError('PRICE_CHANGED', 'English from the API', 400, { subtotalEgp, deliveryFeeEgp, totalEgp });
  const open = async (over: Partial<Parameters<typeof CheckoutForm>[0]> = {}) => {
    renderIntl(<CheckoutForm config={config} initial={filled} {...over} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
  };
  const agree = () => screen.getByRole('button', { name: ar.checkout.placeAgreed });
  const ready = async (button: () => HTMLElement) => waitFor(() => expect(button()).toBeEnabled());
  const sent = (n: number) => vi.mocked(api.placeOrder).mock.calls[n]![0];
  const total = () => document.querySelector('.sum .tot')!;

  it.each([[null, false], ['3000.00', true]])('a delivery that comes back as 0 is called free only where free delivery is on (from: %s)', async (freeDeliveryFromEgp, free) => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(priceChanged('3400.00', '0.00', '3400.00'));
    await open({ config: { ...config, freeDeliveryFromEgp } });
    await user.click(placeButton());
    await waitFor(() => expect(total()).toHaveTextContent('3,400.00'));
    expect(document.querySelectorAll('.sum .free').length > 0).toBe(free);
  });

  it('is sent with the order, delivery included', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    await open();
    await user.click(placeButton());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(sent(0).seenTotalEgp).toBe('1575.00');
  });

  it.each([
    ['up', '1700.00', '75.00', '1775.00', '1,775.00'],
    ['down', '1300.00', '75.00', '1375.00', '1,375.00'],
  ])('that went %s: the page shows the new figures and says what changed, and only a second press orders', async (_way, goods, fee, now, shown) => {
    const user = userEvent.setup();
    // The product still reads at the old price, as a cached answer would: the API's figures win.
    vi.mocked(api.placeOrder).mockRejectedValueOnce(priceChanged(goods, fee, now)).mockResolvedValueOnce(placed);
    await open();
    await user.click(placeButton());
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent(ar.errors.PRICE_CHANGED);
    expect(notice).toHaveTextContent(`الإجمالي: كان 1,575.00 ج.م، والآن ${shown} ج.م.`);
    expect(notice).toHaveTextContent('المنتجات: كانت 1,500.00 ج.م');
    // The fee did not move, so nothing is said of it.
    expect(notice).not.toHaveTextContent('التوصيل');
    await ready(agree);
    expect(total()).toHaveTextContent(shown);
    expect(push).not.toHaveBeenCalled();
    expect(useCart.getState().lines).toHaveLength(1);

    await user.click(agree());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/order/SF-10427'));
    expect(sent(1).seenTotalEgp).toBe(now);
    expect(sent(1).idempotencyKey).toBe(sent(0).idempotencyKey);
  });

  it('a delivery fee that changed is named, and it can change again before they agree', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder)
      .mockRejectedValueOnce(priceChanged('1500.00', '145.00', '1645.00'))
      .mockRejectedValueOnce(priceChanged('1500.00', '0.00', '1500.00'))
      .mockResolvedValueOnce(placed);
    await open();
    await user.click(placeButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('التوصيل: كان 75.00 ج.م، والآن 145.00 ج.م.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('المنتجات');
    await ready(agree);
    await user.click(agree());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('التوصيل: كان 145.00 ج.م، والآن 0.00 ج.م.'));
    await ready(agree);
    expect(total()).toHaveTextContent('1,500.00');
    await user.click(agree());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect([0, 1, 2].map((n) => sent(n).seenTotalEgp)).toEqual(['1575.00', '1645.00', '1500.00']);
  });

  it('changing the basket works the total out again, at today’s price', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(priceChanged('1200.00', '75.00', '1275.00')).mockResolvedValueOnce(placed);
    await open();
    vi.mocked(api.product).mockResolvedValue({ ...y30, priceEgp: '1200.00' });
    await user.click(placeButton());
    await ready(agree);
    await user.click(screen.getAllByRole('button', { name: ar.product.qtyMore })[0]!);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(total()).toHaveTextContent('2,475.00');
    await user.click(placeButton());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(sent(1).seenTotalEgp).toBe('2475.00');
  });

  it('a new total past the cash limit says that too, before they agree to pay by InstaPay', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(priceChanged('6000.00', '75.00', '6075.00')).mockResolvedValueOnce(placed);
    await open();
    await user.click(screen.getByRole('radio', { name: new RegExp(ar.checkout.COD) }));
    await user.click(placeButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.errors.COD_LIMIT);
    await ready(agree);
    expect(screen.getByRole('radio', { name: new RegExp(ar.checkout.COD) })).toBeDisabled();
    expect(api.placeOrder).toHaveBeenCalledTimes(1);
  });

  it('a refusal without its figures is still said, and asks nothing of a total it does not know', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(new ApiError('PRICE_CHANGED', 'x', 400, { totalEgp: 'soon' }));
    await open();
    await user.click(placeButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.errors.PRICE_CHANGED);
    await ready(placeButton);
    expect(total()).toHaveTextContent('1,575.00');
  });

  it('any other refusal after they agreed is the one shown, at the total they agreed to', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder)
      .mockRejectedValueOnce(priceChanged('1700.00', '75.00', '1775.00'))
      .mockRejectedValueOnce(new ApiError('NOT_ENOUGH_STOCK', 'x', 400, { product: 'Y30 Headset' }));
    await open();
    await user.click(placeButton());
    await ready(agree);
    await user.click(agree());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('الكمية المتبقية من سماعة Y30 لا تكفي'));
    expect(total()).toHaveTextContent('1,775.00');
  });
});

/** §24, 2026-12-24: paying means leaving the page, and a guest who closed it had lost the number. */
describe('checkout: the order is kept on the device', () => {
  const filled = { name: 'أحمد مصطفى', phone: '01012345678', governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد', email: 'rider@example.com' };
  const real = { ...(placed as object), number: 'SF-1234567' } as never;
  const place = async () => {
    renderIntl(<CheckoutForm config={config} initial={filled} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await userEvent.setup().click(placeButton());
  };

  it('its number and the guest’s details outlive the tab, for the next order (owner 2026-12-27)', async () => {
    vi.mocked(api.placeOrder).mockResolvedValue(real);
    await place();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/order/SF-1234567'));
    expect(recentOrders().map((o) => o.number)).toEqual(['SF-1234567']);
    const device = JSON.stringify({ ...localStorage });
    for (const mine of ['SF-1234567', filled.phone, filled.name, filled.line, filled.city, filled.email]) expect(device).toContain(mine);
    // Opening it does not ask for the phone again.
    sessionStorage.clear();
    expect(orderPhone('SF-1234567')).toBe(filled.phone);
  });

  it('a signed-in shopper’s details stay with the account, never on the device', async () => {
    vi.mocked(api.placeOrder).mockResolvedValue(real);
    renderIntl(<CheckoutForm config={config} initial={filled} sid="one" />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await userEvent.setup().click(placeButton());
    await waitFor(() => expect(push).toHaveBeenCalled());
    const device = JSON.stringify({ ...localStorage });
    expect(device).toContain('SF-1234567');
    for (const mine of [filled.phone, filled.name, filled.line, filled.city, filled.email]) expect(device).not.toContain(mine);
  });

  it('an order that was refused leaves no number', async () => {
    vi.mocked(api.placeOrder).mockRejectedValue(new ApiError('SHOP_CLOSED', 'x', 400));
    await place();
    await screen.findByRole('alert');
    expect(recentOrders()).toEqual([]);
    expect(savedDetails()).toBeNull();
  });

  it('storage with no room left does not make a placed order read as failed', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    try {
      vi.mocked(api.placeOrder).mockResolvedValue(real);
      await place();
      await waitFor(() => expect(push).toHaveBeenCalledWith('/order/SF-1234567'));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(useCart.getState().lines).toEqual([]);
      expect(api.placeOrder).toHaveBeenCalledTimes(1);
    } finally {
      full.mockRestore();
      clearShopSession();
    }
  });
});

/** Owner 2026-12-24: "no only english". The digits were dropped without a word. */
describe('checkout: the phone in Arabic digits', () => {
  const phone = () => document.querySelector<HTMLInputElement>('#co-phone')!;
  const note = ar.field.englishDigits;

  it.each([
    ['Arabic', '٠١٠١٢٣٤٥٦٧٨'],
    ['Persian', '۰۱۰۱۲۳۴۵۶۷۸'],
  ])('%s digits, typed or pasted, leave the field as it was and say why until it is written in English', async (_what, digits) => {
    const user = userEvent.setup();
    renderIntl(<CheckoutForm config={config} />);
    await user.type(phone(), '010');
    await user.type(phone(), digits[1]!);
    expect(phone()).toHaveValue('010');
    expect(phone()).toHaveAccessibleDescription(note);
    expect(phone()).toBeInvalid();
    await user.type(phone(), '1');
    expect(phone()).toHaveValue('0101');
    expect(screen.queryByText(note)).toBeNull();
    await user.clear(phone());
    await user.paste(digits);
    expect(phone()).toHaveValue('');
    expect(phone()).toHaveAccessibleDescription(note);
    await user.type(phone(), '01012345678');
    expect(phone()).toHaveValue('01012345678');
    expect(screen.queryByText(note)).toBeNull();
  });

  it('a good number already there still orders', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    renderIntl(<CheckoutForm config={config} initial={{ name: 'أحمد مصطفى', phone: '01012345678', governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد' }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    await user.click(phone());
    await user.paste('٠١٢');
    expect(phone()).toHaveAccessibleDescription(note);
    await user.click(placeButton());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(vi.mocked(api.placeOrder).mock.calls[0]![0].buyer.phone).toBe('01012345678');
  });
});

/** Owner 2026-12-24, the phone audit: Back, another page, the other language and a refresh emptied the checkout. */
describe('checkout: what was typed comes back', () => {
  const saved = { name: 'Saved Name', phone: '01000000000', governorate: 'GIZ', city: 'Dokki', line: '1 Saved Street', email: 'me@example.com' };
  const field = (name: string) => document.querySelector<HTMLInputElement>(`#co-${name}`)!;
  const open = async (props: Partial<Parameters<typeof CheckoutForm>[0]> = {}) => {
    const page = renderIntl(<CheckoutForm config={config} {...props} />, 'en');
    await screen.findAllByRole('link', { name: 'Y30 Headset' });
    return page;
  };

  it('for a guest: every field, how they pay and a confirmed pin; not the robots’ field, and nothing on the device', async () => {
    const user = userEvent.setup();
    const page = await open({ initialPin: { lat: 30, lng: 31 } });
    await user.type(field('name'), 'Ahmed Mostafa');
    await user.type(field('phone'), '01012345678');
    await user.type(field('city'), 'Nasr City');
    await user.type(field('line'), '12 Abbas');
    await user.type(field('notes'), 'Call first');
    await user.type(field('email'), 'a@b.co');
    await user.type(field('website'), 'http://spam');
    await user.click(screen.getByRole('radio', { name: /Cash on delivery/ }));
    await user.click(screen.getByRole('button', { name: 'Confirm pin' }));
    page.unmount();
    await open({ initialPin: { lat: 30, lng: 31 } });
    expect(Object.fromEntries(['name', 'phone', 'city', 'line', 'notes', 'email', 'website'].map((f) => [f, field(f).value]))).toEqual({
      name: 'Ahmed Mostafa', phone: '01012345678', city: 'Nasr City', line: '12 Abbas', notes: 'Call first', email: 'a@b.co', website: '',
    });
    expect(screen.getByRole('radio', { name: /Cash on delivery/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Confirm pin' })).toBeNull();
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Ahmed|01012345678|Abbas/);
  });

  it('over a shopper’s saved details, but only the fields they changed: the rest are read fresh', async () => {
    const user = userEvent.setup();
    const page = await open({ sid: 'one', initial: saved });
    await user.clear(field('city'));
    await user.type(field('city'), 'Haram');
    page.unmount();
    await open({ sid: 'one', initial: { ...saved, name: 'Newer Name' } });
    expect(field('city')).toHaveValue('Haram');
    expect(field('name')).toHaveValue('Newer Name');
  });

  it.each([['another shopper', 'two'], ['a guest', undefined]])('never to %s in the same tab, not even after the first one is back', async (_who, sid) => {
    const user = userEvent.setup();
    const first = await open({ sid: 'one' });
    await user.type(field('name'), 'Ahmed Mostafa');
    first.unmount();
    const other = await open({ sid });
    expect(field('name')).toHaveValue('');
    other.unmount();
    await open({ sid: 'one' });
    expect(field('name')).toHaveValue('');
  });

  it('a removed pin stays removed, and changing the governorate drops the one that was confirmed', async () => {
    const user = userEvent.setup();
    const pin = { lat: 30, lng: 31 };
    let page = await open({ sid: 'one', initial: saved, initialPin: pin });
    await user.click(screen.getByRole('button', { name: 'Remove pin' }));
    page.unmount();
    page = await open({ sid: 'one', initial: saved, initialPin: pin });
    expect(screen.queryByRole('button', { name: 'Remove pin' })).toBeNull();
    page.unmount();
    clearShopSession();
    page = await open({ sid: 'one', initial: saved, initialPin: pin });
    await user.click(screen.getByRole('button', { name: 'Confirm pin' }));
    await user.click(screen.getByRole('combobox', { name: 'Governorate' }));
    await user.click(await screen.findByRole('option', { name: 'Cairo' }));
    page.unmount();
    await open({ sid: 'one', initial: saved, initialPin: pin });
    expect(screen.queryByRole('button', { name: 'Remove pin' })).toBeNull();
  });

  it.each([['line', '9 Corniche'], ['city', 'Haram'], ['governorate', 'CAI']])('a pin confirmed over saved details is asked about again once those changed on another device (%s)', async (f, value) => {
    const user = userEvent.setup();
    const pin = { lat: 30, lng: 31 };
    let page = await open({ sid: 'one', initial: saved, initialPin: pin });
    await user.click(screen.getByRole('button', { name: 'Confirm pin' }));
    page.unmount();
    page = await open({ sid: 'one', initial: { ...saved, name: 'Newer Name' }, initialPin: pin });
    expect(screen.queryByRole('button', { name: 'Confirm pin' })).toBeNull();
    page.unmount();
    await open({ sid: 'one', initial: { ...saved, [f]: value }, initialPin: pin });
    expect(screen.getByRole('button', { name: 'Confirm pin' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it('not once the order is placed; still there when it was refused', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(new ApiError('NETWORK', 'offline', 0)).mockResolvedValueOnce(placed);
    const good = { name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street' };
    let page = await open({ initial: good });
    await user.type(field('notes'), 'Call first');
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    await screen.findByText(messages.en.errors.NETWORK);
    page.unmount();
    page = await open({ initial: good });
    expect(field('notes')).toHaveValue('Call first');
    expect(api.placeOrder).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    page.unmount();
    // The device remembers what was ordered with; the tab's half-typed form is gone.
    forgetDetails();
    useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 1 }] });
    await open({ initial: good });
    expect(field('notes')).toHaveValue('');
  });

  it('a refusal says no more once the buyer changed what it was about', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValue(new ApiError('NOT_ENOUGH_STOCK', 'x', 400, { product: 'Y30 Headset' }));
    await open({ initial: { name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street' } });
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/isn't enough of Y30/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled());
    await user.click(screen.getAllByRole('button', { name: messages.en.product.qtyMore })[0]!);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('checkout on a phone, layout A (owner 2026-12-24)', () => {
  const saved = { name: 'Ahmed', phone: '01012345678', governorate: 'CAI', city: 'Nasr City', line: '12 Main Street', email: 'me@example.com' };

  it('the products are open from the start, with their total, and stay folded once folded', async () => {
    const user = userEvent.setup();
    const { container } = renderIntl(<CheckoutForm config={config} initial={saved} />, 'en');
    const card = container.querySelector<HTMLElement>('.checkout-cart')!;
    // While the prices are on their way the total has its place already: nothing under it may jump.
    expect(card.querySelector('.tot .placeholder')).toBeInTheDocument();
    expect(card).not.toHaveTextContent('0.00');
    expect(await within(card).findByRole('link', { name: 'Y30 Headset' })).toBeInTheDocument();
    expect(card.querySelector('.tot .placeholder')).toBeNull();
    const line = card.querySelector('button')!;
    expect(line).toHaveAttribute('aria-expanded', 'true');
    await user.click(line);
    expect(line).toHaveAttribute('aria-expanded', 'false');
    await user.type(screen.getByRole('textbox', { name: /City/ }), ' 2');
    expect(within(card).queryByRole('link', { name: 'Y30 Headset' })).toBeNull();
  });

  it('prices that could not be read are no amount, not 0.00', async () => {
    vi.mocked(api.product).mockRejectedValue(new ApiError('NETWORK', 'offline', 0));
    const { container } = renderIntl(<CheckoutForm config={config} />, 'en');
    await screen.findByRole('button', { name: messages.en.cart.loadFailed });
    expect(container.querySelector('.checkout-cart')).toHaveTextContent('1 product');
    expect(container.querySelector('.checkout-cart')).not.toHaveTextContent('0.00');
    expect(container.querySelector('.checkout-action')).not.toHaveTextContent('0.00');
  });

  it('a signed-in shopper’s e-mail is one line with its value, and never hides one that is missing or wrong', async () => {
    const user = userEvent.setup();
    const line = () => screen.queryByRole('button', { name: /Email for order updates/ });
    const page = renderIntl(<CheckoutForm config={config} sid="one" initial={saved} />, 'en');
    expect(line()).toHaveTextContent('me@example.com');
    await user.click(line()!);
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveFocus();
    expect(line()).toBeNull();
    page.unmount();
    const none = renderIntl(<CheckoutForm config={config} sid="two" initial={{ ...saved, email: '' }} />, 'en');
    expect(line()).toBeNull();
    none.unmount();
    renderIntl(<CheckoutForm config={config} sid="three" initial={{ ...saved, email: 'not an e-mail' }} />, 'en');
    await screen.findAllByRole('link', { name: 'Y30 Headset' });
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    expect(line()).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveFocus();
    expect(api.placeOrder).not.toHaveBeenCalled();
  });
});

/** Owner 2026-12-27: "why dont we save the address and info as well". */
describe('checkout: a guest who ordered here before', () => {
  const buyer = { name: 'Ahmed Mostafa', phone: '01012345678', email: 'a@b.co' };
  const address = { governorate: 'CAI' as const, city: 'Nasr City', line: '12 Abbas Street', notes: 'Call first' };
  const field = (name: string) => document.querySelector<HTMLInputElement>(`#co-${name}`)!;
  const open = async (props: Partial<Parameters<typeof CheckoutForm>[0]> = {}) => {
    const page = renderIntl(<CheckoutForm config={config} {...props} />, 'en');
    await screen.findAllByRole('link', { name: 'Y30 Headset' });
    return page;
  };
  const forget = () => screen.queryByRole('button', { name: messages.en.checkout.forgetSaved });

  it('finds everything filled in, is told why, and orders at once', async () => {
    rememberDetails(buyer, address);
    vi.mocked(api.placeOrder).mockResolvedValue(placed);
    await open();
    expect(['name', 'phone', 'city', 'line', 'notes', 'email'].map((f) => field(f).value)).toEqual(['Ahmed Mostafa', '01012345678', 'Nasr City', '12 Abbas Street', 'Call first', 'a@b.co']);
    expect(screen.getByTestId('saved-details')).toHaveTextContent(messages.en.checkout.savedHere);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(vi.mocked(api.placeOrder).mock.calls[0]![0]).toMatchObject({ buyer, address });
  });

  it('what they type now wins over what was kept, and a field they emptied stays empty', async () => {
    rememberDetails(buyer, address);
    const user = userEvent.setup();
    const page = await open();
    await user.clear(field('city'));
    await user.type(field('city'), 'Haram');
    await user.clear(field('notes'));
    page.unmount();
    await open();
    expect(field('city')).toHaveValue('Haram');
    expect(field('notes')).toHaveValue('');
    expect(field('name')).toHaveValue('Ahmed Mostafa');
  });

  it('Forget empties the form and the device, and an order placed after it is remembered afresh', async () => {
    rememberDetails(buyer, address);
    const user = userEvent.setup();
    const page = await open();
    await user.type(field('city'), ' 2');
    await user.click(forget()!);
    for (const f of ['name', 'phone', 'city', 'line', 'notes', 'email']) expect(field(f)).toHaveValue('');
    expect(forget()).toBeNull();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/Ahmed|01012345678|Abbas|Nasr/);
    page.unmount();
    await open();
    expect(field('name')).toHaveValue('');
  });

  it('the last pin is asked about before it is sent, and is gone once the address changes', async () => {
    rememberDetails(buyer, { ...address, pin: { lat: 30.05, lng: 31.3 } });
    const user = userEvent.setup();
    const page = await open();
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    expect(api.placeOrder).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm pin' }));
    page.unmount();
    // They confirmed it over that address; another order from here put a different one on the device.
    rememberDetails(buyer, { ...address, line: '9 Corniche', pin: { lat: 30.05, lng: 31.3 } });
    await open();
    expect(screen.getByRole('button', { name: 'Confirm pin' })).toBeInTheDocument();
  });

  it('never fills in a signed-in shopper’s form', async () => {
    rememberDetails(buyer, address);
    await open({ sid: 'one', initial: { name: 'Mona' } });
    expect(field('name')).toHaveValue('Mona');
    expect(field('phone')).toHaveValue('');
    expect(forget()).toBeNull();
  });

  it('a governorate we stopped delivering to is said, not sent', async () => {
    rememberDetails(buyer, address);
    await open({ config: { ...config, deliveryFees: config.deliveryFees.filter((f) => f.governorate !== 'CAI') } });
    expect(screen.getAllByText(messages.en.field.governorate).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Place order' })).toBeDisabled();
  });
});

/** §24, 2026-12-27: what this phone did before. The buyer is told what to do, never why. */
describe('checkout: refused for the phone it is from', () => {
  const filled = { name: 'أحمد مصطفى', phone: '01012345678', governorate: 'CAI', city: 'مدينة نصر', line: '12 شارع عباس العقاد' };
  const open = async (locale: 'ar' | 'en' = 'ar') => {
    renderIntl(<CheckoutForm config={config} initial={filled} />, locale);
    await screen.findAllByRole('link', { name: locale === 'ar' ? 'سماعة Y30' : /Y30/ });
  };
  // By value: refused, cash names InstaPay too.
  const pay = (m: 'COD' | 'INSTAPAY') => screen.getAllByRole('radio').find((r) => (r as HTMLInputElement).value === m)!;
  // Its own alert, by the button: the phone's own error is another.
  const notice = () => document.getElementById('co-api-error');
  const sent = (n: number) => vi.mocked(api.placeOrder).mock.calls[n]![0];
  const noCash = () => new ApiError('COD_NOT_FOR_THIS_ORDER', 'English from the API', 400, {});
  const tooMany = () => new ApiError('SHOP_TOO_MANY_WAITING', 'English from the API', 400, { max: 3 });

  it('no cash for this order: said beside the ways to pay, InstaPay is picked, and the next press orders with it', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(noCash()).mockResolvedValueOnce(placed);
    await open();
    await user.click(pay('COD'));
    await user.click(placeButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(ar.errors.COD_NOT_FOR_THIS_ORDER);
    expect(pay('COD')).toBeDisabled();
    expect(pay('COD').closest('label')).toHaveTextContent(ar.errors.COD_NOT_FOR_THIS_ORDER);
    expect(pay('INSTAPAY')).toBeChecked();
    // Nothing ordered by itself.
    expect(api.placeOrder).toHaveBeenCalledTimes(1);
    await user.click(placeButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/order/SF-10427'));
    expect([sent(0).paymentMethod, sent(1).paymentMethod]).toEqual(['COD', 'INSTAPAY']);
  });

  it('it is about that order from that phone: a word in the address leaves it, another phone or basket may try', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(noCash());
    await open();
    await user.click(pay('COD'));
    await user.click(placeButton());
    await waitFor(() => expect(pay('COD')).toBeDisabled());
    await user.type(screen.getByLabelText(ar.checkout.address, { exact: false }), ' الدور 3');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(pay('COD')).toBeDisabled();
    await user.type(screen.getByLabelText(ar.checkout.phone, { exact: false }), '{Backspace}9');
    expect(pay('COD')).toBeEnabled();
    await user.type(screen.getByLabelText(ar.checkout.phone, { exact: false }), '{Backspace}8');
    expect(pay('COD')).toBeDisabled();
    await user.click(screen.getAllByRole('button', { name: ar.product.qtyMore })[0]!);
    expect(pay('COD')).toBeEnabled();
  });

  it.each(['ar', 'en'] as const)('neither says why (%s)', (locale) => {
    const words = messages[locale];
    for (const said of [words.errors.COD_NOT_FOR_THIS_ORDER, words.errors.SHOP_TOO_MANY_WAITING, words.field.tooManyWaiting]) {
      expect(said).not.toMatch(/refus|return|before|رفض|مرتجع|سابق|من قبل/i);
    }
  });

  it('too many waiting: said beside the phone too, with the way to their orders and to us', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(tooMany()).mockResolvedValueOnce(placed);
    await open('en');
    const { en } = messages;
    const place = () => screen.getByRole('button', { name: en.checkout.place });
    await user.click(place());
    await waitFor(() => expect(notice()).toHaveTextContent('This phone number already has 3 orders waiting.'));
    const phone = screen.getByLabelText(en.checkout.phone, { exact: false });
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(en.field.tooManyWaiting)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: en.checkout.waitingSee })).toHaveAttribute('href', '/track');
    expect(screen.getByRole('link', { name: en.footer.contact })).toHaveAttribute('href', expect.stringContaining('wa.me'));
    // How they pay was not the trouble.
    expect(pay('COD')).toBeEnabled();

    // They paid for one meanwhile: the same press again, and the same checkout, not a second one.
    await user.click(place());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(sent(1).idempotencyKey).toBe(sent(0).idempotencyKey);
  });

  it('too many waiting is taken back as soon as the number changes', async () => {
    const user = userEvent.setup();
    vi.mocked(api.placeOrder).mockRejectedValueOnce(tooMany());
    await open();
    await user.click(placeButton());
    await waitFor(() => expect(notice()).not.toBeNull());
    const phone = screen.getByLabelText(ar.checkout.phone, { exact: false });
    await user.type(phone, '{Backspace}9');
    expect(phone).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
