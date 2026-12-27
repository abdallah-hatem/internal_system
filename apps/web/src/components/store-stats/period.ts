import type { DayRange } from '@/components/ui/date-range-filter';

/** What the page can be read for (BUSINESS_LOGIC §25). The week is the last seven days, today with them. */
export const PERIODS = ['today', 'yesterday', 'week', 'month', 'custom'] as const;
export type Period = (typeof PERIODS)[number];
export const DEFAULT_PERIOD: Period = 'week';

const DAY = 86_400_000;
const back = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10);
const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

/** The two chosen days, in order and complete; null when the address holds none the API would take. */
function chosen({ from, to }: DayRange): DayRange | null {
  const days = { from: from || to, to: to || from };
  return isDay(days.from) && isDay(days.to) && days.from <= days.to ? days : null;
}

/** The period an address names. One it cannot mean is the default. */
export function periodOf(name: string | null, days: DayRange): Period {
  if (name === 'custom' || (!name && (days.from || days.to))) return chosen(days) ? 'custom' : DEFAULT_PERIOD;
  return PERIODS.find((p) => p === name) ?? DEFAULT_PERIOD;
}

/** Its days in Cairo, both included. */
export function daysOf(period: Period, today: string, days: DayRange): DayRange {
  switch (period) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: back(today, 1), to: back(today, 1) };
    case 'month':
      return { from: back(today, 29), to: today };
    case 'custom':
      return chosen(days) ?? daysOf(DEFAULT_PERIOD, today, days);
    default:
      return { from: back(today, 6), to: today };
  }
}

export const dayCount = ({ from, to }: DayRange) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
