import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { ComingLine, ComingOrders, type ComingFirst, type ComingOrder } from './coming-orders';

/** What is on the way, on a product's cards and its page (§3, owner 2026-12-30). */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

const show = (node: ReactNode, locale: 'en' | 'ar' = 'en') =>
  render(<NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en}>{node}</NextIntlClientProvider>)
    .container.textContent!.replace(/[\u2066-\u2069\u200e\u200f]/g, '').replace(/\u00a0/g, ' ');
const first = (over: Partial<ComingFirst> = {}): ComingFirst => ({
  place: 'TO_EGYPT', pieces: 60, since: '2026-11-20', sinceOrdered: false, more: 0, ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T10:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('on a card', () => {
  it.each<[Partial<ComingFirst>, string]>([
    [{}, '60 on the way to Egyptsince Nov 20, 40 days'],
    [{ more: 150 }, '60 on the way to Egyptsince Nov 20, 40 days, 150 more after it'],
    [{ place: 'EGYPT', pieces: 12, since: '2026-12-30' }, '12 in Egypt, to be counted insince today'],
    [{ place: 'UAE', pieces: 1, since: '2026-12-29' }, '1 in the UAEsince Dec 29, 1 day'],
    [{ place: 'UAE_OR_TO_EGYPT' }, '60 in the UAE or going to Egyptsince Nov 20, 40 days'],
    [{ place: 'TO_UAE', pieces: 1200 }, '1,200 on the way to the UAEsince Nov 20, 40 days'],
    [{ place: 'CHINA', since: '2026-12-27', sinceOrdered: true }, '60 in Chinaordered 3 days ago'],
    [{ place: 'CHINA', since: '2026-12-30', sinceOrdered: true }, '60 in Chinaordered today'],
  ])('%o', (over, said) => {
    expect(show(<ComingLine coming={first(over)} />)).toBe(said);
  });

  it('nothing coming says so; not sent (an investor) shows nothing at all', () => {
    expect(show(<ComingLine coming={null} />)).toBe('Nothing on the way');
    expect(show(<ComingLine coming={undefined} />)).toBe('');
  });

  it('in Arabic, with its own plurals', () => {
    expect(show(<ComingLine coming={first({ more: 150 })} />, 'ar')).toBe('60 في الطريق إلى مصرمنذ 20 نوفمبر، 40 يومًا، وبعدها 150 أخرى');
    cleanup();
    expect(show(<ComingLine coming={first({ since: '2026-12-28' })} />, 'ar')).toContain('منذ 28 ديسمبر، يومان');
  });
});

describe("on the product's page", () => {
  const order = (over: Partial<ComingOrder> = {}): ComingOrder => ({
    cycleId: 'c-1', cycleCode: 'CYC-2026-0011', fromChina: true, orderedOn: '2026-10-26',
    ordered: 82, received: 22, missing: 0, pieces: 60,
    parts: [{ place: 'TO_EGYPT', pieces: 60, since: '2026-11-20', sinceOrdered: false }], ...over,
  });

  it('every order as sent, its cycle one press away, and what they add up to', () => {
    show(<ComingOrders orders={[order(), order({ cycleId: 'c-2', cycleCode: 'CYC-2026-0012', ordered: 50, received: 0, pieces: 50 })]} />);
    expect(screen.getByTestId('coming-total').textContent).toBe('110 pieces in 2 orders');
    const [a, b] = screen.getAllByTestId('coming-order');
    expect(within(a).getByRole('link').getAttribute('href')).toBe('/cycles/c-1/details?tab=shipment');
    expect(a.textContent).toContain('60 pieces22 of 82 already in stock');
    expect(b.textContent).toContain('50 piecesnone here yet');
    expect(within(a).getByTestId('coming-part').textContent).toBe('On the way to Egypt, since Nov 20, 40 days');
  });

  it('an order in parts says how many are in each place', () => {
    show(<ComingOrders orders={[order({
      missing: 2,
      parts: [
        { place: 'EGYPT', pieces: 40, since: '2026-12-29', sinceOrdered: false },
        { place: 'UAE', pieces: 20, since: '2026-11-20', sinceOrdered: false },
      ],
    })]} />);
    expect(screen.getAllByTestId('coming-part').map((p) => p.textContent)).toEqual([
      '40 in Egypt, to be counted in, since Dec 29, 1 day', '20 in the UAE, since Nov 20, 40 days',
    ]);
    expect(screen.getByTestId('coming-order').textContent).toContain('2 missing');
  });

  it('a cycle bought in the UAE has no China on its road', () => {
    const stops = () => screen.getByTestId('coming-road').textContent;
    show(<ComingOrders orders={[order()]} />);
    expect(stops()).toBe('ChinaUAEEgypt');
    cleanup();
    show(<ComingOrders orders={[order({ fromChina: false })]} />);
    expect(stops()).toBe('UAEEgypt');
  });

  it('no orders: one line that says so, never "0 pieces in 0 orders"', () => {
    expect(show(<ComingOrders orders={[]} />)).toBe('On the wayNothing on the way');
  });
});
