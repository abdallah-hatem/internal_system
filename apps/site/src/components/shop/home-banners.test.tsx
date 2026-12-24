import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { HomeBanners } from './home-banners';

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));

const banner = (id: string, kind: 'product' | 'category', slug: string) => ({
  id, kind, slug, targetId: id, imageId: id, titleEn: id, titleAr: id, tone: 'dark' as const, visible: true, priceEgp: null,
});

it('opens its product or category, and all products while its category has nothing listed', () => {
  render(<HomeBanners banners={[banner('a', 'product', 'q58'), banner('b', 'category', 'helmets'), banner('c', 'category', '')]} />);
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/p/q58', '/c/helmets', '/products']);
});

it('puts every banner in the phone’s row once, and leaves the grids to wider screens', () => {
  const all = [banner('a', 'product', 'q58'), banner('b', 'category', 'helmets'), banner('c', 'category', '')];
  const { container } = render(<><HomeBanners banners={all} swipe /><HomeBanners banners={all.slice(0, 2)} first /><HomeBanners banners={[]} swipe /></>);
  const [row, grid, ...rest] = [...container.querySelectorAll('.promos')];
  expect(rest).toEqual([]);
  expect([row!.classList.contains('only-ph'), row!.querySelectorAll('a').length]).toEqual([true, 3]);
  expect([grid!.classList.contains('only-desk'), grid!.classList.contains('only-ph')]).toEqual([true, false]);
  expect(screen.getByRole('region', { name: 'heading' })).toBe(row);
});
