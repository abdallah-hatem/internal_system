import type { ShopCategory } from '@sf/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CategoryCards } from './category-card';

const locale = vi.hoisted(() => ({ now: 'en' }));
vi.mock('next-intl', () => ({ useLocale: () => locale.now }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, ...a }: { href: string; children: ReactNode }) => <a {...a}>{children}</a> }));
beforeEach(() => { locale.now = 'en'; });

const PHOTO = 'https://media.example/products/x/y-card.webp';
const CUT = { x: 0.1, y: 0.2, width: 0.8, height: 0.4, ratio: 1 };
const category = (slug: string, over: Partial<ShopCategory> = {}): ShopCategory => ({
  id: slug, slug, name: slug, nameAr: null, productCount: 1, imageUrl: PHOTO, imageCutOut: CUT, ...over,
});
const show = (...categories: ShopCategory[]) => render(<CategoryCards categories={categories} />).container;
const icons = (c: HTMLElement) => c.querySelectorAll('.cat-icon svg').length;

it.each([1, 2, 3, 4, 5, 6, 9])('has one card for each of %i categories, each a link of its own', (n) => {
  show(...Array.from({ length: n }, (_, i) => category(`c${i}`)));
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(Array.from({ length: n }, (_, i) => `/c/c${i}`));
});

it('is read out by its name alone, once, in the reader’s language, or in English when there is no Arabic', () => {
  locale.now = 'ar';
  show(category('bags', { name: 'Bags', nameAr: 'الحقائب' }), category('visors', { name: 'Visors' }));
  expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['الحقائب', 'Visors']);
  expect(screen.getByRole('link', { name: 'الحقائب' })).toBeInTheDocument();
  expect(screen.queryByRole('img')).toBeNull();
});

it('lays a cut-out photo under a window of the product’s own shape, waits to load it, and asks for a small copy', () => {
  const c = show(category('bags'));
  const pic = c.querySelector<HTMLElement>('.cat-pic')!;
  expect(pic).not.toHaveClass('cat-print');
  expect(Number(pic.style.getPropertyValue('--ratio'))).toBeCloseTo(2);
  const { left, top, width, height } = pic.querySelector<HTMLElement>('.cat-whole')!.style;
  expect([left, top, width, height].map(parseFloat)).toEqual([-12.5, -50, 125, 250]);
  const img = pic.querySelector('img')!;
  expect(img).toHaveAttribute('alt', '');
  expect(img).toHaveAttribute('loading', 'lazy');
  expect(img.getAttribute('srcset')).toMatch(/-thumb\.webp 256w.*-card\.webp 640w/);
});

it.each([['null', null], ['missing, from an API that does not say yet', undefined]])('frames a photo whose cut-out is %s', (_, imageCutOut) => {
  const c = show(category('bags', { imageCutOut: imageCutOut as null }));
  expect(c.querySelector('.cat-print img')).toBeInTheDocument();
  expect(c.querySelector<HTMLElement>('.cat-whole')!.style.width).toBe('');
});

it('shows its icon with no photo, and when the photo does not arrive, without touching the others', () => {
  const c = show(category('bags', { imageUrl: null, imageCutOut: null }), category('headsets'), category('tools'));
  expect(icons(c)).toBe(1);
  fireEvent.error(c.querySelectorAll('img')[0]!);
  expect(icons(c)).toBe(2);
  expect(c.querySelectorAll('img')).toHaveLength(1);
});

it('tells the styles how long the name shown is', () => {
  locale.now = 'ar';
  const c = show(category('a', { name: 'Motorcycle bags', nameAr: 'حقائب' }), category('b', { name: 'Visors' }));
  expect([...c.querySelectorAll<HTMLElement>('.cat')].map((a) => Number(a.style.getPropertyValue('--chars')))).toEqual([5, 6]);
});
