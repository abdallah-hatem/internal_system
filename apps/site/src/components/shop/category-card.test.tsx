import type { ShopCategory } from '@sf/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { readdirSync, statSync } from 'node:fs';
import type { ReactNode } from 'react';
import sharp from 'sharp';
import { beforeEach, expect, it, vi } from 'vitest';
import { CATEGORY_ART } from '@/lib/category-art';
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
const pictures = (c: HTMLElement) => [...c.querySelectorAll('img')].map((i) => i.getAttribute('src')!.replace(/^.*\/(categories|products)\//, '').replace(/-(thumb|card|original)/, ''));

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

it('frames a photo that kept its background, for a kind of thing we have no picture of', () => {
  const c = show(category('gloves', { imageCutOut: null }), category('visors', { imageCutOut: undefined as never }));
  expect(c.querySelectorAll('.cat-print img')).toHaveLength(2);
  expect(c.querySelector<HTMLElement>('.cat-whole')!.style.width).toBe('');
});

it.each([
  ['Brake pads', null, 'brake-pads.webp'],
  ['Brakes', null, 'brakes.webp'],
  ['Full face', null, 'helmet-road.webp'],
  ['Helmets', null, 'helmet-cross.webp'],
  ['Engine & exhaust', null, 'exhaust.webp'],
  ['Engine oil', null, 'oil-filters.webp'],
  ['Oil filters', null, 'oil-filters.webp'],
  ['Phone holders', null, 'phone-holder.webp'],
  ['Headphones', null, 'headset.webp'],
  ['Electronics', null, 'electronics.webp'],
  ['Handlebar bags', null, 'bag.webp'],
  ['Screws & tools', null, 'screws.webp'],
  // Named in Arabic only, with an address that says nothing.
  ['x1', 'تيل فرامل', 'brake-pads.webp'],
  ['x2', 'خوذ', 'helmet-cross.webp'],
  ['x3', 'سماعات بلوتوث', 'headset.webp'],
  // Nothing we have drawn: parts in general.
  ['Gloves', 'قفازات', 'parts.webp'],
])('has our own cut-out picture for “%s” (%s) with no photo', (name, nameAr, file) => {
  const c = show(category('x', { name, nameAr, imageUrl: null, imageCutOut: null }));
  expect(pictures(c)).toEqual([file]);
  expect(c.querySelector('.cat-print')).toBeNull();
});

it('has our picture instead of a photo with a background, and always for screws, but never instead of a cut-out bag', () => {
  const c = show(category('brakes', { imageCutOut: null }), category('screws'), category('bags'));
  expect(pictures(c)).toEqual(['brakes.webp', 'screws.webp', 'x/y.webp']);
});

it('has our picture when the photo does not arrive, without touching the others, and does not go round when ours fails too', () => {
  const c = show(category('bags'), category('headsets'));
  fireEvent.error(c.querySelectorAll('img')[0]!);
  expect(pictures(c)).toEqual(['bag.webp', 'x/y.webp']);
  fireEvent.error(c.querySelectorAll('img')[0]!);
  expect(pictures(c)).toEqual(['bag.webp', 'x/y.webp']);
});

it('knows the shape of each of our pictures, and none is heavy', async () => {
  const files = readdirSync('public/images/categories');
  expect(CATEGORY_ART.map((a) => a.src.split('/').pop()).sort()).toEqual(files.sort());
  for (const { src, ratio } of CATEGORY_ART) {
    const { width, height, hasAlpha } = await sharp(`public${src}`).metadata();
    expect(ratio, src).toBeCloseTo(width! / height!, 2);
    expect(hasAlpha, src).toBe(true);
    expect(statSync(`public${src}`).size, src).toBeLessThan(100_000);
  }
});

it('tells the styles how long the name shown is', () => {
  locale.now = 'ar';
  const c = show(category('a', { name: 'Motorcycle bags', nameAr: 'حقائب' }), category('b', { name: 'Visors' }));
  expect([...c.querySelectorAll<HTMLElement>('.cat')].map((a) => Number(a.style.getPropertyValue('--chars')))).toEqual([5, 6]);
});
