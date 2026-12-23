import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import { useCart } from '@/lib/cart';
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

  it('with no InstaPay set up, only cash on delivery is shown', async () => {
    renderIntl(<CheckoutForm config={{ ...config, instapay: null }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    expect(screen.queryByRole('radio', { name: new RegExp(ar.checkout.INSTAPAY) })).toBeNull();
    expect(screen.getByRole('radio', { name: new RegExp(ar.checkout.COD) })).toBeChecked();
  });

  it('with orders closed, Place order is disabled and says why', async () => {
    renderIntl(<CheckoutForm config={{ ...config, ordersOpen: false }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    expect(placeButton()).toBeDisabled();
    expect(screen.getByText(ar.checkout.closed)).toBeInTheDocument();
  });

  it('with orders closed, no hint about paying or our call: there is no order to pay for', async () => {
    const user = userEvent.setup();
    renderIntl(<CheckoutForm config={{ ...config, ordersOpen: false }} />);
    await screen.findAllByRole('link', { name: 'سماعة Y30' });
    const holdHint = ar.checkout.holdHint.replace('{minutes}', '20');
    expect(screen.queryByText(holdHint)).toBeNull();
    await user.click(screen.getByRole('radio', { name: new RegExp(ar.checkout.COD) }));
    expect(screen.queryByText(ar.checkout.holdHintCod)).toBeNull();
    expect(screen.getByText(ar.checkout.estimate)).toBeInTheDocument();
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
