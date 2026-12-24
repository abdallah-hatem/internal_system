import type { ShopConfig } from '@sf/shared';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { config, y30 } from '@/test/fixtures';
import { messages, renderIntl } from '@/test/render';
import { ProductDetails } from './product-details';
import { ProductView } from './product-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

const { en } = messages;
type Fees = ShopConfig['deliveryFees'];
const row = (governorate: string, nameEn: string, nameAr: string, feeEgp: string) => ({ governorate, nameEn, nameAr, feeEgp }) as Fees[number];

function rows(fees: Fees, locale: 'ar' | 'en' = 'en') {
  const { container, unmount } = renderIntl(<ProductDetails content={null} description="" sku="Y30" fees={fees} freeFrom={null} />, locale);
  fireEvent.click(screen.getByRole('button', { name: messages[locale].performance.delivery }));
  const out = [...container.querySelectorAll('.fee-row')].map((r) => r.textContent);
  unmount();
  return out;
}

describe('delivery prices on a product page', () => {
  it('groups the governorates by price and days, the lowest price first', () => {
    const fees = [row('ASN', 'Aswan', 'أسوان', '140.00'), row('CAI', 'Cairo', 'القاهرة', '75.00'), row('GIZ', 'Giza', 'الجيزة', '75.00'), row('DAK', 'Dakahlia', 'الدقهلية', '100.00'), row('QAL', 'Qalyubia', 'القليوبية', '75.00'), row('ALX', 'Alexandria', 'الإسكندرية', '100.00')];
    // Cairo costs the same as Giza but takes other days, so it is its own row.
    expect(rows(fees)).toEqual(['Cairo1 to 3 days75.00EGP', 'Giza, Qalyubia3 to 7 days75.00EGP', 'Dakahlia, Alexandria3 to 7 days100.00EGP', 'Aswan3 to 7 days140.00EGP']);
    expect(rows(fees, 'ar')[1]).toContain('الجيزة، القليوبية');
  });

  it('every governorate is there once, however many share a price', () => {
    const many = Array.from({ length: 26 }, (_, n) => row(`G${n}`, `Place ${n}`, `مكان ${n}`, '100.00'));
    const [only, ...rest] = rows(many);
    expect(rest).toEqual([]);
    for (const { nameEn } of many) expect(only!.split(/, |3 to/).filter((x) => x === nameEn)).toHaveLength(1);
  });

  it('the same price written two ways is one price, and a price of nothing is shown as checkout shows it', () => {
    expect(rows([row('GIZ', 'Giza', 'الجيزة', '75'), row('QAL', 'Qalyubia', 'القليوبية', '75.00'), row('ALX', 'Alexandria', 'الإسكندرية', '0.00')])).toEqual(['Alexandria3 to 7 days0.00EGP', 'Giza, Qalyubia3 to 7 days75.00EGP']);
  });

  const line = (deliveryFees: Fees, freeDeliveryFromEgp: string | null = null) => {
    const { container, unmount } = renderIntl(<ProductView product={y30} config={{ ...config, deliveryFees, freeDeliveryFromEgp }} />, 'en');
    const text = [...container.querySelectorAll('.promises li')].map((li) => li.textContent).find((x) => x!.includes('1 to 3 days'));
    unmount();
    return text;
  };

  it('the delivery line names the lowest price, whatever the order of the list', () => {
    expect(line([row('ASN', 'Aswan', 'أسوان', '140.00'), row('CAI', 'Cairo', 'القاهرة', '75.00')])).toBe('Delivery from 75.00EGP. Cairo in 1 to 3 days, elsewhere in 3 to 7');
    expect(line([row('ASN', 'Aswan', 'أسوان', '90.00'), row('CAI', 'Cairo', 'القاهرة', '1000.00')])).toContain('Delivery from 90.00EGP');
  });

  it('no prices set: no price is named, and nothing says free', () => {
    const text = line([]);
    expect(text).toBe('Cairo in 1 to 3 days, elsewhere in 3 to 7');
    expect(rows([])).toEqual([]);
    renderIntl(<ProductDetails content={null} description="" sku="Y30" fees={[]} freeFrom={null} />, 'en');
    fireEvent.click(screen.getByRole('button', { name: en.performance.delivery }));
    expect(screen.getByText(en.performance.noFees)).toBeInTheDocument();
    expect(screen.queryByText(/free/i)).toBeNull();
  });
});
