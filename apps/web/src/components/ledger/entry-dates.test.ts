import { describe, expect, it } from 'vitest';
import { addedAnotherDay, entryDate } from './entry-dates';

describe('the two dates of a ledger entry (owner 2026-12-28)', () => {
  it('an entry added today for last month says so', () => {
    const e = { occurredOn: '2026-11-20', createdAt: '2026-12-28T11:50:00Z' };
    expect(entryDate(e)).toBe('2026-11-20');
    expect(addedAnotherDay(e)).toBe(true);
  });
  it('one added the same day, or with no day of its own, shows one date', () => {
    expect(addedAnotherDay({ occurredOn: '2026-12-28T00:00:00.000Z', createdAt: '2026-12-28T11:50:00Z' })).toBe(false);
    expect(addedAnotherDay({ occurredOn: null, createdAt: '2026-12-28T11:50:00Z' })).toBe(false);
  });
  it('the day is Cairo’s: after midnight there is the next day, whatever UTC says', () => {
    expect(addedAnotherDay({ occurredOn: '2026-12-29', createdAt: '2026-12-28T22:30:00Z' })).toBe(false);
    expect(addedAnotherDay({ occurredOn: '2026-12-28', createdAt: '2026-12-28T22:30:00Z' })).toBe(true);
  });
});
