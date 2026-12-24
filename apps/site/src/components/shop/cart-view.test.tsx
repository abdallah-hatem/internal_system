import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NoticeToast } from '@/components/shop/notice-toast';
import { ApiError, api } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { rememberOrder } from '@/lib/recent-orders';
import type { ShopProduct } from '@sf/shared';
import { config, q58, screws, y30 } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { CartView } from './cart-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, product: vi.fn() } };
});

const { ar, en } = messages;

beforeEach(() => {
  vi.mocked(api.product).mockReset();
});

describe('cart page', () => {
  it('reads today’s price from the API, never the stored one', async () => {
    vi.mocked(api.product).mockResolvedValue({ ...y30, priceEgp: '1600.00' });
    useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 2 }] });
    renderIntl(<CartView config={config} />);
    await screen.findByRole('link', { name: 'سماعة Y30' });
    expect(screen.getAllByText('3,200.00').length).toBeGreaterThan(0);
  });

  it('drops a product that vanished and says so', async () => {
    vi.mocked(api.product).mockImplementation(async (slug) => {
      if (slug === q58.slug) throw new ApiError('NOT_FOUND', 'Product not found', 404, { entity: 'product' });
      return screws;
    });
    useCart.setState({
      lines: [
        { productId: q58.id, slug: q58.slug, qty: 1 },
        { productId: screws.id, slug: screws.slug, qty: 1 },
      ],
    });
    renderIntl(
      <>
        <CartView config={config} />
        <NoticeToast />
      </>,
    );
    await waitFor(() => expect(useCart.getState().lines.map((l) => l.productId)).toEqual([screws.id]));
    expect(await screen.findByText(/أزلنا من سلتك منتجًا لم يعد متاحًا للبيع/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'سماعة Q58 Max' })).toBeNull();
  });

  it('a product sold out since it was added blocks checkout until it is removed', async () => {
    const user = userEvent.setup();
    vi.mocked(api.product).mockImplementation(async (slug) => (slug === y30.slug ? { ...y30, stockBand: 'OUT_OF_STOCK' } : screws));
    useCart.setState({
      lines: [
        { productId: y30.id, slug: y30.slug, qty: 1 },
        { productId: screws.id, slug: screws.slug, qty: 1 },
      ],
    });
    renderIntl(<CartView config={config} />);
    await screen.findByText(ar.cart.outOfStockLine);
    expect(screen.queryByRole('link', { name: ar.cart.continue })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'إزالة سماعة Y30' }));
    expect(await screen.findByRole('link', { name: ar.cart.continue })).toBeInTheDocument();
  });

  it('a cart emptied in another tab while its prices are read again says it is empty, not loading for ever', async () => {
    const user = userEvent.setup();
    vi.mocked(api.product).mockRejectedValue(new Error('offline'));
    useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 1 }] });
    renderIntl(<CartView config={config} />);
    vi.mocked(api.product).mockReturnValue(new Promise(() => {}));
    await user.click(await screen.findByRole('button', { name: ar.common.retry }));
    act(() => { useCart.setState({ lines: [] }); });
    expect(await screen.findByText(ar.cart.empty)).toBeInTheDocument();
  });

  it('an empty cart offers the last order placed here, and only the shop when there is none', async () => {
    useCart.setState({ lines: [] });
    const { unmount } = renderIntl(<CartView config={config} />);
    expect((await screen.findAllByRole('link')).map((l) => l.getAttribute('href'))).toEqual(['/products']);
    unmount();
    rememberOrder('SF-1000001');
    rememberOrder('SF-1000002');
    renderIntl(<CartView config={config} />);
    expect((await screen.findAllByRole('link')).map((l) => l.getAttribute('href'))).toEqual(['/products', '/order/SF-1000002']);
  });

  it('a cart with something in it does not', async () => {
    rememberOrder('SF-1000001');
    vi.mocked(api.product).mockResolvedValue(y30);
    useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 1 }] });
    renderIntl(<CartView config={config} />);
    await screen.findByRole('link', { name: 'سماعة Y30' });
    expect(screen.queryByTestId('recent-orders')).toBeNull();
  });

  it('the quantity stepper stops at 10', async () => {
    const user = userEvent.setup();
    vi.mocked(api.product).mockResolvedValue(y30);
    useCart.setState({ lines: [{ productId: y30.id, slug: y30.slug, qty: 9 }] });
    renderIntl(<CartView config={config} />);
    const more = await screen.findByRole('button', { name: ar.product.qtyMore });
    await user.click(more);
    expect(useCart.getState().lines[0]!.qty).toBe(10);
    expect(more).toBeDisabled();
    await user.click(more);
    expect(useCart.getState().lines[0]!.qty).toBe(10);
  });

  const shelf = (...list: ShopProduct[]) => vi.mocked(api.product).mockImplementation(async (slug) => list.find((p) => p.slug === slug)!);
  const put = (...list: [ShopProduct, number][]) => useCart.setState({ lines: list.map(([p, qty]) => ({ productId: p.id, slug: p.slug, qty })) });
  const names = () => screen.queryAllByTestId('cart-line').map((l) => within(l).getByRole('heading').textContent);
  const removeOne = (p: ShopProduct) => screen.getByRole('button', { name: `Remove ${p.name}` });
  const undo = () => screen.getByRole('button', { name: en.cart.undo });
  const both = <><CartView config={config} /><NoticeToast /></>;

  it('a sold-out product: the button says what to do, and pressing it goes to the first one', async () => {
    const user = userEvent.setup();
    const seen = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    shelf(q58, { ...y30, stockBand: 'OUT_OF_STOCK' }, { ...screws, stockBand: 'OUT_OF_STOCK' });
    put([q58, 1], [y30, 1], [screws, 1]);
    renderIntl(<CartView config={config} />, 'en');
    const go = await screen.findByRole('button', { name: 'Remove the sold-out items' });
    expect(go).toBeEnabled();
    await user.click(go);
    expect(seen.mock.contexts).toEqual([screen.getAllByTestId('cart-line')[1]]);
    expect(removeOne(y30)).toHaveFocus();
    await user.click(removeOne(y30));
    await user.click(screen.getByRole('button', { name: 'Remove the sold-out item' }));
    expect(removeOne(screws)).toHaveFocus();
    await user.click(removeOne(screws));
    expect(screen.getByRole('link', { name: en.cart.continue })).toHaveAttribute('href', '/checkout');
    seen.mockRestore();
  });

  it('removing one line leaves the rest, their prices and the button as they are, and asks for nothing', async () => {
    const user = userEvent.setup();
    shelf(q58, y30, screws);
    put([q58, 1], [y30, 2], [screws, 1]);
    renderIntl(<CartView config={config} />, 'en');
    const kept = await screen.findByText('650.00');
    vi.mocked(api.product).mockClear();
    vi.mocked(api.product).mockReturnValue(new Promise(() => {}));
    await user.click(removeOne(y30));
    expect(names()).toEqual([q58.name, screws.name]);
    expect(kept).toBeInTheDocument();
    expect(screen.getByRole('link', { name: en.cart.continue })).toBeInTheDocument();
    expect(screen.getAllByText('4,050.00').length).toBeGreaterThan(0);
    expect(api.product).not.toHaveBeenCalled();
  });

  it('Undo puts the line back at its place with its quantity', async () => {
    const user = userEvent.setup();
    shelf(q58, y30, screws);
    put([q58, 1], [y30, 2], [screws, 1]);
    renderIntl(both, 'en');
    await screen.findByText('650.00');
    await user.click(removeOne(y30));
    expect(screen.getByText(`${y30.name} was removed.`)).toBeInTheDocument();
    await user.click(undo());
    expect(names()).toEqual([q58.name, y30.name, screws.name]);
    expect(within(screen.getAllByTestId('cart-line')[1]!).getByText('3,000.00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.cart.undo })).toBeNull();
  });

  it('Undo brings back the only line after the cart went empty', async () => {
    const user = userEvent.setup();
    shelf(y30);
    put([y30, 4]);
    renderIntl(both, 'en');
    await screen.findByText('6,000.00', { selector: '.line *' });
    await user.click(removeOne(y30));
    expect(screen.getByText(en.cart.empty)).toBeInTheDocument();
    await user.click(undo());
    expect(names()).toEqual([y30.name]);
    expect(useCart.getState().lines[0]!.qty).toBe(4);
  });

  it('two removed quickly: Undo names the last one and brings back that one only', async () => {
    const user = userEvent.setup();
    shelf(q58, y30, screws);
    put([q58, 1], [y30, 2], [screws, 1]);
    renderIntl(both, 'en');
    await screen.findByText('650.00');
    await user.click(removeOne(q58));
    await user.click(removeOne(y30));
    expect(screen.getByText(`${y30.name} was removed.`)).toBeInTheDocument();
    await user.click(undo());
    expect(names()).toEqual([y30.name, screws.name]);
    await user.click(removeOne(screws));
    await user.click(undo());
    expect(names()).toEqual([y30.name, screws.name]);
  });

  it('a product that sold out while it was out of the cart comes back as sold out', async () => {
    const user = userEvent.setup();
    shelf(q58, y30);
    put([q58, 1], [y30, 1]);
    renderIntl(both, 'en');
    await screen.findByText('1,500.00');
    await user.click(removeOne(y30));
    shelf(q58, { ...y30, stockBand: 'OUT_OF_STOCK' });
    await user.click(undo());
    expect(names()).toEqual([q58.name, y30.name]);
    expect(await screen.findByRole('button', { name: 'Remove the sold-out item' })).toBeInTheDocument();
  });

  it('one that is no longer sold at all leaves again, and the buyer is told', async () => {
    const user = userEvent.setup();
    shelf(q58, y30);
    put([q58, 1], [y30, 1]);
    renderIntl(both, 'en');
    await screen.findByText('1,500.00');
    await user.click(removeOne(y30));
    vi.mocked(api.product).mockRejectedValue(new ApiError('NOT_FOUND', 'Product not found', 404, { entity: 'product' }));
    await user.click(undo());
    expect(await screen.findByText(/no longer sold/)).toBeInTheDocument();
    expect(names()).toEqual([q58.name]);
  });

  it('no connection when a line comes back: it stays, at the price already read', async () => {
    const user = userEvent.setup();
    shelf(q58, y30);
    put([q58, 1], [y30, 1]);
    renderIntl(both, 'en');
    await screen.findByText('1,500.00');
    await user.click(removeOne(y30));
    vi.mocked(api.product).mockRejectedValue(new Error('offline'));
    await user.click(undo());
    await act(async () => { await Promise.resolve(); });
    expect(names()).toEqual([q58.name, y30.name]);
    expect(screen.queryByText(en.cart.loadFailed)).toBeNull();
  });

  it('a quantity changed while the prices are on their way is the one priced', async () => {
    let answer: (p: ShopProduct) => void = () => {};
    vi.mocked(api.product).mockReturnValue(new Promise((ok) => { answer = ok; }));
    put([y30, 1]);
    renderIntl(<CartView config={config} />, 'en');
    act(() => useCart.getState().setQty(y30.id, 3));
    await act(async () => answer(y30));
    expect(await screen.findByText('4,500.00', { selector: '.line *' })).toBeInTheDocument();
    expect(api.product).toHaveBeenCalledTimes(1);
  });

  it('a failed load can be tried again', async () => {
    const user = userEvent.setup();
    vi.mocked(api.product).mockRejectedValue(new Error('offline'));
    put([y30, 1]);
    const { container } = renderIntl(<CartView config={config} />, 'en');
    await screen.findByText(en.cart.loadFailed);
    shelf(y30);
    await user.click(container.querySelector('.notice .copy')!);
    expect(await screen.findByRole('link', { name: y30.name })).toBeInTheDocument();
  });

  it('counts pieces, as the number on the cart does, and has the total beside the button', async () => {
    shelf(q58, y30);
    put([q58, 3], [y30, 2]);
    const { container } = renderIntl(<CartView config={config} />, 'en');
    await screen.findByRole('link', { name: y30.name });
    expect(container.querySelector('.card-h')).toHaveTextContent('In the cart (5 pieces)');
    expect(container.querySelector('.cart-action')).toHaveTextContent('13,200.00');
  });
});
