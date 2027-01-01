// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; money in EGP must not become a float
import { Prisma } from '@prisma/client';
import { badRequest } from './api-error';
import { recordContributionChange } from './contribution-ledger';
import { stillOwedIntoRemainder } from './cycle-remainder';
import { formatMoney } from './money';
import {
  accountPots,
  assertCycleCovers,
  lockAccounts,
  STANDING_MOVEMENT,
} from './partner-account';
import { putInByParticipant } from './remainder-reads';

/**
 * Money drawn from partners' accounts into a cycle, and put back
 * (BUSINESS_LOGIC §8, owner 2026-10-25; one definition, CLAUDE.md §11).
 *
 * Two callers: the Funding card's contribution
 * (`PartnerAccountsService.contribute` / `reverse`), and a handover's freight
 * paid from the partners' accounts (§2, owner 2027-01-01: "is there a way to
 * take the 1000 from our account equally so maybe 2 or three accounts"). The
 * second is exactly the first followed by the business paying the forwarder —
 * his contribution goes up, `contribution` comes in, and the payment's own
 * `shipping_payment` goes out — so shared cash does not move and each one's
 * share of the cycle's funding does. Its movements name the payment
 * (`freightPaymentId`), which is what puts the money back when the payment is
 * undone or corrected.
 *
 * Both run inside the caller's transaction, which already holds the cycle's
 * lock and has refused a cycle whose funding cannot change.
 */

type Db = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** A core partner's line on a cycle, as both callers read it. */
export const CORE_LINES = {
  where: {
    participantType: 'CORE_PARTNER',
    partnerUserId: { not: null },
  },
  include: {
    partner: {
      select: { email: true, partner: { select: { displayName: true } } },
    },
  },
  orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
} satisfies Prisma.CycleParticipantFindManyArgs;

export type CoreLine = Prisma.CycleParticipantGetPayload<{
  include: (typeof CORE_LINES)['include'];
}>;

export const coreLineName = (p: CoreLine) =>
  p.partner?.partner?.displayName ?? p.partner?.email ?? '';

/** The refusal of a partner who has no line on the cycle. */
export const partnerNotOnCycle = (cycleCode: string) =>
  badRequest(
    'PARTNER_NOT_ON_CYCLE',
    `That partner is not on cycle ${cycleCode}; add him to the cycle first.`,
    { cycle: cycleCode },
  );

/**
 * Draw each line's amount from its partner's account into the cycle. All or
 * nothing: one account that cannot cover its line refuses the lot, before
 * anything is written.
 */
export async function drawFromAccounts(
  tx: Db,
  input: {
    cycle: { id: string; code: string; kind: string };
    lines: { participant: CoreLine; amount: Prisma.Decimal }[];
    /** The Cairo day, YYYY-MM-DD. */
    day: string;
    note: string | null;
    actorId: string;
    /** Drawn to pay this handover freight payment: its cash in is dated the day it was paid, as its cash out is. */
    freightPaymentId?: string;
  },
) {
  const { cycle, day, note, actorId, freightPaymentId } = input;
  const lines = input.lines.filter((l) => l.amount.gt(0));
  const users = lines.map((l) => l.participant.partnerUserId!);
  await lockAccounts(tx, users);
  // Each share comes from this cycle's own advances and untied money, never
  // another cycle's advance (owner 2026-10-26) — whatever the client sent: it
  // names no pot, the server decides.
  const pots = await accountPots(tx, users);
  for (const l of lines) {
    assertCycleCovers({
      pots: pots.get(l.participant.partnerUserId!)!,
      cycleId: cycle.id,
      cycleCode: cycle.code,
      amount: l.amount,
      partner: coreLineName(l.participant),
    });
  }

  const out: {
    partnerUserId: string;
    name: string;
    amountEgp: string;
    movementId: string;
  }[] = [];
  // A remainder's share still owed (§8, 2026-12-01): what is paid in arrives
  // against his fixed share, never above it.
  const arrived =
    cycle.kind === 'REMAINDER'
      ? await putInByParticipant(
          tx,
          lines.map((l) => l.participant.id),
        )
      : null;
  // Read under the lock, not taken from the caller's row: correcting a freight
  // payment puts the old money back first, which has just lowered it.
  const current = new Map(
    (
      await tx.cycleParticipant.findMany({
        where: { id: { in: lines.map((l) => l.participant.id) } },
        select: { id: true, contributionAmount: true },
      })
    ).map((r) => [r.id, D(r.contributionAmount)]),
  );
  for (const l of lines) {
    const name = coreLineName(l.participant);
    const contributed = current.get(l.participant.id) ?? D(0);
    let before: Prisma.Decimal;
    if (arrived) {
      before = arrived.get(l.participant.id) ?? D(0);
      const owed = stillOwedIntoRemainder(contributed, before);
      if (l.amount.gt(owed)) {
        throw badRequest(
          'REMAINDER_PAID_IN_MORE_THAN_OWED',
          `${name} owes ${formatMoney(owed)} EGP into ${cycle.code}; ${formatMoney(l.amount)} EGP is more than that.`,
          {
            partner: name,
            cycle: cycle.code,
            owed: formatMoney(owed),
            amount: formatMoney(l.amount),
          },
        );
      }
    } else {
      before = contributed;
      await tx.cycleParticipant.update({
        where: { id: l.participant.id },
        data: { contributionAmount: before.add(l.amount) },
      });
    }
    await recordContributionChange(tx, {
      cycleId: cycle.id,
      cycleCode: cycle.code,
      participantId: l.participant.id,
      before,
      after: before.add(l.amount),
      isInvestor: false,
      actorId,
      ...(freightPaymentId ? { occurredOn: dayDate(day) } : {}),
    });
    const m = await tx.partnerAccountMovement.create({
      data: {
        partnerUserId: l.participant.partnerUserId!,
        kind: 'CONTRIBUTION',
        amount: l.amount,
        amountEgp: l.amount,
        occurredOn: dayDate(day),
        cycleId: cycle.id,
        participantId: l.participant.id,
        freightPaymentId: freightPaymentId ?? null,
        note,
        createdBy: actorId,
      },
    });
    out.push({
      partnerUserId: l.participant.partnerUserId!,
      name,
      amountEgp: l.amount.toFixed(2),
      movementId: m.id,
    });
  }
  return out;
}

