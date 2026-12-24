import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import ar from '@/i18n/locales/ar.json';
import en from '@/i18n/locales/en.json';
import { DatePicker } from './date-picker';
import { DateRangeFilter } from './date-range-filter';
import { Dialog } from './dialog';
import { rowsOf, shows } from './list-filters.testing';
import { owesEnd } from './option-list';
import { FilterPicker, Select, type SelectOption } from './select';

/**
 * The dropdown design of 2026-12-24: a named panel, a chosen row that is filled,
 * a field that shows what was chosen by its mark and its figure, long filters
 * open in their own column, and a sheet for all of it on a phone.
 */

vi.mock('@/components/ui/authed-image', () => ({
  AuthedImage: ({ objectKey }: { objectKey: string }) => <i data-photo={objectKey} />,
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

function screenIsPhone(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query.includes('max-width'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => screenIsPhone(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const show = (ui: ReactNode, locale: 'en' | 'ar' = 'en') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ar} timeZone="Africa/Cairo">
      {ui}
    </NextIntlClientProvider>,
  );
const field = () => screen.getByRole('combobox');
const open = () => fireEvent.click(field());
const title = () => document.querySelector('[data-slot="picker-title"]')!;
const marks = (el: Element) => [...el.querySelectorAll<HTMLElement>('[data-slot="picker-mark"]')];

const SHOPS: SelectOption[] = [
  { value: 'a', label: 'Nile Motors', hint: 'Workshop', ...owesEnd(38600, 'owes 38,600') },
  { value: 'b', label: 'Delta Parts', hint: 'Workshop' },
  { value: 'c', label: 'Koshary', ...owesEnd(0, 'owes 0') },
];

describe('the panel', () => {
  it.each([
    ['Customer *', 'Customer'],
    ['Branch (Optional)', 'Branch'],
    ['Pay to (this order)', 'Pay to'],
    ['Cycle', 'Cycle'],
  ])('is named after the field above it: "%s"', (label, name) => {
    show(
      <div>
        <label>{label}</label>
        <div>
          <Select kind="customer" options={SHOPS} placeholder="Choose" />
        </div>
      </div>,
    );
    open();
    expect(title().firstElementChild!.nextElementSibling!.textContent).toBe(name);
  });

  it('its own name wins; with no label it says what the empty field says, never another field’s label', () => {
    show(<Select kind="customer" title="Shops" options={SHOPS} placeholder="Choose a customer" />);
    open();
    expect(title().textContent).toContain('Shops');
    cleanup();
    show(
      <form>
        <label>Amount</label>
        <div data-picker-stop="">
          <Select kind="customer" options={SHOPS} placeholder="Choose a customer" />
        </div>
      </form>,
    );
    open();
    expect(title().textContent).toContain('Choose a customer');
  });

  it('counts what there is to choose from, and says nothing over an empty list', () => {
    show(<Select kind="customer" options={SHOPS} />);
    open();
    expect(title().textContent).toMatch(/3$/);
    cleanup();
    show(<Select kind="customer" options={[]} placeholder="Choose" />);
    open();
    expect(title().textContent).toBe('Choose');
    expect(screen.getByTestId('select-empty')).toBeTruthy();
  });
});

describe('the field and its rows', () => {
  it('the chosen row is the only filled one; none is when nothing is chosen', () => {
    show(<Select kind="customer" options={SHOPS} value="b" />);
    open();
    const chosen = () => screen.getAllByRole('option').filter((o) => o.hasAttribute('data-chosen'));
    expect(chosen().map((o) => o.textContent)).toEqual(['Delta PartsWorkshop']);
    expect(chosen()[0].className).toContain('bg-primary');
    cleanup();
    show(<Select kind="customer" options={SHOPS} value="" />);
    open();
    expect(chosen()).toEqual([]);
  });

  it('a figure stands at the end of the row, and of the field once chosen, outside the name', () => {
    show(<Select kind="customer" options={SHOPS} value="a" />);
    expect(field().querySelector('[data-slot="select-value"]')!.textContent).toBe('Nile Motors');
    expect(field().querySelector('[data-slot="picker-end"]')!.textContent).toBe('owes 38,600');
    open();
    expect(screen.getAllByRole('option')[0].textContent).toBe('Nile MotorsWorkshopowes 38,600');
  });

  it('owing something is amber; owing nothing is not', () => {
    expect(owesEnd(1, 'x').endTone).toBe('warning');
    expect(owesEnd(0, 'x').endTone).toBe('muted');
  });

  it('initials are drawn, never read: the name stays the name', () => {
    show(<Select kind="customer" options={SHOPS} value="a" />);
    expect(marks(field()).map((m) => m.dataset.letters)).toEqual(['NM']);
    expect(marks(field())[0].getAttribute('aria-hidden')).toBe('true');
    expect(field().textContent).toBe('Nile Motorsowes 38,600');
  });

  it('a product shows its picture, or a box when it has none', () => {
    show(
      <Select
        kind="product"
        options={[
          { value: 'p1', label: 'Y30', imageKey: 'products/y30.webp' },
          { value: 'p2', label: 'Kit', imageKey: null },
        ]}
        value="p1"
      />,
    );
    expect(field().querySelector('[data-photo]')!.getAttribute('data-photo')).toBe('products/y30.webp');
    open();
    const [y30, kit] = screen.getAllByRole('option');
    expect(y30.querySelector('[data-photo]')).toBeTruthy();
    expect(kit.querySelector('[data-photo]')).toBeNull();
    expect(marks(kit)).toHaveLength(1);
  });

  it('one icon is not repeated down a list of plain words, but the field keeps it', () => {
    show(<Select kind="period" options={[{ value: 'w', label: 'A week' }, { value: 'm', label: 'A month' }]} value="w" />);
    expect(marks(field())).toHaveLength(1);
    open();
    expect(screen.getAllByRole('option').flatMap((o) => marks(o))).toEqual([]);
  });

  it('an unknown currency has no made-up sign', () => {
    show(<Select kind="currency" options={[{ value: 'CNY', label: 'CNY' }, { value: 'XYZ', label: 'XYZ' }]} />);
    open();
    const [cny, xyz] = screen.getAllByRole('option');
    expect(marks(cny)[0].dataset.letters).toBe('¥');
    expect(marks(xyz)).toEqual([]);
  });
});

describe('on a phone', () => {
  beforeEach(() => screenIsPhone(true));

  /** A form in a pop-up, as New Order is. */
  function Form({ onClose = () => {}, onSubmit = () => {} }: { onClose?: () => void; onSubmit?: () => void }) {
    const [who, setWho] = useState('a');
    return (
      <Dialog title="New order" onClose={onClose}>
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
          <label>Customer *</label>
          <Select kind="customer" options={SHOPS} value={who} onChange={setWho} clearable />
          <output data-testid="who">{who}</output>
        </form>
      </Dialog>
    );
  }
  const sheets = () => screen.getAllByRole('dialog');

  it('the list is a sheet of its own, named after the field; a pick closes it and nothing else', async () => {
    const onClose = vi.fn();
    const onSubmit = vi.fn();
    show(<Form onClose={onClose} onSubmit={onSubmit} />);
    open();
    expect(sheets()).toHaveLength(2);
    expect(within(sheets()[1]).getByRole('heading').textContent).toBe('Customer');
    fireEvent.click(within(sheets()[1]).getByText('Koshary'));
    await act(async () => {});
    expect(screen.getByTestId('who').textContent).toBe('c');
    expect(sheets()).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('Escape closes the list, not the form behind it', async () => {
    const onClose = vi.fn();
    show(<Form onClose={onClose} />);
    open();
    await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }));
    expect(sheets()).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('clearing the field does not open its list', () => {
    show(<Form />);
    const clear = within(field()).getByRole('button', { name: en.common.clear });
    // As a finger does: the press, then the click on whatever is there by then.
    fireEvent.pointerDown(clear);
    fireEvent.click(clear.isConnected ? clear : field());
    expect(screen.getByTestId('who').textContent).toBe('');
    expect(sheets()).toHaveLength(1);
  });
});

describe('clearing on a computer', () => {
  it('empties the field and leaves the list shut, for a choice and for a date', () => {
    const onChange = vi.fn();
    show(<Select kind="customer" options={SHOPS} value="a" onChange={onChange} clearable />);
    fireEvent.click(screen.getByRole('button', { name: en.common.clear }));
    expect(onChange).toHaveBeenCalledWith('');
    expect(screen.queryByRole('listbox')).toBeNull();
    cleanup();
    const onDate = vi.fn();
    show(<DatePicker name="d" value="2026-12-01" onChange={onDate} />);
    fireEvent.click(screen.getByRole('button', { name: en.common.clear }));
    expect(onDate).toHaveBeenCalledWith('');
    expect(screen.queryByRole('grid')).toBeNull();
  });
});

describe('a long filter', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `c${i}`, label: `Customer ${i + 1}` }));
  function Filter({ n = 3, start = '', clearable }: { n?: number; start?: string; clearable?: boolean }) {
    const [v, setV] = useState(start);
    return (
      <div data-testid="f">
        <FilterPicker kind="customer" value={v} onChange={setV} options={many(n)} placeholder="All customers" clearable={clearable} />
        <output data-testid="v">{JSON.stringify(v)}</output>
      </div>
    );
  }
  const f = () => screen.getByTestId('f');
  const v = () => JSON.parse(screen.getByTestId('v').textContent!);

  it('is open in its column, everyone first and chosen; picking and going back to everyone sends an empty value', async () => {
    show(<Filter />);
    expect((await rowsOf(f())).map((r) => r.textContent)).toEqual(['All customers', 'Customer 1', 'Customer 2', 'Customer 3']);
    expect(shows(f())).toBe('All customers');
    fireEvent.click((await rowsOf(f()))[2]);
    expect(v()).toBe('c1');
    expect(shows(f())).toBe('Customer 2');
    fireEvent.click((await rowsOf(f()))[0]);
    expect(v()).toBe('');
    expect(shows(f())).toBe('All customers');
  });

  it('a list with its own "everyone" does not get a second one', async () => {
    show(<Filter clearable={false} start="c0" />);
    expect((await rowsOf(f())).map((r) => r.textContent)).toEqual(['Customer 1', 'Customer 2', 'Customer 3']);
  });

  it('takes Tab when it has no search box, and the arrows and Enter pick from it', () => {
    show(<Filter />);
    const list = f().querySelector<HTMLElement>('[cmdk-root]')!;
    expect(list.tabIndex).toBe(0);
    list.focus();
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    fireEvent.keyDown(list, { key: 'Enter' });
    expect(v()).toBe('c0');
    cleanup();
    // With one, the box is what takes Tab: not both.
    show(<Filter n={9} />);
    expect(f().querySelector<HTMLElement>('[cmdk-root]')!.tabIndex).toBe(-1);
  });

  it('has a search box only when there is something to search', () => {
    show(<Filter n={8} />);
    expect(f().querySelector('[cmdk-input]')).toBeNull();
    cleanup();
    show(<Filter n={9} />);
    expect(f().querySelector('[cmdk-input]')).toBeTruthy();
  });

  it('on a phone is a field that opens a sheet', async () => {
    screenIsPhone(true);
    show(<Filter start="c1" />);
    expect(shows(f())).toBe('Customer 2');
    expect(screen.queryAllByRole('option')).toEqual([]);
    fireEvent.click((await rowsOf(f()))[2]);
    expect(v()).toBe('c2');
  });
});

describe('the days beside the calendar', () => {
  // 01:30 on 16 December in Cairo; the machine's own clock (UTC) still says the 15th.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T23:30:00Z'));
  });
  const d = en.common.dateQuick;
  const offered = () =>
    [...document.querySelectorAll('[data-testid^="date-picker-"][aria-pressed]')].map((b) => b.textContent);
  const openDate = () => fireEvent.click(screen.getByRole('button', { name: en.common.pickDate }));

  it('something that happened: today and before, by Cairo’s day, never ahead', () => {
    const onChange = vi.fn();
    show(<DatePicker name="d" onChange={onChange} disableFuture />);
    openDate();
    expect(offered()).toEqual([d.today, d.yesterday, d.weekAgo]);
    fireEvent.click(screen.getByTestId('date-picker-weekAgo'));
    expect(onChange).toHaveBeenCalledWith('2026-12-09');
  });

  it('something due: today and ahead', () => {
    const onChange = vi.fn();
    show(<DatePicker name="d" onChange={onChange} />);
    openDate();
    expect(offered()).toEqual([d.today, d.tomorrow, d.inWeek, d.inTwoWeeks]);
    fireEvent.click(screen.getByTestId('date-picker-inTwoWeeks'));
    expect(onChange).toHaveBeenCalledWith('2026-12-29');
  });

  it('a filter over what happened looks back, though it takes a later day', () => {
    show(<DateRangeFilter idPrefix="x" value={{ from: '', to: '' }} onChange={() => {}} fieldsOnly />);
    fireEvent.click(document.querySelector('[data-date-picker="xFrom"]')!);
    expect(offered()).toEqual([d.today, d.yesterday, d.weekAgo]);
  });

  it('a day outside the allowed range is not offered', () => {
    show(<DatePicker name="d" min="2026-12-15" disableFuture />);
    openDate();
    expect(offered()).toEqual([d.today, d.yesterday]);
    cleanup();
    show(<DatePicker name="d" min="2027-06-01" />);
    openDate();
    expect(offered()).toEqual([]);
  });

  it('the field says today or yesterday beside the date, and nothing beside an older one', () => {
    const end = () => document.querySelector('[data-slot="picker-end"]')?.textContent;
    show(<DatePicker name="d" value="2026-12-16" onChange={() => {}} disableFuture />);
    expect(end()).toBe(d.today);
    cleanup();
    show(<DatePicker name="d" value="2026-12-15" onChange={() => {}} disableFuture />, 'ar');
    expect(end()).toBe(ar.common.dateQuick.yesterday);
    cleanup();
    show(<DatePicker name="d" value="2026-12-01" onChange={() => {}} disableFuture />);
    expect(end()).toBeUndefined();
  });

  it('the chosen quick day is the pressed one, and only it', () => {
    show(<DatePicker name="d" value="2026-12-15" onChange={() => {}} disableFuture />);
    openDate();
    expect([...document.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)).toEqual([d.yesterday]);
  });
});
