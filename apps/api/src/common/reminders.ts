import { businessDay, startOfBusinessDay } from './dates';

/**
 * Something still waiting for a partner is told again every this many days,
 * until someone acts (owner 2026-12-30: "you should keep getting alerts if you
 * did not act"). Samples at a shop (§4) and late instalments (§7, §18) share it.
 */
export const REMIND_AGAIN_DAYS = 7;

/**
 * The instant from which a reminder still counts as recent. One sent before it
 * went `REMIND_AGAIN_DAYS` Cairo days ago or more, so the next is due. By days,
 * not hours: the morning job never slips a day because it ran a minute earlier.
 */
export function remindedRecentlySince(now = new Date()): Date {
  const today = Date.parse(`${businessDay(now)}T00:00:00Z`);
  const oldest = new Date(today - (REMIND_AGAIN_DAYS - 1) * 86_400_000);
  return startOfBusinessDay(oldest.toISOString().slice(0, 10));
}
