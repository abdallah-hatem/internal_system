import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderIntl } from '@/test/render';
import { DeliveryMap } from './delivery-map';

it('identifies the store to OpenStreetMap without revealing the checkout path', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  try {
    const { container } = renderIntl(<DeliveryMap value={null} onChange={vi.fn()} />, 'en');
    fireEvent.click(screen.getByRole('button', { name: 'Pin on map' }));
    await waitFor(() => {
      const tile = container.querySelector<HTMLImageElement>('img.leaflet-tile');
      expect(tile?.src).toMatch(/^https:\/\/tile\.openstreetmap\.org\//);
      expect(tile?.referrerPolicy).toBe('strict-origin');
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
