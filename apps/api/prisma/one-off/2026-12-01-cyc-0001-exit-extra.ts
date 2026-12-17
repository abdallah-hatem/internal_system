/**
 * One-off, owner 2026-12-01: when Ahmad Eraiby and Mohamed Osama left
 * CYC-2026-0001 on 2026-11-27 the system recorded 32,207.15 each (their share:
 * 27,500 capital + 4,707.15 profit), but they were actually handed 65,250 in
 * all — 417.85 more each ("yes record it, 417.85 each"). That extra left the
 * business's cash and nothing recorded it, so cash on hand read 835.70 high.
 *
 * Recorded as two cycle-1 expenses (`other_expense`, 417.85 EGP each, dated
 * 2026-11-27) through `LedgerService.create`, the New Entry form's own path.
 * Their exit records stay as they are (a fixed share, §8); as a cost recorded
 * after they left it falls only on the three partners still on the cycle.
 * Running it again does nothing.
 *
 *   DATABASE_URL=… npx ts-node --transpile-only \
 *     --compiler-options '{"module":"commonjs"}' \
 *     prisma/one-off/2026-12-01-cyc-0001-exit-extra.ts [--plan] [--production]
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a one-off script owns its own client
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { LedgerService } from '../../src/modules/ledger/ledger.service';
import { assertTarget } from './2026-10-23-cyc-0001-extras.guards';

const CYCLE = 'CYC-2026-0001';
const DAY = '2026-11-27';
const AMOUNT = '417.85';
const WHO = ['Ahmad Eraiby', 'Mohamed Osama'];
const noteFor = (name: string) =>
  `Paid to ${name} above his share when he left ${CYCLE} (32,625 handed over, 32,207.15 his share; owner 2026-12-01)`;

async function main() {
  const argv = process.argv.slice(2);
  const target = assertTarget(process.env.DATABASE_URL, argv);
  const plan = argv.includes('--plan');
  console.log(
    `${CYCLE} exit extra → ${target.db} at ${target.host}${target.production ? ' (PRODUCTION)' : ''}${plan ? ', plan only' : ''}`,
  );
  const prisma = new PrismaClient();
  try {
    const owner = await prisma.user.findFirst({
      where: { role: 'CORE_PARTNER', email: { startsWith: 'abdallah@' } },
      select: { id: true },
    });
    if (!owner) throw new Error('No core partner abdallah@….');
    const cycle = await prisma.importCycle.findFirst({
      where: { code: CYCLE },
      select: { id: true },
    });
    if (!cycle) throw new Error(`${CYCLE} not found.`);
    const exits = await prisma.cycleParticipant.findMany({
      where: { cycleId: cycle.id, exitedOn: { not: null } },
      select: {
        exitPaidEgp: true,
        investor: { select: { partner: { select: { displayName: true } } } },
      },
    });
    const paid = new Map(
      exits.map((e) => [
        e.investor?.partner?.displayName,
        e.exitPaidEgp?.toFixed(2),
      ]),
    );
    if (WHO.some((n) => paid.get(n) !== '32207.15'))
      throw new Error(`Exits do not match: ${JSON.stringify([...paid])}`);

    const ledger = new LedgerService(
      prisma as unknown as PrismaService,
      new AuditService(prisma as unknown as PrismaService),
    );
    for (const name of WHO) {
      const note = noteFor(name);
      const exists = await prisma.financialTransaction.count({
        where: { cycleId: cycle.id, reason: note },
      });
      if (exists) {
        console.log(`${name}: already recorded.`);
        continue;
      }
      console.log(`${name}: expense ${AMOUNT} EGP on ${CYCLE}, dated ${DAY}.`);
      if (plan) continue;
      await ledger.create(
        {
          kind: 'EXPENSE',
          category: 'other_expense',
          amount: AMOUNT,
          currency: 'EGP',
          occurredOn: DAY,
          cycleId: cycle.id,
          note,
        } as never,
        owner.id,
      );
    }
    console.log(plan ? '--plan: nothing written.' : 'Done.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
