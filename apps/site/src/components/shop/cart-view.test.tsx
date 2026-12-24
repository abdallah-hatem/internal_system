import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NoticeToast } from '@/components/shop/notice-toast';
import { ApiError, api } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { rememberOrder } from '@/lib/recent-orders';
import { config, q58, screws, y30 } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { CartView } from './cart-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, product: vi.fn() } };
});

const ar = messages.ar;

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
    expect(screen.getByRole('button', { name: ar.cart.continue })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'إزالة سماعة Y30' }));
    expect(await screen.findByRole('link', { name: ar.cart.continue })).toBeInTheDocument();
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
});
