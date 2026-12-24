import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCart } from '@/lib/cart';
import { useNotice } from '@/lib/notice';
import { messages, renderIntl } from '@/test/render';
import { AddToCartButton } from './add-to-cart';
import { NoticeToast } from './notice-toast';

const { en } = messages;
const product = { id: 'p-1', slug: 'y30' };
const hold = (qty: number) => useCart.setState({ lines: qty ? [{ productId: 'p-1', slug: 'y30', qty }] : [] });
const both = (variant: 'card' | 'page', qty = 1) => <><AddToCartButton product={product} soldOut={false} variant={variant} qty={qty} /><NoticeToast /></>;

beforeEach(() => {
  vi.useFakeTimers();
  useNotice.setState({ notice: null });
});
afterEach(() => vi.useRealTimers());

describe('Add to cart at the most one order may hold', () => {
  it.each(['card', 'page'] as const)('nothing went in: no green "Added" on the %s button, only the reason', (variant) => {
    hold(10);
    renderIntl(both(variant), 'en');
    const button = screen.getByRole('button');
    const words = button.textContent;
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toHaveTextContent(words!);
    expect(button).not.toHaveClass('done');
    expect(screen.getByText('The most you can order of one product is 10.')).toBeInTheDocument();
    expect(useCart.getState().lines[0]!.qty).toBe(10);
  });

  it('some of it went in: it says Added, and why not all', () => {
    hold(8);
    renderIntl(both('page', 5), 'en');
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toHaveTextContent(en.common.added);
    expect(screen.getByText('The most you can order of one product is 10.')).toBeInTheDocument();
  });

  it('a green "Added" from a moment ago ends at once when the next press adds nothing', () => {
    hold(9);
    renderIntl(both('page'), 'en');
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toHaveTextContent(en.common.added);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toHaveTextContent(en.common.addToCart);
  });

  it('sold out: a label, not an offer', () => {
    renderIntl(<AddToCartButton product={product} soldOut variant="page" />, 'en');
    expect(screen.getByRole('button', { name: en.common.soldOut })).toBeDisabled();
    expect(screen.getByRole('button').querySelector('svg')).toBeNull();
  });
});

describe('a message with something to do', () => {
  const at = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it('stays longer than a plain one, then goes', () => {
    renderIntl(<NoticeToast />, 'en');
    act(() => useNotice.getState().show('cart.capped', 'warn', { max: 10 }));
    at(3300);
    expect(screen.queryByText(/The most you can order/)).toBeNull();
    act(() => useNotice.getState().show('cart.removed', 'good', { name: 'Y30' }, { key: 'cart.undo', run: () => {} }));
    at(5500);
    expect(screen.getByRole('button', { name: en.cart.undo })).toBeInTheDocument();
    at(600);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('does it once, and leaves what that has to say on screen', () => {
    const run = vi.fn(() => useNotice.getState().show('cart.full', 'warn', { max: 20 }));
    renderIntl(<NoticeToast />, 'en');
    act(() => useNotice.getState().show('cart.removed', 'good', { name: 'Y30' }, { key: 'cart.undo', run }));
    fireEvent.click(screen.getByRole('button', { name: en.cart.undo }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/Your cart is full/)).toBeInTheDocument();
  });
});
