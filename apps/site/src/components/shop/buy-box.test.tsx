import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCart } from '@/lib/cart';
import { messages, push, renderIntl } from '@/test/render';
import { BuyBox } from './buy-box';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

const ar = messages.ar;
const product = { id: 'p-1', slug: 'hard-waist-bag' };

beforeEach(() => {
  useCart.setState({ lines: [] });
  push.mockReset();
});

describe('product page buy box', () => {
  it('allows quantity changes in a preview without shopping or navigating', async () => {
    const user = userEvent.setup();
    renderIntl(<BuyBox product={product} soldOut={false} preview />);
    await user.click(screen.getByRole('button', { name: ar.product.qtyMore }));
    await user.click(screen.getByRole('button', { name: ar.common.addToCart }));
    await user.click(screen.getByRole('button', { name: ar.common.buyNow }));
    expect(useCart.getState().lines).toEqual([]);
    expect(push).not.toHaveBeenCalled();
  });

  it('sold out: nothing offers to buy — no quantity, no Buy now, no per-order limit, and the one button is disabled', async () => {
    const user = userEvent.setup();
    renderIntl(<BuyBox product={product} soldOut />);
    expect(screen.queryByRole('group', { name: ar.product.qty })).toBeNull();
    expect(screen.queryByRole('button', { name: ar.product.qtyMore })).toBeNull();
    expect(screen.queryByRole('button', { name: ar.common.buyNow })).toBeNull();
    expect(screen.queryByText(ar.product.maxNote.replace('{max}', '10'))).toBeNull();
    const only = screen.getByRole('button', { name: ar.common.soldOut });
    expect(only).toBeDisabled();
    await user.click(only);
    expect(useCart.getState().lines).toEqual([]);
    expect(push).not.toHaveBeenCalled();
  });

  it('in stock: quantity, Add to cart and Buy now are all there, and the quantity is what goes in the cart', async () => {
    const user = userEvent.setup();
    renderIntl(<BuyBox product={product} soldOut={false} />);
    const qty = screen.getByRole('group', { name: ar.product.qty });
    await user.click(within(qty).getByRole('button', { name: ar.product.qtyMore }));
    await user.click(screen.getByRole('button', { name: ar.common.buyNow }));
    expect(useCart.getState().lines).toEqual([expect.objectContaining({ productId: 'p-1', qty: 2 })]);
    expect(push).toHaveBeenCalledWith('/checkout');
  });

  it('the stepper reads − n + in reading order: less first, more last', () => {
    renderIntl(<BuyBox product={product} soldOut={false} />);
    const buttons = within(screen.getByRole('group', { name: ar.product.qty })).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([ar.product.qtyLess, ar.product.qtyMore]);
  });
});
