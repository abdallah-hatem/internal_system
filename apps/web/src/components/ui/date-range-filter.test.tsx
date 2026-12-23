import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/i18n/locales/en.json';
import { DateRangeFilter, presetRange, type DayRange } from './date-range-filter';

/** "i dont like that the 2 date fields are always there" (owner 2026-12-22). */
const seen = vi.fn();
function List({ start = { from: '', to: '' }, fieldsOnly }: { start?: DayRange; fieldsOnly?: boolean }) {
  const [value, setValue] = useState(start);
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <DateRangeFilter idPrefix="x" fieldsOnly={fieldsOnly} value={value} onChange={(v) => { seen(v); setValue(v); }} />
      <button onClick={() => setValue({ from: '', to: '' })}>clear all</button>
    </NextIntlClientProvider>
  );
}
const menu = () => screen.getByTestId('x-date-menu');
const fields = () => document.querySelectorAll('[data-date-picker]').length;
async function choose(name: string) {
  fireEvent.click(menu().querySelector('[role="combobox"]')!);
  fireEvent.click(await screen.findByRole('option', { name }));
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = () => {};
  seen.mockClear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T12:00:00Z') });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('what the ranges mean', () => {
  it.each([
    ['today', '2026-12-22', '2026-12-22', '2026-12-22'],
    ['yesterday', '2027-01-01', '2026-12-31', '2026-12-31'],
    ['week', '2026-12-22', '2026-12-19', '2026-12-22'],
    ['week', '2026-12-19', '2026-12-19', '2026-12-19'],
    ['month', '2026-12-22', '2026-12-01', '2026-12-22'],
    ['lastMonth', '2027-01-31', '2026-12-01', '2026-12-31'],
    ['lastMonth', '2028-03-31', '2028-02-01', '2028-02-29'],
  ] as const)('%s on %s is %s to %s', (preset, today, from, to) => {
    expect(presetRange(preset, today)).toEqual({ from, to });
  });
});

describe('the menu', () => {
  it('starts as one "Any date" menu with no day fields', () => {
    render(<List />);
    expect(menu().textContent).toContain(en.common.dateAny);
    expect(fields()).toBe(0);
  });

  it('a usual range is one tap, and "Any date" takes it off', async () => {
    render(<List />);
    await choose(en.common.datePresets.month);
    expect(seen).toHaveBeenLastCalledWith({ from: '2026-12-01', to: '2026-12-22' });
    expect(menu().textContent).toContain(en.common.datePresets.month);
    expect(fields()).toBe(0);
    await choose(en.common.dateAny);
    expect(seen).toHaveBeenLastCalledWith({ from: '', to: '' });
  });

  it('"Choose dates" brings the fields and changes nothing by itself', async () => {
    render(<List />);
    await choose(en.common.dateChoose);
    expect(fields()).toBe(2);
    expect(seen).not.toHaveBeenCalled();
  });

  it('days already in the address show their fields; the page clearing them puts the fields away', () => {
    render(<List start={{ from: '2026-11-03', to: '' }} />);
    expect(menu().textContent).toContain(en.common.dateChoose);
    expect(fields()).toBe(2);
    fireEvent.click(screen.getByText('clear all'));
    expect(menu().textContent).toContain(en.common.dateAny);
    expect(fields()).toBe(0);
  });

  it('picking the second day by hand keeps the fields, even when the two days are today (reopened Filters)', async () => {
    render(<List start={{ from: '2026-12-22', to: '' }} />);
    fireEvent.click(document.querySelector('[data-date-picker="xTo"]')!);
    fireEvent.click((await screen.findByRole('grid')).querySelector('[data-day="2026-12-22"]')!);
    expect(seen).toHaveBeenLastCalledWith({ from: '2026-12-22', to: '2026-12-22' });
    expect(fields()).toBe(2);
    await choose(en.common.datePresets.today);
    expect(fields()).toBe(0);
  });

  it('on the 1st, "This month" is called what was picked, not "Today"', async () => {
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    render(<List />);
    await choose(en.common.datePresets.month);
    expect(menu().textContent).toContain(en.common.datePresets.month);
  });

  it('Analytics keeps its own menu and gets the fields alone', () => {
    render(<List fieldsOnly />);
    expect(screen.queryByTestId('x-date-menu')).toBeNull();
    expect(fields()).toBe(2);
  });
});
