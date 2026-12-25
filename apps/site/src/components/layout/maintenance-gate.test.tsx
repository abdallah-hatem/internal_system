import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MaintenanceGate, maintenanceAllows } from './maintenance-gate';

let pathname = '/';
vi.mock('@/i18n/navigation', async () => ({ ...(await import('@/test/navigation-mock')).navigationMock, usePathname: () => pathname }));

const page = () =>
  render(
    <MaintenanceGate closed={<p>{'maintenance'}</p>}>
      <p>{'the page'}</p>
    </MaintenanceGate>,
  );

beforeEach(() => {
  pathname = '/';
});

describe('maintenance: an order already placed stays reachable', () => {
  it.each(['/order/SF-1234567', '/order/SF-1234567/', '/track', '/confirm/SF-1234567'])('%s opens as usual', (p) => {
    pathname = p;
    page();
    expect(screen.getByText('the page')).toBeInTheDocument();
    expect(screen.queryByText('maintenance')).toBeNull();
  });

  it.each(['/', '/products', '/c/headsets', '/p/y30-headset', '/cart', '/checkout', '/about', '/order', '/confirm', '/confirm/SF-1/extra', '/order/SF-1/extra', '/tracking', '/checkout/order/SF-1'])(
    '%s shows the maintenance page',
    (p) => {
      pathname = p;
      page();
      expect(screen.getByText('maintenance')).toBeInTheDocument();
      expect(screen.queryByText('the page')).toBeNull();
    },
  );

  it('the rule itself: order pages and track only', () => {
    expect(maintenanceAllows('/order/SF-9228261')).toBe(true);
    expect(maintenanceAllows('/track')).toBe(true);
    expect(maintenanceAllows('/checkout')).toBe(false);
  });
});
