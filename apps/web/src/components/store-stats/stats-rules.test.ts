import { describe, expect, it } from 'vitest';
import { SHOP_STAT_BUTTONS, SHOP_STAT_FIELDS, SHOP_STAT_PAGES, SHOP_STAT_REFUSALS, SHOP_DEVICES, SHOP_LEFT_STEPS, SHOP_VISIT_STEPS } from '@/shared-contract/shop-stats';
import { shopProductSortSchema } from '@/shared-contract/shop';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { dayCount, daysOf, periodOf } from './period';
import { storySteps } from './visit-story';
import { HEADSET, HELMET, makeStory } from './fixtures.test-util';

const NONE = { from: '', to: '' };

describe('the period', () => {
  it.each([
    ['today', '2027-01-03', { from: '2027-01-03', to: '2027-01-03' }, 1],
    ['yesterday', '2027-01-01', { from: '2026-12-31', to: '2026-12-31' }, 1],
    // Seven days with today among them, over a year's end.
    ['week', '2027-01-03', { from: '2026-12-28', to: '2027-01-03' }, 7],
    ['month', '2027-01-03', { from: '2026-12-05', to: '2027-01-03' }, 30],
    // The day Egypt's clocks change is still one day.
    ['week', '2026-10-31', { from: '2026-10-25', to: '2026-10-31' }, 7],
  ] as const)('%s on %s', (period, today, days, count) => {
    expect(daysOf(period, today, NONE)).toEqual(days);
    expect(dayCount(days)).toBe(count);
  });

  it('days in the address are a chosen range; one day alone is that day', () => {
    const days = { from: '2026-12-01', to: '2026-12-20' };
    expect(periodOf('custom', days)).toBe('custom');
    expect(periodOf(null, days)).toBe('custom');
    expect(daysOf('custom', '2026-12-27', days)).toEqual(days);
    expect(daysOf('custom', '2026-12-27', { from: '2026-12-01', to: '' })).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    expect(daysOf('custom', '2026-12-27', { from: '', to: '2026-12-02' })).toEqual({ from: '2026-12-02', to: '2026-12-02' });
  });

  it.each([
    ['last-year', NONE],
    ['custom', NONE],
    ['custom', { from: '2026-12-20', to: '2026-12-01' }],
    ['custom', { from: 'yesterday', to: '2026-12-01' }],
    ['custom', { from: '2026-13-45', to: '2026-13-46' }],
    [null, { from: '1 OR 1=1', to: '' }],
    [null, NONE],
  ])('an address that means nothing (%s, %o) is the last seven days, never a refusal', (name, days) => {
    expect(periodOf(name, days)).toBe('week');
  });
});

describe('words', () => {
  // A new page, button, field or refusal in the contract must be said in both languages before it can be shown.
  it.each([['en', en.storeStats], ['ar', ar.storeStats]] as const)('%s says everything the API can name', (_, w) => {
    const pages = SHOP_STAT_PAGES.map((p) => (p === '/' ? 'home' : p.replace('/', '')));
    const missing = [
      ...pages.filter((k) => !(w.page as Record<string, string>)[k]),
      ...SHOP_STAT_BUTTONS.filter((k) => !w.button[k]),
      ...SHOP_STAT_FIELDS.filter((k) => !w.field[k]),
      ...SHOP_STAT_REFUSALS.filter((k) => !w.refusal[k]),
      ...shopProductSortSchema.options.filter((k) => !w.sort[k]),
      ...SHOP_VISIT_STEPS.filter((k) => !w.step[k]),
      ...SHOP_LEFT_STEPS.filter((k) => !w.left.at[k]),
      ...SHOP_DEVICES.filter((k) => !w.device[k]),
    ];
    expect(missing).toEqual([]);
  });
});

describe('a visit step by step', () => {
  const story = makeStory();
  const steps = storySteps(story.events);

  it('says the time a page was looked at on the line that opened it', () => {
    expect(steps.some((s) => s.event.name === 'look')).toBe(false);
    expect(steps.filter((s) => s.lookedMs > 0).map((s) => [s.event.product?.id ?? s.event.page, s.lookedMs])).toEqual([
      [HELMET.id, 80_000],
      ['/products', 49_000],
    ]);
    expect(steps).toHaveLength(story.events.length - 2);
  });

  it('adds up two looks at one page, and never gives a look to another page', () => {
    const [opened] = story.events;
    const look = (product: typeof HELMET, ms: number) => ({ ...opened, name: 'look' as const, product, ms });
    const twice = storySteps([opened, look(HELMET, 1000), look(HELMET, 2000)]);
    expect(twice.map((s) => s.lookedMs)).toEqual([3000]);
    // The page it belongs to was never counted: a line of its own, not time on the wrong product.
    const other = storySteps([opened, look(HEADSET, 5000)]);
    expect(other.map((s) => [s.event.name, s.event.product?.id, s.lookedMs])).toEqual([
      ['page', HELMET.id, 0],
      ['page', HEADSET.id, 5000],
    ]);
    expect(storySteps([])).toEqual([]);
  });
});
