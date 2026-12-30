import { startOfBusinessDay } from './dates';
import { remindedRecentlySince } from './reminders';

describe('told again every 7 days', () => {
  const at = (day: string, hour: number, minute = 0) =>
    new Date(startOfBusinessDay(day).getTime() + (hour * 60 + minute) * 60_000);
  const recent = (sent: Date, now: Date) => sent >= remindedRecentlySince(now);

  it('six days later is still recent, seven is not, whatever the hour of either', () => {
    for (const hour of [0, 7, 23]) {
      expect(recent(at('2026-12-01', 0), at('2026-12-07', hour))).toBe(true);
      expect(recent(at('2026-12-01', 23, 59), at('2026-12-08', hour))).toBe(
        false,
      );
    }
  });

  it('counts Cairo days across both clock changes', () => {
    for (const [sent, sixth, seventh] of [
      ['2026-04-20', '2026-04-26', '2026-04-27'],
      ['2026-10-26', '2026-11-01', '2026-11-02'],
    ]) {
      expect(recent(at(sent, 0), at(sixth, 22))).toBe(true);
      expect(recent(at(sent, 22), at(seventh, 0))).toBe(false);
    }
  });
});
