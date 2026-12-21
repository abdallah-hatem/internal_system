import { ProductDetails } from './product-details';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/test/render';
import { productSpecs } from '@/lib/product-specs';
import { ActiveOrder } from './account-actions';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

describe('Performance product facts', () => {
  const content = {
    full: 'Road audio', fullAr: 'صوت الطريق', features: ['Voice control'], featuresAr: [],
    fit: 'Clip', fitAr: '', box: '', boxAr: '',
    specs: [{ label: 'Range', labelAr: 'المدى', value: '1 km', valueAr: '' }],
  };
  it('uses only saved specs, with a fallback for each translation', () => {
    expect(productSpecs(null, 'en')).toEqual([]);
    expect(productSpecs(content, 'ar')).toEqual([{label:'المدى',value:'1 km'}]);
  });
  it('shows localized content and only populated sections', () => {
    renderIntl(<ProductDetails content={content} description="" sku="X" fees={[]} freeFrom={null} />);
    expect(screen.getByText('صوت الطريق')).toBeVisible();
    expect(screen.getByText('Voice control')).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'المواصفات' }));
    expect(screen.getByText('المدى')).toBeVisible();
    expect(screen.getByText('1 km')).toBeVisible();
  });
  it('keeps legacy copy without making up facts', () => {
    renderIntl(<ProductDetails content={null} description="Bluetooth 5.3" sku="X" fees={[]} freeFrom={null} />, 'en');
    expect(screen.getByText('Bluetooth 5.3')).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(2);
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
