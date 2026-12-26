import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { config, y30 } from '@/test/fixtures';
import { renderIntl } from '@/test/render';
import { ProductView } from './product-view';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

const specs = [{ label: 'Bluetooth', labelAr: 'بلوتوث', value: '5.3', valueAr: '' }];
const withFacts = { ...y30, content: { full: '', fullAr: '', features: [], featuresAr: [], fit: '', fitAr: '', box: '', boxAr: '', specs } };

/** A phone and a desktop are one page: what differs is how it looks (§24, "Being found on Google"). It had the name twice. */
describe.each(['ar', 'en'] as const)('the name of a product (%s)', (locale) => {
  const name = locale === 'ar' ? 'سماعة Y30' : 'Y30 Headset';

  it('is the one heading of the page, for a phone and a desktop alike', () => {
    const { container } = renderIntl(<ProductView product={withFacts} config={config} />, locale);
    const headings = container.querySelectorAll('h1');
    expect([...headings].map((h) => h.textContent)).toEqual([name]);
    expect(headings[0]!.closest('.only-ph, .only-desk')).toBeNull();
  });
  it('stands with its facts, said once, before the price', () => {
    const { container } = renderIntl(<ProductView product={withFacts} config={config} />, locale);
    expect(container.querySelectorAll('.pdp .product-facts')).toHaveLength(1);
    const head = container.querySelector('.pdp-head') as HTMLElement;
    expect(within(head).getByText('5.3')).toBeInTheDocument();
    expect(head.compareDocumentPosition(container.querySelector('.p-price')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('is the last step of the way to it, and the way leads to its category', () => {
    renderIntl(<ProductView product={withFacts} config={config} />, locale);
    const crumbs = screen.getByRole('navigation', { name: locale === 'ar' ? /./ : 'Breadcrumbs' });
    expect(within(crumbs).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/', '/c/headsets']);
    expect(within(crumbs).getByText(name)).toHaveAttribute('aria-current', 'page');
  });
  it('has its category above it on a phone, which is a way there too', () => {
    const { container, unmount } = renderIntl(<ProductView product={withFacts} config={config} />, locale);
    expect(container.querySelector('.perf-label.only-ph a')).toHaveAttribute('href', '/c/headsets');
    unmount();
    const bare = renderIntl(<ProductView product={{ ...withFacts, category: null }} config={config} />, locale).container;
    expect(bare.querySelector('.perf-label.only-ph')).toHaveTextContent(withFacts.sku);
    expect(bare.querySelector('.perf-label.only-ph a')).toBeNull();
  });
});
