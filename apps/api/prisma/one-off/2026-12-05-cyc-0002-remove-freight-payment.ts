/**
 * One-off, owner 2026-12-05: "the last mohamed youssef shipment pay of 1000 aed at
 * 15.1 was wrong he only paid one not so can you remove the last one". On
 * CYC-2026-0002's UAE → Egypt handover, Mohammed Youssef has two payments of
 * 1,000 AED at 15.1: 2026-11-27 (real) and 2026-12-01 (recorded by mistake).
 *
 * 1. Removes the 2026-12-01 payment through `HandoversService.removePayment`
 *    (the app's own path: leg freight re-synced, batches re-costed, audit row).
 *    The 1,000 AED goes back to "still to pay", counted at the Exchange rates
 *    page's rate like the rest.
 * 2. Lowers his contribution 89,400 → 74,300 through
 *    `CyclesService.updateParticipant` (the Funding card's path), because it
 *    had been raised by 15,100 for that payment on 2026-12-01.
 *
 * Refuses unless the payment and the contribution are exactly as expected;
 * running it again does nothing.
 *
 *   DATABASE_URL=… npx ts-node --transpile-only \
 *     --compiler-options '{"module":"commonjs"}' \
 *     prisma/one-off/2026-12-05-cyc-0002-remove-freight-payment.ts [--plan] [--production]
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a one-off script owns its own client
import { PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { CostingService } from '../../src/modules/costing/costing.service';
import { CyclesService } from '../../src/modules/cycles/cycles.service';
import { DeliveriesService } from '../../src/modules/shipping/deliveries.service';
import { HandoversService } from '../../src/modules/shipping/handovers.service';
import type { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { assertTarget } from './2026-10-23-cyc-0001-extras.guards';

const PAYMENT = 'bb0a39b9-e202-4cd7-9b62-a5d6b8c3b3e1';
const NAME = 'Mohammed Youssef';

async function main() {
  const argv = process.argv.slice(2);
  const target = assertTarget(process.env.DATABASE_URL, argv);
  const plan = argv.includes('--plan');
  console.log(
    `CYC-2026-0002 freight payment fix → ${target.db} at ${target.host}${target.production ? ' (PRODUCTION)' : ''}${plan ? ', plan only' : ''}`,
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
    const payment = await prisma.handoverFreightPayment.findUnique({
      where: { id: PAYMENT },
      select: {
        amount: true,
        rateToEgp: true,
        paidOn: true,
        paidBy: { select: { partner: { select: { displayName: true } } } },
      },
    });
    const line = await prisma.cycleParticipant.findFirst({
      where: {
        cycle: { code: 'CYC-2026-0002' },
        partner: { partner: { displayName: NAME } },
      },
      select: { id: true, contributionAmount: true },
    });
    if (!line) throw new Error(`${NAME} is not on CYC-2026-0002.`);
    const contribution = line.contributionAmount.toFixed(2);
    if (!payment && contribution === '74300.00')
      return console.log('Already done. Nothing to do.');
    const facts = [
      payment?.amount.toFixed(2) === '1000.00',
      payment?.rateToEgp.toFixed(4) === '15.1000',
      payment?.paidOn.toISOString().slice(0, 10) === '2026-12-01',
      payment?.paidBy?.partner?.displayName === NAME,
      contribution === '89400.00',
    ];
    if (facts.some((ok) => !ok))
      throw new Error(
        `Starting facts do not match: payment ${JSON.stringify(payment)}, contribution ${contribution}.`,
      );
    console.log(
      `Plan: remove the 2026-12-01 payment (1,000 AED at 15.1 by ${NAME}); contribution ${contribution} → 74,300.00.`,
    );
    if (plan) return console.log('--plan: nothing written.');

    const db = prisma as unknown as PrismaService;
    const audit = new AuditService(db);
    const quiet = new Proxy(
      {},
      { get: () => () => Promise.resolve(undefined) },
    ) as unknown as NotificationsService;
    const costing = new CostingService(db);
    const cycles = new CyclesService(db, audit, quiet, costing);
    const deliveries = new DeliveriesService(db, audit, quiet, costing, cycles);
    const handovers = new HandoversService(
      db,
      audit,
      costing,
      cycles,
      deliveries,
    );
    await handovers.removePayment(PAYMENT, owner.id);
    await cycles.updateParticipant(
      line.id,
      { contributionAmount: 74300 },
      owner.id,
    );
    console.log('Done.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
