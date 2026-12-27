import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { offerOf } from '@/lib/offer';
import { config, y30 } from '@/test/fixtures';
import { renderIntl } from '@/test/render';
import { ProductCard } from './product-card';
import { ProductView } from './product-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

const on = { ...y30, priceEgp: '967.00', oldPriceEgp: '1200.00' };

describe('what an offer takes off', () => {
  it('is worked out in piastres, the percentage rounded down', () => {
    expect(offerOf(on)).toEqual({ old: '1200.00', saved: '233.00', percent: 19 });
    expect(offerOf({ priceEgp: '0.70', oldPriceEgp: '1.00' })).toMatchObject({ saved: '0.30', percent: 30 });
    expect(offerOf({ priceEgp: '999.00', oldPriceEgp: '1000.00' })).toMatchObject({ percent: 0 });
  });
  it.each([null, undefined, '967.00', '966.99', '0.00', 'x'])('an old price of %p is no offer', (oldPriceEgp) => {
    expect(offerOf({ priceEgp: '967.00', oldPriceEgp })).toBeNull();
  });
});

describe.each([['en', 'Old price 1,200', 'Save 233 EGP'], ['ar', 'السعر السابق 1,200', 'وفّر 233 ج.م']] as const)('an offer (%s)', (locale, was, save) => {
  it('is on the card: both prices and the tag, outside the picture', () => {
    const { container } = renderIntl(<ProductCard product={on} />, locale);
    expect(container.querySelector('.money')).toHaveTextContent('967.00');
    expect(container.querySelector('s')).toHaveTextContent(was);
    expect(container.querySelector('.pc > .offer-tag')).toHaveTextContent('−19%');
    expect(container.querySelector('.pc-art .offer-tag')).toBeNull();
    // A direction of its own would send it to the picture's corner in Arabic.
    expect(container.querySelector('.offer-tag')).not.toHaveAttribute('dir');
  });
  it('is on the product page with what is saved, and the subtotal follows the quantity', async () => {
    const { container } = renderIntl(<ProductView product={on} config={config} />, locale);
    expect(container.querySelector('.p-price .save')).toHaveTextContent(save);
    await userEvent.click(container.querySelectorAll('.qty button')[1]!);
    expect(container.querySelector('.buy-action s')).toHaveTextContent('2,400');
    expect(container.querySelector('.buy-action .money')).toHaveTextContent('1,934.00');
  });
});

it('no offer, nothing of one; too small for a whole percent, no tag that says 0%', () => {
  const plain = renderIntl(<ProductCard product={y30} />, 'en').container;
  expect(plain.querySelector('s, .offer-tag, .on-offer')).toBeNull();
  const tiny = renderIntl(<ProductCard product={{ ...on, priceEgp: '1199.00' }} />, 'en').container;
  expect(tiny.querySelector('s')).not.toBeNull();
  expect(tiny.querySelector('.offer-tag')).toBeNull();
  expect(screen.queryByText(/0%/)).toBeNull();
});
