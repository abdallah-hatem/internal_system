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
