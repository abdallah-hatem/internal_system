/**
 * One-off, owner 2026-12-02: CYC-2026-0001's main-part settlement was marked
 * paid on 2026-12-01, but nobody was handed the money ("please reverse, the I
 * got paid that i pressed, because no one got paid"). Each partner's payout
 * should instead stay in his running account as money the business owes him.
 *
 * This reverses that PAID settlement through `SettlementsService.reverse`
 * (the Reverse button's own path: reversing ledger rows, left-in amounts taken
 * back off the remainder, audit row). The owner then calculates, approves and
 * marks it paid again with "leave in account" ticked for all three partners.
 * Refuses unless exactly one PAID settlement exists on CYC-2026-0001.
 *
 *   DATABASE_URL=… npx ts-node --transpile-only \
 *     --compiler-options '{"module":"commonjs"}' \
 *     prisma/one-off/2026-12-02-cyc-0001-reverse-payout.ts [--plan] [--production]
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a one-off script owns its own client
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { SettlementsService } from '../../src/modules/settlements/settlements.service';
import { assertTarget } from './2026-10-23-cyc-0001-extras.guards';

const REASON =
  'Marked paid by mistake on 2026-12-01: nobody was handed the money; each payout is to stay in the partner’s running account (owner, 2026-12-02)';

async function main() {
  const argv = process.argv.slice(2);
  const target = assertTarget(process.env.DATABASE_URL, argv);
  const plan = argv.includes('--plan');
  console.log(
    `Reverse CYC-2026-0001 payout → ${target.db} at ${target.host}${target.production ? ' (PRODUCTION)' : ''}${plan ? ', plan only' : ''}`,
  );
  // Across the network: the API's own transaction limits there.
  const prisma = new PrismaClient({
    transactionOptions: { timeout: 15_000, maxWait: 10_000 },
  });
  try {
    const owner = await prisma.user.findFirst({
      where: { role: 'CORE_PARTNER', email: { startsWith: 'abdallah@' } },
      select: { id: true },
    });
    if (!owner) throw new Error('No core partner abdallah@….');
    const paid = await prisma.settlement.findMany({
      where: { cycle: { code: 'CYC-2026-0001' }, status: 'PAID' },
      select: { id: true, paidAt: true },
    });
    if (paid.length !== 1)
      throw new Error(
        `Expected one PAID settlement on CYC-2026-0001, found ${paid.length}.`,
      );
    console.log(
      `Plan: reverse settlement ${paid[0].id} (paid ${paid[0].paidAt?.toISOString()}).`,
    );
    if (plan) return console.log('--plan: nothing written.');
    const db = prisma as unknown as PrismaService;
    await new SettlementsService(db, new AuditService(db)).reverse(
      paid[0].id,
      REASON,
      owner.id,
    );
    const after = await prisma.settlement.findUnique({
      where: { id: paid[0].id },
      select: { status: true },
    });
    console.log(`Done: settlement is ${after?.status}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
