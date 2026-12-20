import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/test/render';
import { productSpecs } from '@/lib/product-specs';
import { ActiveOrder } from './account-actions';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

describe('Performance product facts', () => {
  it('keeps the two explicit headset measurements and mounting choices', () => {
    const specs = productSpecs('Bluetooth 5.3, 1,000 m range. Fits with a clip or the adhesive mount.', 'X');
    expect(specs.map(s => s.value)).toEqual(['5.3', '1,000 m', '2']);
  });

  it('does not infer measurements from a model number or empty copy', () => {
    for (const text of ['', 'Y30', '177 screws', 'Bluetooth headset']) {
      expect(productSpecs(text, 'ABC').map(s => s.value)).toEqual(['ABC']);
    }
  });
});

const sample = { number: 'SF-123', phone: '01000000000', createdAt: '2026-12-19', total: '3000.00', status: 'SHIPPED' };
describe('account tracking', () => {
  it('shows the newest active order and never puts its phone in the link', () => {
    renderIntl(<ActiveOrder orders={[{ ...sample, number: 'SF-124', status: 'DELIVERED' }, sample, { ...sample, number: 'SF-122' }]} />, 'en');
    expect(screen.getByRole('link')).toHaveAttribute('href', '/order/SF-123');
    expect(screen.getByText('3,000.00')).toBeVisible();
    expect(screen.queryByText(sample.phone)).toBeNull();
  });
  it('leaves the tracker out for empty or completed histories', () => {
    renderIntl(<><ActiveOrder orders={[]} /><ActiveOrder orders={['RETURNED','CANCELLED','EXPIRED','DELIVERED'].map(status => ({ ...sample, status }))} /></>);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
