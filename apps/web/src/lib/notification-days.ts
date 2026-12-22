import { businessToday } from './dates';

export const DAY_GROUPS = ['today', 'yesterday', 'week', 'earlier'] as const;
export type DayGroup = (typeof DAY_GROUPS)[number];

/** Which heading a notification goes under, by Cairo's calendar and not by hours gone by. */
export function dayGroup(createdAt: string, now: Date = new Date()): DayGroup {
  const day = (d: Date) => Date.parse(`${businessToday(d)}T00:00:00Z`);
  const days = Math.round((day(now) - day(new Date(createdAt))) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return days <= 6 ? 'week' : 'earlier';
}
