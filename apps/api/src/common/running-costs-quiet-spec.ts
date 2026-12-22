import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';

/** The statuses a cycle trades in, its goods paid for and not yet settled. */
const RUNNING = [
  'PREPARING',
  'IN_TRANSIT',
  'ARRIVED_UAE',
  'IN_TRANSIT_TO_EGYPT',
  'ARRIVED_EGYPT',
  'VERIFICATION',
  'SELLING',
] as const;

/**
 * For suites on a throwaway Postgres (CLAUDE.md rule 6). A running cost — an
 * expense with no cycle — waits for its core partners' payouts (§8), whoever
 * they are, so one suite's rent would come off another suite's payout. Before
 * each test: costs with no cycle are parked on a closed cycle of their own,
 * and (`closeSelling`) the cycles other tests left running are closed. Never
 * used outside a test database.
 */
export async function quietRunningCosts(
  prisma: PrismaClient,
  opts: { closeSelling?: boolean } = {},
) {
  if (opts.closeSelling) {
    await prisma.importCycle.updateMany({
      where: { status: { in: [...RUNNING] } },
      data: { status: 'CLOSED' },
    });
  }
  const sink = await prisma.importCycle.create({
    data: {
      code: `PARK-${randomUUID().slice(0, 8)}`,
      originType: 'UAE_DIRECT',
      currency: 'EGP',
      status: 'CLOSED',
    },
  });
  await prisma.$executeRaw`
    UPDATE financial_transactions f SET cycle_id = ${sink.id}::uuid
     WHERE f.cycle_id IS NULL AND f.direction = 'OUTFLOW'`;
}
