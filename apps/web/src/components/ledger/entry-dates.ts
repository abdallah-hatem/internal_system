import { businessToday } from '@/lib/dates';

interface EntryDates {
  occurredOn?: string | null;
  createdAt: string;
}

/** The day an entry shows: the day the money moved, else when it was recorded. */
export const entryDate = (e: EntryDates) => e.occurredOn ?? e.createdAt;

/**
 * Recorded on another day than the one it is for. The list shows the day an
 * entry was added (owner 2026-12-28); one that is for another day says which,
 * or a list filtered to November would show rows that only say December.
 */
export const addedAnotherDay = (e: EntryDates) =>
  !!e.occurredOn && e.occurredOn.slice(0, 10) !== businessToday(new Date(e.createdAt));
