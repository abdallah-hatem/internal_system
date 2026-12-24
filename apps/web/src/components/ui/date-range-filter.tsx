'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { weekStartOf } from '@/components/analytics/pnl-weeks';
import { DatePicker } from '@/components/ui/date-picker';
import { FilterChoices } from '@/components/ui/list-toolbar';
import { cn } from '@/lib/utils';
import { Select } from '@/components/ui/select';
import { businessToday } from '@/lib/dates';


export interface DayRange {
  /** YYYY-MM-DD, or '' for open-ended. */
  from: string;
  to: string;
}

const PRESETS = ['today', 'yesterday', 'week', 'month', 'lastMonth'] as const;
type Preset = (typeof PRESETS)[number];

const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The days a preset means today, in Cairo; the week starts on Saturday, as in Analytics. */
export function presetRange(preset: Preset, today = businessToday()): DayRange {
  const month = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: shift(today, -1), to: shift(today, -1) };
    case 'week':
      return { from: weekStartOf(today), to: today };
    case 'month':
      return { from: month, to: today };
    case 'lastMonth': {
      const to = shift(month, -1);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
  }
}

/**
 * One menu, "Any date", with the usual ranges; the two day fields come only with
 * "Choose dates" (owner 2026-12-22: "i dont like that the 2 date fields are
 * always there"). `fieldsOnly` is for a page with its own menu (Analytics);
 * `inFilters` lays the ranges out as choices, inside a list's Filters.
 *
 * The fields are a From / To pair of the shared date pickers, for filtering a list by day
 * (Sales, Payments — I1, 2026-10-11). Both ends are included, as the API reads
 * them (`common/dates.ts`, `instantRange` / `calendarRange`).
 *
 * Each picker keeps the other's end out of reach — From cannot go past To,
 * To cannot go before From — so a reversed range is not something a person can
 * pick. The server still refuses one (DATE_RANGE_REVERSED), because the form is
 * only one caller (CLAUDE.md rule 3).
 *
 * The placeholder is the field's name ("From", "To"): it is what the empty
 * field shows and what the trigger is called to a screen reader.
 */
export function DateRangeFilter({
  value,
  onChange,
  idPrefix,
  busy = false,
  fieldsOnly = false,
  inFilters = false,
}: {
  value: DayRange;
  onChange: (next: DayRange) => void;
  /** Names the two pickers (`<prefix>From`, `<prefix>To`) for tests. */
  idPrefix: string;
  /**
   * The list under it is loading the range just picked, and still shows the
   * previous one (I2): a small busy sign here, never a blank list.
   */
  busy?: boolean;
  fieldsOnly?: boolean;
  inFilters?: boolean;
}) {
  const t = useTranslations('common');
  const set = Boolean(value.from || value.to);
  const [choice, setChoice] = useState<Preset | 'custom' | null>(null);
  // Under seven choices in a column, the two fields came up below its edge.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (inFilters && choice === 'custom') root.current?.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
  }, [inFilters, choice]);
  // Cleared from outside (Clear all): back to "Any date", the fields away with it.
  const [wasSet, setWasSet] = useState(set);
  if (wasSet !== set) {
    setWasSet(set);
    if (!set) setChoice(null);
  }
  const means = (p: Preset) => {
    const r = presetRange(p);
    return r.from === value.from && r.to === value.to;
  };
  // What was picked when it still says these days (on the 1st, "This month" is
  // also "Today"); otherwise, say after a reload, the first that does.
  const picked =
    choice === 'custom'
      ? 'custom'
      : !set
        ? 'any'
        : choice && means(choice)
          ? choice
          : (PRESETS.find(means) ?? 'custom');
  const fields = fieldsOnly || picked === 'custom';
  const pick = (v: string | null) => {
    if (v === 'custom') return setChoice('custom');
    if (!v || v === 'any') {
      setChoice(null);
      return onChange({ from: '', to: '' });
    }
    setChoice(v as Preset);
    onChange(presetRange(v as Preset));
  };
  // A day picked by hand keeps the fields, even when the two days now say
  // "Today": reopened from Filters, the choice is only known from the days.
  const pickDays = (next: DayRange) => {
    setChoice('custom');
    onChange(next);
  };
  const ranges = [
    { value: 'any', label: t('dateAny') },
    ...PRESETS.map((p) => ({ value: p, label: t(`datePresets.${p}`) })),
    { value: 'custom', label: t('dateChoose') },
  ];

  return (
    // The fields are side by side on a phone too: two full-width rows of date
    // for one filter pushed the list a screen down.
    <div ref={root} className={cn('relative grid grid-cols-2 items-center gap-2 sm:flex', inFilters ? 'sm:flex-col' : 'sm:flex-wrap')} data-testid={`${idPrefix}-date-range`}>
      {inFilters && (
        <div className="col-span-2 sm:w-full">
          <FilterChoices label={t('date')} testId={`${idPrefix}-date-choices`} value={picked} options={ranges} onChange={pick} />
        </div>
      )}
      {!fieldsOnly && !inFilters && (
        <div data-testid={`${idPrefix}-date-menu`} className="col-span-2 sm:w-44">
          <Select
            kind="date"
            searchable={false}
            className="w-full"
            placeholder={t('date')}
            value={picked}
            onChange={pick}
            options={ranges}
          />
        </div>
      )}
      {fields && <>
      <DatePicker
        compact
        past
        className={cn('min-w-0', inFilters ? 'sm:w-full sm:px-1' : 'sm:w-44')}
        name={`${idPrefix}From`}
        value={value.from}
        max={value.to || undefined}
        placeholder={t('dateFrom')}
        onChange={(from) => pickDays({ ...value, from })}
      />
      <DatePicker
        compact
        past
        className={cn('min-w-0', inFilters ? 'sm:w-full sm:px-1' : 'sm:w-44')}
        name={`${idPrefix}To`}
        value={value.to}
        min={value.from || undefined}
        placeholder={t('dateTo')}
        onChange={(to) => pickDays({ ...value, to })}
      />
      </>}
      {fields && set && !inFilters && (
        <button
          type="button"
          data-testid={`${idPrefix}-dates-clear`}
          onClick={() => onChange({ from: '', to: '' })}
          className="col-span-2 min-h-11 justify-self-start rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted sm:min-h-0"
        >
          {t('clearDates')}
        </button>
      )}
      {busy && (
        <span
          role="status"
          data-testid={`${idPrefix}-reloading`}
          className="skeleton-appear pointer-events-none absolute inset-x-0 -bottom-1 h-0.5 overflow-hidden rounded-full bg-primary/15"
        >
          <span className="block h-full w-full bg-primary/60 motion-safe:animate-pulse" />
          <span className="sr-only">{t('loading')}</span>
        </span>
      )}
    </div>
  );
}
