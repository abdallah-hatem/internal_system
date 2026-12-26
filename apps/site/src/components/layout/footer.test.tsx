import { readFileSync } from 'node:fs';
import path from 'node:path';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { config } from '@/test/fixtures';
import { renderIntl } from '@/test/render';
import { Footer } from './footer';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

type Config = Parameters<typeof Footer>[0]['config'];
const show = (over: Partial<Config> = {}, locale: 'ar' | 'en' = 'en') => renderIntl(<Footer config={{ ...config, ...over }} />, locale).container;
const nobody = { whatsappNumber: '', phoneNumber: '', contactEmail: '', social: [] };
const NETWORKS = ['facebook', 'instagram', 'tiktok', 'youtube'] as const;
const pages = () => within(screen.getByRole('navigation')).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
const outside = () => screen.getAllByRole('link').filter((a) => !a.closest('nav')).map((a) => a.getAttribute('href')!.split('?')[0]);

describe('the logo', () => {
  it('is read out once, by its name, and drawn with no font', () => {
    const c = show();
    expect(screen.getAllByRole('img', { name: 'S&F' })).toHaveLength(1);
    const logo = screen.getByRole('img', { name: 'S&F' });
    expect(logo.tagName).toBe('svg');
    expect(logo.querySelector('text')).toBeNull();
    expect(c.textContent).not.toContain('S&F');
  });
  it('takes the colour around it for the letters, so it reads on both themes', () => {
    const css = readFileSync(path.resolve(__dirname, 'footer.css'), 'utf8');
    expect(css).toMatch(/\.ft \.logo \{[^}]*fill: currentColor/);
    expect(show().querySelector('.logo')!.innerHTML).not.toMatch(/fill=|#[0-9a-f]{3}/i);
  });
  it('the road is decoration', () => {
    expect(show().querySelector('.ft-road')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('the pages', () => {
  it('are the seven, in this order', () => {
    show();
    expect(pages()).toEqual([
      ['Shop', '/products'], ['Track order', '/track'], ['Delivery & returns', '/delivery-returns'],
      ['Guides', '/guides'], ['About us', '/about'], ['Terms', '/terms'], ['Privacy', '/privacy'],
    ]);
  });
  it('in Arabic too, with the line that says who we are', () => {
    const c = show({}, 'ar');
    expect(pages().map(([name]) => name)).toEqual(['المتجر', 'تتبّع طلبك', 'التوصيل والإرجاع', 'أدلة ونصائح', 'من نحن', 'الشروط', 'الخصوصية']);
    expect(c.querySelector('.ft-us')).toHaveTextContent('نستورد قطع الدراجات النارية وإكسسواراتها بأنفسنا، ونوصّلها إلى جميع محافظات مصر.');
  });
});

describe('how to reach the shop', () => {
  it('everything the office set, each to its own app', () => {
    show({ whatsappNumber: '+20 100 000 0000', phoneNumber: ' 0100 000 0001 ', contactEmail: 'shop@example.com' });
    expect(outside()).toEqual([
      'https://wa.me/201000000000', 'tel:01000000001', 'mailto:shop@example.com',
      'https://www.facebook.com/example', 'https://www.instagram.com/example',
    ]);
    expect(screen.getByRole('link', { name: 'Call us 0100 000 0001' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email shop@example.com' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });
  it('nothing set: no link, no empty box, and the rest of the footer stays', () => {
    const c = show(nobody);
    expect(outside()).toEqual([]);
    expect(c.querySelector('.ft-talk, .ft-call, .ft-write, .social')).toBeNull();
    expect(pages()).toHaveLength(7);
  });
  it('blank spaces are not a phone number or an email', () => {
    show({ ...nobody, phoneNumber: '   ', contactEmail: '  ' });
    expect(outside()).toEqual([]);
  });
  it.each([
    ['WhatsApp', { whatsappNumber: '01000000000' }, ['https://wa.me/201000000000'], '.ft-write'],
    ['the phone', { phoneNumber: '01000000000' }, ['tel:01000000000'], '.ft-write'],
    ['the email', { contactEmail: 'shop@example.com' }, ['mailto:shop@example.com'], '.ft-call'],
    ['one social page', { social: [{ network: 'youtube' as const, url: 'https://www.youtube.com/@example' }] }, ['https://www.youtube.com/@example'], '.ft-call'],
  ])('only %s set: that one alone, with no room left for the others', (_, over, links, absent) => {
    const c = show({ ...nobody, ...over });
    expect(outside()).toEqual(links);
    expect(c.querySelector(absent)).toBeNull();
  });
  it('all four social pages, each with a name', () => {
    show({ social: NETWORKS.map((network) => ({ network, url: `https://${network}.com/example` })) });
    expect(within(screen.getByRole('list', { name: 'Our pages' })).getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual([
      'S&F on Facebook', 'S&F on Instagram', 'S&F on TikTok', 'S&F on YouTube',
    ]);
  });
  it('an API from before the email and the social pages existed shows the rest', () => {
    show({ contactEmail: undefined, social: undefined });
    expect(outside()).toHaveLength(2);
  });
  it('the address is shown when the office wrote one, in the reader’s language, and leaves no gap when not', () => {
    expect(show({}, 'ar').querySelector('.ft-address')).toHaveTextContent('القاهرة، مصر.');
    expect(show({ addressEn: ' ', addressAr: '' }).querySelector('.ft-address')).toBeNull();
  });
});

describe('the ways to pay', () => {
  const marks = () => within(screen.getByRole('list', { name: 'Ways to pay' })).getAllByRole('listitem').map((li) => li.textContent);
  it.each([
    ['both', {}, ['InstaPay', 'Cash on delivery']],
    ['InstaPay alone', { codEnabled: false }, ['InstaPay']],
    ['cash alone', { instapay: null }, ['Cash on delivery']],
  ])('%s', (_, over, expected) => {
    show(over);
    expect(marks()).toEqual(expected);
  });
  it('none on: no marks at all', () => {
    show({ instapay: null, codEnabled: false });
    expect(screen.queryByRole('list', { name: 'Ways to pay' })).toBeNull();
  });
});
