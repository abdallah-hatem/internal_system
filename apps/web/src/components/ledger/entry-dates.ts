import { businessToday } from '@/lib/dates';

interface EntryDates {
  occurredOn?: string | null;
  createdAt: string;
}

/** The day an entry shows: the day the money moved, else when it was recorded. */
export const entryDate = (e: EntryDates) => e.occurredOn ?? e.createdAt;

/**
 * Recorded on another day than the one it shows. The list is in the order of
 * the dates it shows (§9, owner 2026-12-28), so an entry added late says when
 * it was added: otherwise it would sit among older ones unnoticed.
 */
export const addedAnotherDay = (e: EntryDates) =>
  !!e.occurredOn && e.occurredOn.slice(0, 10) !== businessToday(new Date(e.createdAt));
