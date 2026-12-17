/**
 * One-off, owner 2026-12-01: "record 1 Y headset as lost also" … "the lost was
 * y30". The last Y30 Headset on CYC-2026-0001's shelf is gone, recorded like
 * the Q58 Max the night before: Mark damaged on its batch, 1 unit, dated
 * 2026-11-01 with the same note («ضاع في الشحن»), through
 * `StockDamagesService.mark` (cycle and batch locks, the WRITE_OFF movement,
 * the audit row). Its landed cost becomes a loss of cycle 1, borne by the
 * three partners still on it. The low-stock push is not sent from here.
 * Refuses unless the batch still holds exactly that one unit; running it again
 * does nothing.
 *
 *   DATABASE_URL=… npx ts-node --transpile-only \
 *     --compiler-options '{"module":"commonjs"}' \
 *     prisma/one-off/2026-12-01-cyc-0001-y30-lost.ts [--plan] [--production]
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a one-off script owns its own client
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { StockDamagesService } from '../../src/modules/inventory/stock-damages.service';
import type { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { assertTarget } from './2026-10-23-cyc-0001-extras.guards';

const BATCH = '2ee4dab2-054c-4bfd-b2e1-bdb22e7efdb9'; // Y30 Headset, CYC-2026-0001
const NOTE = 'ضاع في الشحن';
const DAY = '2026-11-01';

async function main() {
  const argv = process.argv.slice(2);
  const target = assertTarget(process.env.DATABASE_URL, argv);
  const plan = argv.includes('--plan');
  console.log(
    `Y30 lost → ${target.db} at ${target.host}${target.production ? ' (PRODUCTION)' : ''}${plan ? ', plan only' : ''}`,
  );
  // Production is across the network: the API's own transaction limits there (prisma.service NETWORKED_TRANSACTION).
  const prisma = new PrismaClient({
    transactionOptions: { timeout: 15_000, maxWait: 10_000 },
  });
  try {
    const owner = await prisma.user.findFirst({
      where: { role: 'CORE_PARTNER', email: { startsWith: 'abdallah@' } },
      select: { id: true },
    });
    if (!owner) throw new Error('No core partner abdallah@….');
    const batch = await prisma.inventoryBatch.findUnique({
      where: { id: BATCH },
      select: {
        remainingQty: true,
        saleableQty: true,
        landedUnitCostEgp: true,
        product: { select: { name: true } },
        cycle: { select: { code: true } },
      },
    });
    if (!batch) throw new Error('Batch not found.');
    const done = await prisma.stockDamage.count({
      where: { batchId: BATCH, undoneAt: null },
    });
    if (done) return console.log('Already marked. Nothing to do.');
    const facts = [
      batch.product.name === 'Y30 Headset',
      batch.cycle.code === 'CYC-2026-0001',
      batch.remainingQty.toFixed(0) === '1',
      batch.saleableQty.toFixed(0) === '1',
    ];
    if (facts.some((ok) => !ok))
      throw new Error(
        `Starting facts do not match: ${batch.product.name} ${batch.cycle.code} remaining ${batch.remainingQty.toString()} saleable ${batch.saleableQty.toString()}`,
      );
    console.log(
      `Plan: mark 1 × ${batch.product.name} (${batch.cycle.code}) damaged on ${DAY}, cost ${batch.landedUnitCostEgp.toFixed(2)} EGP.`,
    );
    if (plan) return console.log('--plan: nothing written.');
    const db = prisma as unknown as PrismaService;
    const quiet = new Proxy(
      {},
      { get: () => () => Promise.resolve(undefined) },
    ) as unknown as NotificationsService;
    const svc = new StockDamagesService(db, new AuditService(db), quiet);
    await svc.mark(BATCH, { qty: 1, damagedOn: DAY, note: NOTE }, owner.id);
    console.log('Done.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
