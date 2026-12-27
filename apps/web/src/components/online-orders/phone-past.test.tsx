import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import type { OfficeShopOrder } from '@/shared-contract/shop';
import { PhonePast, PhonePastMark } from './phone-past';

/** What a phone ordered before, on the order's page and its row (§24, 2026-12-27). */
type Past = NonNullable<OfficeShopOrder['phonePast']>;
const none: Past = { delivered: 0, refused: 0, excused: 0, returned: 0, cancelled: 0, expired: 0, open: 0, noCash: false };
const onShow = vi.fn();
function draw(past: Past | undefined, locale: 'en' | 'ar' = 'en') {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      <PhonePast past={past} onShow={onShow} />
      <PhonePastMark past={past} />
    </NextIntlClientProvider>,
  );
}
const block = () => screen.queryByTestId('phone-past');
const mark = () => screen.queryByTestId('phone-past-mark');
afterEach(() => {
  cleanup();
  onShow.mockReset();
});

describe('what this phone did before', () => {
  it('says each thing that happened with its count, and nothing that did not', () => {
    draw({ ...none, delivered: 3, returned: 1, open: 2 });
    expect([...block()!.querySelectorAll('[data-kind]')].map((e) => e.textContent)).toEqual(['Delivered: 3', 'Returned: 1', 'Still open: 2']);
    expect(block()!.dataset.warns).toBe('false');
    expect(mark()!.textContent).toBe('Other orders: 6');
    expect(mark()!.dataset.warns).toBe('false');
  });

  it('one parcel turned away is already a warning, on the page and on the row', () => {
    draw({ ...none, delivered: 9, refused: 1 });
    expect(block()!.dataset.warns).toBe('true');
    expect(mark()!.dataset.warns).toBe('true');
    expect(mark()!.textContent).toBe('Refused before: 1');
    // Not yet what keeps cash from them.
    expect(block()!.textContent).not.toContain('does not offer');
  });

  it('faulty, our mistake or lost is said apart and warns of nothing', () => {
    draw({ ...none, excused: 4 });
    expect(block()!.dataset.warns).toBe('false');
    expect(block()!.textContent).toContain('Faulty, our mistake, or lost: 4');
    expect(mark()!.dataset.warns).toBe('false');
  });

  it.each(['en', 'ar'] as const)('when checkout refuses it cash, the partner is told why (%s)', (locale) => {
    draw({ ...none, refused: 2, noCash: true }, locale);
    expect(block()!.textContent).toContain(
      locale === 'en' ? 'Refused 2 times or more in 12 months' : 'رُفض الاستلام مرتين أو أكثر خلال 12 شهرًا',
    );
  });

  it('refused cash for this very order and one before it: the block is there though only one is counted', () => {
    draw({ ...none, noCash: true });
    expect(block()!.dataset.warns).toBe('true');
  });

  it('a first order is said to be one, and there is nothing to press', () => {
    draw(none);
    expect(block()!.textContent).toBe('First order from this phone.');
    expect(screen.queryByRole('button')).toBeNull();
    expect(mark()).toBeNull();
  });

  it('not known yet: nothing is claimed', () => {
    draw(undefined);
    expect(block()).toBeNull();
    expect(mark()).toBeNull();
  });

  it('pressing it asks for that phone, without sending a form it may sit in', () => {
    draw({ ...none, delivered: 1 });
    expect((block() as HTMLButtonElement).type).toBe('button');
    fireEvent.click(block()!);
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});
