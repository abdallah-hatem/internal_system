import { SHOP_DELIVERY_DAYS } from '@sf/shared';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { config } from '@/test/fixtures';
import { renderIntl } from '@/test/render';
import { Reasons } from './reasons';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

type Config = Parameters<typeof Reasons>[0]['config'];
/** What each tile says, as a buyer reads it. */
const show = (over: Partial<Config> = {}, locale: 'ar' | 'en' = 'en') => {
  const { container } = renderIntl(<Reasons config={{ ...config, ...over }} />, locale);
  return screen.getAllByRole('listitem').map((li) => {
    const words = [li.querySelector('b')!, li.querySelector('span')!].map((e) => e.innerHTML.replace(/<br>/g, ' ').replace(/<[^>]+>/g, ''));
    expect(container.querySelectorAll('a').length).toBeLessThanOrEqual(1);
    return words.join(' | ');
  });
};
const { cairo, elsewhere } = SHOP_DELIVERY_DAYS;
const fee = (governorate: string) => config.deliveryFees.find((f) => f.governorate === governorate)!;
const nobody = { whatsappNumber: '', phoneNumber: ' ', contactEmail: '' };

describe('the four tiles', () => {
  it('say where it comes from, the shop’s own delivery days, how to pay and where to ask', () => {
    expect(show()).toEqual([
      'Original | Imported by us',
      `Delivery | Cairo ${cairo.min}–${cairo.max} days, rest of Egypt ${elsewhere.min}–${elsewhere.max}`,
      'InstaPay or cash | on delivery',
      'Ask us | on WhatsApp',
    ]);
  });

  it('say the same in Arabic, the days as one left-to-right run each', () => {
    expect(show({}, 'ar')).toEqual([
      'أصلي | نستورده بأنفسنا',
      `توصيل | القاهرة ${cairo.min}–${cairo.max} أيام، باقي المحافظات ${elsewhere.min}–${elsewhere.max}`,
      'إنستاباي أو نقدًا | عند الاستلام',
      'اسألنا | على واتساب',
    ]);
    expect([...document.querySelectorAll('bdi[dir="ltr"]')].map((e) => e.textContent)).toEqual([`${cairo.min}–${cairo.max}`, `${elsewhere.min}–${elsewhere.max}`]);
  });

  it('have one link among them, to WhatsApp on the office’s number, in a tab of its own', () => {
    show({ whatsappNumber: '0100 000 0000' });
    const link = screen.getByRole('link');
    expect(link).toHaveAccessibleName('Ask us on WhatsApp');
    expect(link.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/201000000000(\?|$)/);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('the picture is decoration, waits to load and has its room kept', () => {
    const { container } = renderIntl(<Reasons config={config} />, 'en');
    const img = container.querySelector('img')!;
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('src', '/images/headset-cutout.webp');
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['640', '499']);
  });
});

describe('a tile never says what the shop does not do', () => {
  it.each([
    ['nowhere yet', []],
    ['Cairo only', [fee('CAI')]],
    ['everywhere but Cairo', [fee('GIZ'), fee('ASN')]],
  ])('no days when it delivers %s', (_, deliveryFees) => {
    expect(show({ deliveryFees })[1]).toBe('Delivery | To your door');
  });

  it('names only the way to pay that is on', () => {
    expect(show({ instapay: null })[2]).toBe('Cash | on delivery');
  });
  it('and never “on delivery” for InstaPay alone', () => {
    expect(show({ codEnabled: false })[2]).toBe('InstaPay | Pay by transfer');
    expect(document.body).not.toHaveTextContent(/cash|on delivery/i);
  });
  it('in Arabic too', () => {
    expect(show({ codEnabled: false }, 'ar')[2]).toBe('إنستاباي | ادفع بالتحويل');
  });
  it('a limit on cash orders does not take cash off', () => {
    expect(show({ codMaxTotalEgp: '1.00' })[2]).toBe('InstaPay or cash | on delivery');
  });
  it('is left out when no way to pay is on, and the other three stay', () => {
    expect(show({ instapay: null, codEnabled: false }).map((s) => s.split(' |')[0])).toEqual(['Original', 'Delivery', 'Ask us']);
  });

  it('with no WhatsApp number, “Ask us” opens the page that lists the other ways', () => {
    expect(show({ whatsappNumber: '' })[3]).toBe('Ask us | How to reach us');
    expect(screen.getByRole('link')).toHaveAttribute('href', '/about');
    expect(document.body).not.toHaveTextContent('WhatsApp');
  });
  it('a number with no digits is no number', () => {
    show({ whatsappNumber: ' - ' });
    expect(screen.getByRole('link')).toHaveAttribute('href', '/about');
  });
  it('with no way to reach the shop at all, nothing asks and nothing is a link', () => {
    expect(show(nobody).map((s) => s.split(' |')[0])).toEqual(['Original', 'Delivery', 'InstaPay or cash']);
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('an API from before the email existed changes nothing', () => {
    expect(show({ whatsappNumber: '', phoneNumber: '', contactEmail: undefined })).toHaveLength(3);
  });
});
