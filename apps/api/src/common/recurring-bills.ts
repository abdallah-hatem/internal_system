import type { Prisma } from '@prisma/client';
import { REMIND_AGAIN_DAYS } from './reminders';
import { addDays } from './samples';

/**
 * Bills that come again (BUSINESS_LOGIC §9, owner 2027-01-01: "for the server
 * rent i need a reminder"). Days are Cairo calendar days, YYYY-MM-DD.
 */

export const BILL_EVERY = ['MONTH', 'YEAR'] as const;
export type BillEvery = (typeof BILL_EVERY)[number];

/** How many days before its day the partners are first told. */
export const BILL_REMIND_BEFORE = [0, 1, 3, 7, 14] as const;

/** A next day further off than this, either way, is a slip of the keyboard. */
export const BILL_MAX_DAYS_AWAY = 400;

const two = (n: number) => String(n).padStart(2, '0');

/** The day after `dueOn` this bill falls due: the same day of the next month or year, or that month's last. */
export function nextDueDay(
  dueOn: string,
  every: BillEvery,
  dueDay: number,
): string {
  const [y, m] = dueOn.split('-').map(Number);
  const months = y * 12 + (m - 1) + (every === 'YEAR' ? 12 : 1);
  const year = Math.floor(months / 12);
  const month = (months % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${two(month)}-${two(Math.min(dueDay, last))}`;
}

export interface BillClock {
  nextDueOn: string;
  remindDaysBefore: number;
  /** The day the partners were last told about this bill; null, never. */
  remindedOn: string | null;
}

/** From this day a bill is something to act on. */
export const billShowsFrom = (b: Omit<BillClock, 'remindedOn'>) =>
  addDays(b.nextDueOn, -b.remindDaysBefore);

/**
 * Whether the partners are told today: on the first day of the notice, again
 * on the day itself, and every week after that until it is paid (the rule
 * every other reminder keeps, `common/reminders.ts`). By "on or after", so a
 * morning the job did not run is made up the next.
 */
export function billReminderDue(b: BillClock, today: string): boolean {
  const from = billShowsFrom(b);
  if (today < from) return false;
  const told = b.remindedOn;
  if (told === null || told < from) return true;
  if (today >= b.nextDueOn && told < b.nextDueOn) return true;
  return addDays(told, REMIND_AGAIN_DAYS) <= today;
}

type Tx = Prisma.TransactionClient;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * An expense that paid a bill was undone in the ledger: that day is not paid,
 * so the bill falls due on it again. When a later day was paid since, the
 * bill stays where it is (GUESS §9): nothing says the older one is still owed.
 */
export async function reopenBillPaidBy(tx: Tx, ledgerTransactionId: string) {
  const paid = await tx.recurringBillPayment.findUnique({
    where: { ledgerTransactionId },
    include: { bill: true },
  });
  if (!paid || paid.undoneAt) return;
  await tx.recurringBillPayment.update({
    where: { id: paid.id },
    data: { undoneAt: new Date() },
  });
  const { bill } = paid;
  const after = nextDueDay(
    dayOf(paid.dueOn),
    bill.every as BillEvery,
    bill.dueDay,
  );
  if (dayOf(bill.nextDueOn) !== after) return;
  await tx.recurringBill.update({
    where: { id: bill.id },
    data: { nextDueOn: paid.dueOn, remindedOn: null },
  });
}
