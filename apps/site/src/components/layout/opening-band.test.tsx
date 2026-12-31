import { act, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages, renderIntl } from '@/test/render';
import { OpeningBand } from './opening-band';

/** The countdown to the first day of ordering (BUSINESS_LOGIC §24, owner 2026-12-31): "the timer does not allow ordering but it self either i will". */
const where = { path: '/' };
const refresh = vi.fn();
vi.mock('@/i18n/navigation', async () => ({
  ...(await import('@/test/navigation-mock')).navigationMock,
  usePathname: () => where.path,
  useRouter: () => ({ refresh }),
}));

/** The first of January in Cairo is ten in the evening of the day before in London. */
const OPENS = '2026-12-31T22:00:00.000Z';
const at = (iso: string) => vi.setSystemTime(new Date(iso));
const clock = () => screen.queryByRole('timer')?.textContent ?? null;
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  refresh.mockReset();
  where.path = '/';
});
afterEach(() => vi.useRealTimers());

describe('the countdown to the opening', () => {
  it('names the day in Cairo and counts what is left, second by second', () => {
    at('2026-12-31T00:28:58.000Z');
    renderIntl(<OpeningBand opensAt={OPENS} />, 'en');
    expect(screen.getByText('Ordering opens on 1 January')).toBeInTheDocument();
    expect(clock()).toBe('21hours31minutes02seconds');
    pass(1000);
    expect(clock()).toBe('21hours31minutes01second');
    pass(2000);
    expect(clock()).toBe('21hours30minutes59seconds');
  });

  it('shows days only while there is one, and says one of a thing as one', () => {
    at('2026-12-30T20:58:59.000Z');
    renderIntl(<OpeningBand opensAt={OPENS} />, 'en');
    expect(clock()).toBe('01day01hour01minute01second');
    pass(25 * 3_600_000);
    expect(clock()).toBe('00hours01minute01second');
  });

  it('in Arabic: the same figures in English digits, each with its own word', () => {
    at('2026-12-31T18:49:49.000Z');
    renderIntl(<OpeningBand opensAt={OPENS} />, 'ar');
    expect(screen.getByText('يبدأ استقبال الطلبات في 1 يناير')).toBeInTheDocument();
    expect(clock()).toBe('03ساعات10دقائق11ثانية');
  });

  it('at zero it says very soon and stops: no minus figures, however late the office is', () => {
    at('2026-12-31T21:59:59.000Z');
    renderIntl(<OpeningBand opensAt={OPENS} />, 'en');
    expect(clock()).toBe('00hours00minutes01second');
    pass(1000);
    expect(clock()).toBeNull();
    expect(screen.getByText('Ordering opens very soon')).toBeInTheDocument();
    pass(3 * 86_400_000);
    expect(clock()).toBeNull();
    expect(screen.queryByText(/1 January/)).toBeNull();
  });

  it('a page left open asks again only after zero, once a minute, and only while it is looked at', () => {
    at('2026-12-31T21:58:00.000Z');
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    renderIntl(<OpeningBand opensAt={OPENS} />, 'en');
    pass(119_000);
    expect(refresh).not.toHaveBeenCalled();
    pass(1000);
    expect(refresh).not.toHaveBeenCalled();
    pass(60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    seen.mockReturnValue('hidden');
    pass(600_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('is large on the home page only, where it also says the cart is kept', () => {
    at('2026-12-31T00:00:00.000Z');
    const { container, unmount } = renderIntl(<OpeningBand opensAt={OPENS} />, 'en');
    expect(container.querySelector('.opening-band')).toHaveClass('big');
    expect(screen.getByText(messages.en.closed.openingLead)).toBeInTheDocument();
    unmount();
    where.path = '/products';
    const other = renderIntl(<OpeningBand opensAt={OPENS} />, 'en');
    expect(other.container.querySelector('.opening-band')).not.toHaveClass('big');
    expect(screen.queryByText(messages.en.closed.openingLead)).toBeNull();
    expect(clock()).not.toBeNull();
  });

  it('a page kept for a minute carries no time of its own: the figures wait for the browser', () => {
    at('2026-12-31T00:00:00.000Z');
    const html = renderToString(
      <NextIntlClientProvider locale="en" messages={messages.en} timeZone="Africa/Cairo"><OpeningBand opensAt={OPENS} /></NextIntlClientProvider>,
    );
    // One piece: "1" never ends a line without its month.
    expect(html).toContain('Ordering opens on 1\u00a0January');
    expect(html.match(/--/g)).toHaveLength(4);
    expect(html).not.toMatch(/>\d\d</);
  });

  /** The page as the server sends it, with its own script run where it stands, before React has started. */
  const beforeReact = (locale: 'en' | 'ar', opensAt = OPENS) => {
    const box = document.createElement('div');
    box.innerHTML = renderToString(<NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="Africa/Cairo"><OpeningBand opensAt={opensAt} /></NextIntlClientProvider>);
    document.body.append(box);
    const script = box.querySelector('script')!;
    Object.defineProperty(document, 'currentScript', { value: script, configurable: true });
    new Function(script.textContent!)();
    Reflect.deleteProperty(document, 'currentScript');
    const band = box.querySelector<HTMLElement>('.opening-band')!;
    const shown = () => ({ phase: band.dataset.phase, title: band.querySelector('.opening-title')!.textContent, boxes: [...band.querySelectorAll('.opening-clock > span')].map((e) => e.textContent) });
    return { box, band, shown };
  };
  const byReact = (locale: 'en' | 'ar') => {
    const { container, unmount } = renderIntl(<OpeningBand opensAt={OPENS} />, locale);
    const band = container.querySelector<HTMLElement>('.opening-band')!;
    const got = { phase: band.dataset.phase, title: band.querySelector('.opening-title')!.textContent, boxes: [...band.querySelectorAll('.opening-clock > span')].map((e) => e.textContent) };
    unmount();
    return got;
  };

  it.each([
    ['a day and more', '2026-12-29T19:57:58.000Z'],
    ['one of each', '2026-12-30T20:58:59.000Z'],
    ['the last day', '2026-12-31T08:28:57.000Z'],
    ['the last second', '2026-12-31T21:59:59.000Z'],
    ['nothing left', '2026-12-31T22:00:00.000Z'],
    ['past it', '2027-01-03T10:00:00.000Z'],
  ])('is drawn right the first time, so a refresh moves nothing: %s', (_, now) => {
    for (const locale of ['en', 'ar'] as const) {
      at(now);
      const { box, shown } = beforeReact(locale);
      const first = shown();
      const react = byReact(locale);
      expect(first.phase).toBe(react.phase);
      expect(first.title).toBe(react.title);
      // The last day's box of days is still in the page, and hidden by `data-phase`; at zero the whole clock is.
      if (react.phase !== 'over') expect(first.boxes.slice(-react.boxes.length)).toEqual(react.boxes);
      box.remove();
    }
  });

  it('counts on until React has the band, then leaves it alone', () => {
    at('2026-12-31T21:59:50.000Z');
    const { box, band, shown } = beforeReact('en');
    expect(shown().boxes.at(-1)).toBe('10seconds');
    pass(1000);
    expect(shown().boxes.at(-1)).toBe('09seconds');
    band.setAttribute('data-live', '');
    pass(3000);
    expect(shown().boxes.at(-1)).toBe('09seconds');
    box.remove();
  });
});
