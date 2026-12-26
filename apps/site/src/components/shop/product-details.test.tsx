import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { config, y30 } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { ProductView } from './product-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

// The whole of the shop's settings goes in, as the page itself passes them.
const fees = [
  { governorate: 'CAI', nameEn: 'Cairo', nameAr: 'القاهرة', feeEgp: '75.00' },
  { governorate: 'ASN', nameEn: 'Aswan', nameAr: 'أسوان', feeEgp: '140.00' },
] as typeof config.deliveryFees;
const shop = { ...config, deliveryFees: fees, freeDeliveryFromEgp: '4000.00' };

/** Owner 2026-12-26: "dont put delivery tab in the product details page in the store, delivery only shown at checkout". */
describe('delivery on a product page', () => {
  it.each(['en', 'ar'] as const)('%s: no tab, no fee, no days and no free delivery, whatever the office has set', (locale) => {
    const { container } = renderIntl(<ProductView product={y30} config={shop} />, locale);
    const text = container.textContent!;
    for (const said of ['75.00', '140.00', '4,000', 'Cairo', 'القاهرة', 'Aswan', 'أسوان', '1 to 3', '3 to 7', 'أيام']) expect(text).not.toContain(said);
    // The one word about it: it is added at checkout.
    const note = messages[locale].product.priceNote;
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(text.split(note).join('')).not.toMatch(/delivery|توصيل/i);
  });
});