/**
 * Put a contribution drawn from an account back into it: the partner's line
 * and the ledger go down by it and the movement is marked reversed (§9: the
 * row stays). Refused when his contribution was since lowered by hand below
 * what this put in (`CONTRIBUTION_ALREADY_LOWERED`).
 */
export async function putBackIntoAccount(
  tx: Db,
  input: {
    movement: {
      id: string;
      amountEgp: Prisma.Decimal;
      occurredOn: Date;
      freightPaymentId: string | null;
    };
    cycle: { id: string; code: string; kind: string };
    participantId: string;
    partner: string;
    reason: string;
    actorId: string;
  },
) {
  const { movement: m, cycle, participantId, actorId } = input;
  let before: Prisma.Decimal;
  if (cycle.kind === 'REMAINDER') {
    // A share still owed into a remainder, paid in from his account (§8,
    // 2026-12-01): taking it back leaves his share as it was and the ledger's
    // put-in lower — owed again.
    before =
      (await putInByParticipant(tx, [participantId])).get(participantId) ??
      D(0);
  } else {
    // Read now, not handed in: several drawn for one payment are put back one
    // after another.
    const line = await tx.cycleParticipant.findUniqueOrThrow({
      where: { id: participantId },
      select: { contributionAmount: true },
    });
    before = D(line.contributionAmount);
    if (before.lt(m.amountEgp)) {
      throw badRequest(
        'CONTRIBUTION_ALREADY_LOWERED',
        `${input.partner}'s contribution to ${cycle.code} is ${formatMoney(before)} EGP, less than the ${formatMoney(m.amountEgp)} EGP this entry put in; it was lowered by hand.`,
        {
          cycle: cycle.code,
          contribution: formatMoney(before),
          amount: formatMoney(m.amountEgp),
        },
      );
    }
    await tx.cycleParticipant.update({
      where: { id: participantId },
      data: { contributionAmount: before.sub(m.amountEgp) },
    });
  }
  await recordContributionChange(tx, {
    cycleId: cycle.id,
    cycleCode: cycle.code,
    participantId,
    before,
    after: before.sub(m.amountEgp),
    isInvestor: false,
    actorId,
    ...(m.freightPaymentId ? { occurredOn: m.occurredOn } : {}),
  });
  return tx.partnerAccountMovement.update({
    where: { id: m.id },
    data: {
      reversedAt: new Date(),
      reversedBy: actorId,
      reversalReason: input.reason.trim(),
      // Let go of the payment, which may be deleted next; the reason says
      // which it was.
      freightPaymentId: null,
    },
    include: { cycle: { select: { id: true, code: true } } },
  });
}

/** What was drawn from accounts to pay a freight payment, and still stands. */
export function drawnFor(tx: Db, freightPaymentId: string) {
  return tx.partnerAccountMovement.findMany({
    where: { freightPaymentId, ...STANDING_MOVEMENT },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      cycle: { select: { id: true, code: true, kind: true } },
      partner: {
        select: { email: true, partner: { select: { displayName: true } } },
      },
    },
  });
}
