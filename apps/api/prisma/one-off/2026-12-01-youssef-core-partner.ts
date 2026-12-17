/**
 * One-off, owner 2026-12-01: "make mohammed youssef a 4th partner, he joined".
 *
 * Until now he was a temporary investor (created 2026-11-20 for CYC-2026-0002,
 * contribution 89,400, agreed split 25% each). This makes him a core partner,
 * the fourth, in one transaction under the cycle's lock:
 *
 *  - his login's role TEMP_INVESTOR → CORE_PARTNER (status stays ACTIVE; his
 *    email is still the made-up investor one, so he cannot sign in until a real
 *    email and password are set);
 *  - his partner record's day (`partners.created_at`, what running costs read
 *    as the day a partner joined) moves to now: he shares running costs dated
 *    from 2026-12-01, none before (GUESS: "he joined" read as today; §8 "a
 *    partner who joins after a cost's day owes nothing of it");
 *  - his CYC-2026-0002 line becomes a core-partner line: participant type
 *    CORE_PARTNER, `partner_user_id` him, `investor_user_id` and the investor
 *    fee cleared. Contribution 89,400 and the 25% split are unchanged, so no
 *    ledger row moves and nobody's profit changes.
 *
 * His three freight payments on leg 2 stay as they are: named as his, no debt
 * (they are his contribution). Only payments recorded from now on, naming him,
 * become money the business owes him, as for any partner (§18).
 *
 * Refuses unless every starting fact matches; running it again does nothing.
 *
 *   DATABASE_URL=… npx ts-node --transpile-only \
 *     --compiler-options '{"module":"commonjs"}' \
 *     prisma/one-off/2026-12-01-youssef-core-partner.ts [--plan] [--production]
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a one-off script owns its own client
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { lockCycle } from '../../src/common/shipment-load';
import { assertTarget } from './2026-10-23-cyc-0001-extras.guards';

const NAME = 'Mohammed Youssef';
const CYCLE = 'CYC-2026-0002';

async function main() {
  const argv = process.argv.slice(2);
  const target = assertTarget(process.env.DATABASE_URL, argv);
  const plan = argv.includes('--plan');
  console.log(
    `${NAME} → core partner → ${target.db} at ${target.host}${target.production ? ' (PRODUCTION)' : ''}${plan ? ', plan only' : ''}`,
  );
  const prisma = new PrismaClient();
  try {
    const owner = await prisma.user.findFirst({
      where: { role: 'CORE_PARTNER', email: { startsWith: 'abdallah@' } },
      select: { id: true },
    });
    if (!owner) throw new Error('No core partner abdallah@….');
    const partner = await prisma.partner.findFirst({
      where: { displayName: NAME },
      include: { user: { select: { id: true, role: true, status: true } } },
    });
    if (!partner) throw new Error(`No one called ${NAME}.`);
    const userId = partner.user.id;
    const lines = await prisma.cycleParticipant.findMany({
      where: { OR: [{ investorUserId: userId }, { partnerUserId: userId }] },
      include: { cycle: { select: { id: true, code: true, status: true } } },
    });
    if (
      partner.user.role === 'CORE_PARTNER' &&
      lines.every((l) => l.participantType === 'CORE_PARTNER')
    )
      return console.log(
        'Already a core partner on every cycle he is on. Nothing to do.',
      );

    const line = lines[0];
    const facts = [
      partner.user.role === 'TEMP_INVESTOR',
      partner.user.status === 'ACTIVE',
      partner.active,
      lines.length === 1,
      line?.cycle.code === CYCLE,
      line?.participantType === 'TEMP_INVESTOR',
      line?.exitedOn === null,
      line?.contributionAmount.toFixed(2) === '89400.00',
      line?.customProfitPct?.toFixed(2) === '25.00',
      [
        'PREPARING',
        'IN_TRANSIT',
        'ARRIVED_UAE',
        'IN_TRANSIT_TO_EGYPT',
        'ARRIVED_EGYPT',
        'VERIFICATION',
        'SELLING',
      ].includes(line?.cycle.status ?? ''),
    ];
    if (facts.some((ok) => !ok))
      throw new Error(
        `Starting facts do not match: role ${partner.user.role}, status ${partner.user.status}, active ${partner.active}, ` +
          `lines ${lines.map((l) => `${l.cycle.code}/${l.participantType}/${l.contributionAmount.toFixed(2)}/${l.customProfitPct?.toFixed(2)}/${l.cycle.status}`).join(', ')}`,
      );
    const settlements = await prisma.settlement.count({
      where: { cycleId: line.cycle.id },
    });
    if (settlements)
      throw new Error(`${CYCLE} has ${settlements} settlement(s); refusing.`);

    console.log(
      `Plan: role TEMP_INVESTOR → CORE_PARTNER; joined ${partner.createdAt.toISOString()} → now; ` +
        `${CYCLE} line → CORE_PARTNER (contribution 89,400 and 25% unchanged).`,
    );
    if (plan) return console.log('--plan: nothing written.');

    const now = new Date();
    const after = await prisma.$transaction(async (tx) => {
      await lockCycle(tx, line.cycle.id);
      await tx.user.update({
        where: { id: userId },
        data: { role: 'CORE_PARTNER' },
      });
      await tx.partner.update({
        where: { id: partner.id },
        data: { createdAt: now },
      });
      return tx.cycleParticipant.update({
        where: { id: line.id },
        data: {
          participantType: 'CORE_PARTNER',
          partnerUserId: userId,
          investorUserId: null,
          investorFeePct: null,
        },
      });
    });
    const audit = new AuditService(prisma as unknown as PrismaService);
    await audit.log({
      actorUserId: owner.id,
      action: 'UPDATE',
      entityType: 'User',
      entityId: userId,
      beforeJson: { role: 'TEMP_INVESTOR', joined: partner.createdAt },
      afterJson: {
        role: 'CORE_PARTNER',
        joined: now,
        reason: 'Joined as the fourth core partner (owner, 2026-12-01)',
      },
    });
    await audit.log({
      actorUserId: owner.id,
      action: 'UPDATE_PARTICIPANT',
      entityType: 'CycleParticipant',
      entityId: line.id,
      beforeJson: line,
      afterJson: after,
    });
    console.log(
      `Done: ${NAME} is a core partner; ${CYCLE} line ${line.id} is a core-partner line.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
