'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { fieldName, PickerClear, pickerField, PickerMark, PickerPanel, pickerRow, PickerValue } from '@/components/ui/picker';
import { businessToday, useDateFormat } from '@/lib/dates';
import { intlFor } from '@/lib/numbers';

// ---------------------------------------------------------------------------
// Date helpers — everything stays in LOCAL time.
//
// `new Date('2026-08-20')` parses as UTC midnight, which is the previous day in
// any negative offset, and `toISOString()` shifts the other way. Both are how a
// date picker ends up one day off, so neither is used here.
// ---------------------------------------------------------------------------

/** Local calendar day as `YYYY-MM-DD` — the same wire format `<input type="date">` used. */
export function toISODate(d: Date): string {
  const month = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** Accepts `YYYY-MM-DD` or a full ISO timestamp; returns local midnight. */
export function parseISODate(value?: string | null): Date | null {
  if (!value) return null;
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function sameDay(a: Date | null, b: Date | null): boolean {
  return (
    !!a &&
    !!b &&
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function addMonths(d: Date, n: number): Date {
  // Clamp the day so 31 Jan + 1 month is 28/29 Feb rather than rolling into March.
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), lastDay));
  return target;
}

/** Arabic weeks start on Saturday, English weeks on Sunday. */
function weekStartFor(locale: string): number {
  return locale === 'ar' ? 6 : 0;
}

/** The Intl tag `lib/numbers.ts` chooses, so the picker cannot drift from dates. */
function intlLocale(locale: string): string {
  return intlFor(locale).tag;
}

// ---------------------------------------------------------------------------
// Calendar — the month grid. Usable on its own; DatePicker wraps it in a popover.
// ---------------------------------------------------------------------------

export interface CalendarProps {
  selected: Date | null;
  onSelect: (date: Date) => void;
  min?: Date | null;
  max?: Date | null;
  /** Month to open on when nothing is selected (defaults to today). */
  defaultMonth?: Date;
  /**
   * Grey out every day after **Cairo's** today (§7a) — for records of things
   * that happened, which the server refuses to date forward. Combines with
   * `max` (the earlier of the two wins). Also makes the "today" marker Cairo's.
   */
  disableFuture?: boolean;
  className?: string;
}

export function Calendar({
  selected,
  onSelect,
  min,
  max: maxProp,
  defaultMonth,
  disableFuture = false,
  className,
}: CalendarProps) {
  const locale = useLocale();
  const t = useTranslations('common');
  const rtl = locale === 'ar';
  const weekStart = weekStartFor(locale);

  // With disableFuture, "today" is Cairo's: the boundary and the marker must agree.
  const today = useMemo(
    () => (disableFuture ? parseISODate(businessToday())! : startOfDay(new Date())),
    [disableFuture],
  );
  const max = disableFuture && (!maxProp || startOfDay(maxProp) > today) ? today : maxProp;
  const [view, setView] = useState<Date>(() => selected ?? defaultMonth ?? today);
  const [mode, setMode] = useState<'days' | 'months'>('days');
  // The cell that owns the tab stop — arrow keys move it without changing the value.
  const [focused, setFocused] = useState<Date>(() => selected ?? defaultMonth ?? today);
  const gridRef = useRef<HTMLDivElement>(null);
  const shouldFocus = useRef(false);

  // Follow the value when the consumer changes it from outside. `selected` is a
  // fresh Date object on every render, so this compares the day it represents,
  // and adjusts during render rather than in an effect (no cascading render).
  const selectedKey = selected ? toISODate(selected) : '';
  const [lastSelectedKey, setLastSelectedKey] = useState(selectedKey);
  if (selectedKey !== lastSelectedKey) {
    setLastSelectedKey(selectedKey);
    if (selected) {
      setView(selected);
      setFocused(selected);
    }
  }

  const monthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale(locale), {
        month: 'long',
        year: 'numeric',
        numberingSystem: 'latn',
      }).format(view),
    [locale, view],
  );

  const weekdays = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short' });
    // 4 Jan 1970 was a Sunday — a stable anchor for "weekday index → name".
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(1970, 0, 4 + ((weekStart + i) % 7))));
  }, [locale, weekStart]);

  const monthNames = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(intlLocale(locale), { month: 'short' });
    return Array.from({ length: 12 }, (_, i) => fmt.format(new Date(2020, i, 1)));
  }, [locale]);

  // Six fixed rows: the panel keeps one height instead of resizing month to month.
  const days = useMemo(() => {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const lead = (first.getDay() - weekStart + 7) % 7;
    return Array.from({ length: 42 }, (_, i) =>
      new Date(view.getFullYear(), view.getMonth(), 1 - lead + i),
    );
  }, [view, weekStart]);

  const isDisabled = useCallback(
    (d: Date) => (min ? d < startOfDay(min) : false) || (max ? d > startOfDay(max) : false),
    [min, max],
  );

  // Move the roving tab stop and pull the view along when it leaves the month.
  const moveFocus = useCallback((next: Date) => {
    shouldFocus.current = true;
    setFocused(next);
    setView((v) =>
      next.getMonth() === v.getMonth() && next.getFullYear() === v.getFullYear() ? v : next,
    );
  }, []);

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${toISODate(focused)}"]`)?.focus();
  }, [focused, view]);

  function onKeyDown(e: React.KeyboardEvent) {
    // In RTL the grid is mirrored, so the arrow keys have to mirror with it.
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const map: Record<string, Date | undefined> = {
      [back]: addDays(focused, -1),
      [forward]: addDays(focused, 1),
      ArrowUp: addDays(focused, -7),
      ArrowDown: addDays(focused, 7),
      PageUp: addMonths(focused, -1),
      PageDown: addMonths(focused, 1),
      Home: addDays(focused, -((focused.getDay() - weekStart + 7) % 7)),
      End: addDays(focused, 6 - ((focused.getDay() - weekStart + 7) % 7)),
    };
    const next = map[e.key];
    if (next) {
      e.preventDefault();
      moveFocus(next);
    }
  }

  const navButton =
    'inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground max-sm:size-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-40';

  return (
    <div className={cn('w-full select-none', className)} dir={rtl ? 'rtl' : 'ltr'}>
      {/* Header — ‹ August 2026 › */}
      <div className="mb-3 flex items-center justify-between gap-1">
        <button
          type="button"
          className={navButton}
          aria-label={t('previousMonth')}
          data-testid="calendar-prev"
          onClick={() => (mode === 'days' ? setView((v) => addMonths(v, -1)) : setView((v) => addMonths(v, -12)))}
        >
          {rtl ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>

        <button
          type="button"
          data-testid="calendar-switch"
          aria-expanded={mode === 'months'}
          onClick={() => setMode((m) => (m === 'days' ? 'months' : 'days'))}
          className={cn(
            'rounded-lg px-2.5 py-1 text-sm font-semibold transition-colors',
            'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
            mode === 'months' ? 'bg-primary/10 text-primary' : 'text-foreground',
          )}
        >
          {monthLabel}
        </button>

        <button
          type="button"
          className={navButton}
          aria-label={t('nextMonth')}
          data-testid="calendar-next"
          onClick={() => (mode === 'days' ? setView((v) => addMonths(v, 1)) : setView((v) => addMonths(v, 12)))}
        >
          {rtl ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
      </div>

      {mode === 'months' ? (
        <div className="grid grid-cols-3 gap-1.5 pb-1">
          {monthNames.map((name, i) => {
            const isViewed = i === view.getMonth();
            return (
              <button
                key={name}
                type="button"
                data-testid={`calendar-month-${i}`}
                onClick={() => {
                  setView((v) => new Date(v.getFullYear(), i, 1));
                  setMode('days');
                }}
                className={cn(
                  'rounded-lg py-2 text-sm transition-colors',
                  'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                  isViewed ? 'bg-primary text-primary-foreground hover:bg-primary' : 'text-foreground',
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-7 gap-0.5">
            {weekdays.map((w, i) => (
              <div
                key={i}
                className="pb-1 text-center text-xs font-medium text-muted-foreground"
              >
                {w}
              </div>
            ))}
          </div>

          <div
            ref={gridRef}
            role="grid"
            aria-label={monthLabel}
            onKeyDown={onKeyDown}
            className="grid grid-cols-7 gap-0.5"
          >
            {days.map((d) => {
              const outside = d.getMonth() !== view.getMonth();
              const disabled = isDisabled(d);
              const isSelected = sameDay(d, selected);
              const isToday = sameDay(d, today);
              return (
                <button
                  key={toISODate(d)}
                  type="button"
                  role="gridcell"
                  data-day={toISODate(d)}
                  data-today={isToday || undefined}
                  data-outside={outside || undefined}
                  aria-selected={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  disabled={disabled}
                  tabIndex={sameDay(d, focused) ? 0 : -1}
                  onClick={() => {
                    setFocused(d);
                    onSelect(d);
                  }}
                  className={cn(
                    'flex h-9 w-full items-center justify-center rounded-lg text-sm tabular-nums transition-colors max-sm:h-11',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                    'hover:bg-muted',
                    outside && 'text-muted-foreground/45',
                    !outside && 'text-foreground',
                    isToday && !isSelected && 'font-semibold text-primary ring-1 ring-inset ring-primary/40',
                    isSelected && 'bg-primary font-semibold text-primary-foreground shadow-sm hover:bg-primary',
                    disabled && 'pointer-events-none opacity-35',
                  )}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// DatePicker — the form control.
// ---------------------------------------------------------------------------

export interface DatePickerProps {
  /** Form field name. A hidden input carries `YYYY-MM-DD`, so FormData reads are unchanged. */
  name?: string;
  /** Controlled value, `YYYY-MM-DD` (a full ISO timestamp is also accepted). */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  /** Show an X to empty the field. Defaults to true for optional fields. */
  clearable?: boolean;
  min?: string;
  max?: string;
  /**
   * Refuse days after Cairo's today, as the server does for payments, orders and
   * receipts (§7a). Future days are greyed out and "Today" picks Cairo's day.
   * Off by default, so existing pickers are unchanged.
   */
  disableFuture?: boolean;
  className?: string;
  id?: string;
  /** Beside another on a phone (From, To): no mark there once a day is chosen, so the day is not cut short. */
  compact?: boolean;
  /** For looking back at what happened: the days offered are behind us, though a later one may be picked. */
  past?: boolean;
}

/** The days offered beside the calendar: those behind us for something that happened, those ahead for something due. */
const PAST_DAYS = [['today', 0], ['yesterday', -1], ['weekAgo', -7]] as const;
const COMING_DAYS = [['today', 0], ['tomorrow', 1], ['inWeek', 7], ['inTwoWeeks', 14]] as const;

/**
 * A date field: the field and panel every dropdown has (`picker.tsx`), with the
 * usual days beside the calendar.
 *
 * `<input type="date">` is the browser's own control: it renders differently in
 * every browser, ignores the app's styling, and its picker is a system popup
 * that neither matches this UI nor follows the Arabic layout. This replaces it
 * with the same calendar everywhere, keyboard-navigable, and — because the
 * value still travels in a hidden `YYYY-MM-DD` input — every form that reads
 * FormData keeps working untouched.
 */
export function DatePicker({
  name,
  value,
  defaultValue,
  onChange,
  placeholder,
  required = false,
  disabled = false,
  clearable,
  min,
  max,
  disableFuture = false,
  className,
  id,
  compact = false,
  past = false,
}: DatePickerProps) {
  const t = useTranslations('common');
  const { formatDate } = useDateFormat();
  const controlled = value !== undefined;
  const [internal, setInternal] = useState(() => (defaultValue ? defaultValue.slice(0, 10) : ''));
  const current = controlled ? (value ?? '').slice(0, 10) : internal;
  const selected = parseISODate(current);

  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [panelTitle, setPanelTitle] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const changeOpen = (next: boolean) => {
    if (next) setPanelTitle(fieldName(triggerRef.current) || (placeholder ?? t('pickDate')));
    setOpen(next);
  };

  // The day it is for this field: Cairo's where the server refuses a later one (§7a).
  const today = disableFuture ? parseISODate(businessToday())! : startOfDay(new Date());
  const first = parseISODate(min);
  const last = parseISODate(max);
  const behind = past || disableFuture || (!!last && last <= today);
  const quick = (behind ? PAST_DAYS : COMING_DAYS)
    .map(([key, n]) => ({ key, day: addDays(today, n) }))
    .filter(({ day }) => (!first || day >= first) && (!last || day <= last));
  const near = selected && [...PAST_DAYS.slice(0, 2), COMING_DAYS[1]].find(([, n]) => sameDay(selected, addDays(today, n)));
  const showClear = (clearable ?? !required) && !!selected && !disabled;

  const commit = (next: string) => {
    if (!controlled) setInternal(next);
    onChange?.(next);
    if (next) setInvalid(false);
  };

  return (
    <div className={cn('relative', className)}>
      <input type="hidden" name={name} value={current} readOnly />

      {/* Mirrors required-ness for forms calling reportValidity(); a hidden
          input cannot be focused, so it cannot carry `required` itself.

          Sized to cover the trigger, not 0x0: on a zero-sized box the browser
          blocks the submit, cannot focus the field to explain why, and gives up
          without a word — the button just stops working. */}
      {required && !current && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value=""
          onChange={() => {}}
          onInvalid={() => setInvalid(true)}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      )}

      <PickerPanel
        title={panelTitle}
        open={open}
        setOpen={changeOpen}
        className="w-[27rem]"
        trigger={
          <button
            id={id}
            ref={triggerRef}
            type="button"
            disabled={disabled}
            data-slot="date-picker-trigger"
            data-date-picker={name}
            aria-label={placeholder ?? t('pickDate')}
            className={pickerField({ open, invalid })}
          >
            {/* Not on a phone once a day is chosen, where two sit side by side:
                there "11 أكتوبر 2026" was cut to "11 أكتوبر 6…" (I2). */}
            <PickerMark
              mark={{ icon: CalendarDays }}
              className={cn(!selected && 'text-muted-foreground', disabled && 'bg-card', compact && selected && 'max-sm:hidden')}
            />
            <PickerValue end={near ? t(`dateQuick.${near[0]}`) : undefined}>
              <span
                data-slot="date-picker-value"
                className={cn('block max-w-full min-w-0 grow truncate', selected && !disabled ? 'text-foreground' : 'text-muted-foreground')}
              >
                {selected ? formatDate(current) : (placeholder ?? t('pickDate'))}
              </span>
            </PickerValue>

            {showClear && <PickerClear label={t('clear')} onClear={() => commit('')} />}
            <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180', disabled && 'invisible')} />
          </button>
        }
      >
        <div className="scrollbar-clean flex min-h-0 flex-col gap-3 overflow-y-auto sm:flex-row sm:gap-0 sm:border-t sm:border-border">
          <div className="flex flex-wrap gap-2 sm:w-32 sm:shrink-0 sm:flex-col sm:gap-0.5 sm:border-e sm:border-border sm:p-2">
            {quick.map(({ key, day }) => {
              const on = sameDay(day, selected);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  data-testid={`date-picker-${key}`}
                  onClick={() => {
                    commit(toISODate(day));
                    setOpen(false);
                  }}
                  className={cn(pickerRow(on), 'min-h-11 max-sm:w-auto max-sm:flex-1 max-sm:justify-center max-sm:whitespace-nowrap sm:min-h-9', !on && 'max-sm:bg-muted')}
                >
                  {t(`dateQuick.${key}`)}
                </button>
              );
            })}
            {!required && (
              <button
                type="button"
                data-testid="date-picker-clear"
                onClick={() => {
                  commit('');
                  setOpen(false);
                }}
                className="min-h-11 cursor-pointer rounded-lg px-3 text-start text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:mt-auto sm:min-h-9"
              >
                {t('clear')}
              </button>
            )}
          </div>
          <Calendar
            className="min-w-0 flex-1 sm:p-3"
            selected={selected}
            min={first}
            max={last}
            disableFuture={disableFuture}
            onSelect={(d) => {
              commit(toISODate(d));
              setOpen(false);
            }}
          />
        </div>
      </PickerPanel>

      {invalid && (
        <p role="alert" data-slot="date-picker-error" className="mt-1 text-xs text-destructive">
          {t('required')}
        </p>
      )}
    </div>
  );
}
