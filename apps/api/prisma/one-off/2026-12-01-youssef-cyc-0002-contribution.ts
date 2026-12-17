/**
 * One-off, owner 2026-12-01: Mohammed Youssef paid a further 1,000 AED at 15.1
 * (15,100 EGP) of CYC-2026-0002's leg 2 freight, recorded as a freight payment
 * he paid. Naming an investor as payer adds nothing to his contribution (§18,
 * "a name only"), and this time the contribution was not raised by hand as it
 * was on 27 Nov, so it read 74,300 against 89,400 he has paid (59,200 + 15,100
 * + 15,100). The owner: "yes fix it of course".
 *
 * Goes through `CyclesService.updateParticipant`, the Funding card's own path
 * (cycle lock, funding-open check, contribution ledger row, audit). Refuses
 * unless his contribution is exactly 74,300 and his three freight payments
 * add up to 89,400; running it again does nothing.
 *
 *   DATABASE_URL=… npx ts-node --transpile-only \
 *     --compiler-options '{"module":"commonjs"}' \
 *     prisma/one-off/2026-12-01-youssef-cyc-0002-contribution.ts [--plan] [--production]
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a one-off script owns its own client
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { CyclesService } from '../../src/modules/cycles/cycles.service';
import type { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { assertTarget } from './2026-10-23-cyc-0001-extras.guards';

const CYCLE = 'CYC-2026-0002';
const BEFORE = '74300.00';
const AFTER = 89400;

async function main() {
  const argv = process.argv.slice(2);
  const target = assertTarget(process.env.DATABASE_URL, argv);
  const plan = argv.includes('--plan');
  console.log(
    `${CYCLE} investor contribution → ${target.db} at ${target.host}${target.production ? ' (PRODUCTION)' : ''}${plan ? ', plan only' : ''}`,
  );
  const prisma = new PrismaClient();
  try {
    const owner = await prisma.user.findFirst({
      where: { role: 'CORE_PARTNER', email: { startsWith: 'abdallah@' } },
      select: { id: true },
    });
    if (!owner) throw new Error('No core partner abdallah@….');
    const participant = await prisma.cycleParticipant.findFirst({
      where: { cycle: { code: CYCLE }, participantType: 'TEMP_INVESTOR' },
      select: { id: true, investorUserId: true, contributionAmount: true },
    });
    if (!participant?.investorUserId)
      throw new Error(`No investor on ${CYCLE}.`);
    const now = participant.contributionAmount.toFixed(2);
    if (now === AFTER.toFixed(2))
      return console.log(`Already ${now}. Nothing to do.`);
    const paid = await prisma.handoverFreightPayment.aggregate({
      where: {
        paidByUserId: participant.investorUserId,
        handover: { leg: { cycle: { code: CYCLE } } },
      },
      _sum: { amountEgp: true },
    });
    const paidEgp = paid._sum.amountEgp?.toFixed(2);
    if (now !== BEFORE || paidEgp !== AFTER.toFixed(2))
      throw new Error(
        `Starting facts do not match: contribution ${now}, freight he paid ${paidEgp}.`,
      );
    console.log(
      `Plan: contribution ${now} → ${AFTER.toFixed(2)} (his freight payments: ${paidEgp}).`,
    );
    if (plan) return console.log('--plan: nothing written.');

    const db = prisma as unknown as PrismaService;
    const cycles = new CyclesService(
      db,
      new AuditService(db),
      null as unknown as NotificationsService,
    );
    await cycles.updateParticipant(
      participant.id,
      { contributionAmount: AFTER },
      owner.id,
    );
    console.log(`Done: contribution is ${AFTER.toFixed(2)}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
