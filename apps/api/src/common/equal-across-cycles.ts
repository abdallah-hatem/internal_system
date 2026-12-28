// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';

/**
 * The partners equal over every cycle, not only within one (§8, owner
 * 2026-12-28: "if maybe i am short in money from cyc2 i can pay more towards
 * cyc-3 … so at the end we all pay equally accross everything").
 *
 * Profit does not move with any of this: a counted cycle has an equal agreed
 * split, and capital goes back to whoever put it in.
 */

/** Why an open cycle is not counted. */
export type LeftOutReason =
  /** The open rest of a settled cycle: its capital was fixed when it was kept open. */
  | 'REMAINDER'
  /** A partner of today is not on it (CYC-2026-0001 before Mohammed Youssef joined). */
  | 'NOT_ALL_PARTNERS'
  /** Its profit is not shared equally, so what each puts in was agreed otherwise. */
  | 'NOT_EQUAL_SPLIT';

/** Whether a cycle counts, from who is on it and how it splits; null when it does. */
export function leftOutOf(args: {
  kind: string;
  /** Today's active core partners. */
  partnerIds: string[];
  /** The core partners on the cycle. */
  onCycle: string[];
  splitIsEqual: boolean;
}): LeftOutReason | null {
  if (args.kind === 'REMAINDER') return 'REMAINDER';
  if (args.partnerIds.some((id) => !args.onCycle.includes(id)))
    return 'NOT_ALL_PARTNERS';
  return args.splitIsEqual ? null : 'NOT_EQUAL_SPLIT';
}

/**
 * How `need` is paid so the totals come out as level as it can make them:
 * whoever has put in least pays first, up to the next one, then together.
 * Nobody is asked to take money out, so a small need may leave the ones ahead
 * still ahead. The parts add up to `need` to the piastre; the odd piastres go
 * to the earlier of those paying. Nothing to pay is zero for everyone.
 */
export function evenUp(
  need: Prisma.Decimal.Value,
  totals: Prisma.Decimal.Value[],
): Prisma.Decimal[] {
  const D = Prisma.Decimal;
  const cents = new D(need).mul(100);
  if (!cents.isInteger()) throw new Error(`Cannot split ${String(need)}`);
  if (cents.lte(0) || totals.length === 0) return totals.map(() => new D(0));
  const put = totals.map((t) => new D(t).mul(100).round());
  const order = put
    .map((_, i) => i)
    .sort((a, b) => put[a].comparedTo(put[b]) || a - b);
  // The most people who can share it with nobody above the level they reach.
  let paying = 1;
  let sum = put[order[0]];
  while (
    paying < order.length &&
    cents.add(sum).gt(put[order[paying]].mul(paying))
  ) {
    sum = sum.add(put[order[paying]]);
    paying += 1;
  }
  const payers = order.slice(0, paying).sort((a, b) => a - b);
  const level = cents.add(sum).divToInt(paying);
  let odd = cents.add(sum).sub(level.mul(paying)).toNumber();
  const out = put.map(() => new D(0));
  for (const i of payers) {
    out[i] = level
      .sub(put[i])
      .add(odd > 0 ? 1 : 0)
      .div(100);
    odd -= 1;
  }
  return out;
}
