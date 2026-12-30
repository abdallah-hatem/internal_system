import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { LendersService } from './lenders.service';

/**
 * A late repayment to a friend who paid for us (§18) is told to the partners,
 * and again every 7 days while it is owed (owner 2026-12-30), like a shop's.
 */
describe('a late repayment to a lender', () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
  const world = (cleared: number) => {
    const sent: {
      userId: string;
      eventType: string;
      payloadJson: unknown;
      createdAt: Date;
    }[] = [];
    const prisma = {
      lenderPlan: {
        findMany: () =>
          Promise.resolve([
            {
              id: 'plan',
              financingId: 'f',
              agreedOn: daysAgo(60),
              instalments: [
                { id: 'i1', sequence: 1, dueOn: daysAgo(30), amount: 500 },
              ],
              financing: {
                lenderId: 'l',
                currency: 'USD',
                lender: { name: 'Friend' },
                purchaseOrder: { reference: 'PO-1' },
                handover: null,
                repayments: cleared ? [{ paidOn: daysAgo(2), cleared }] : [],
              },
            },
          ]),
      },
      user: { findMany: () => Promise.resolve([{ id: 'p1' }, { id: 'p2' }]) },
      notification: {
        findMany: ({ where }: { where: { createdAt: { gte: Date } } }) =>
          Promise.resolve(
            sent.filter((n) => n.createdAt >= where.createdAt.gte),
          ),
      },
    } as unknown as PrismaService;
    const notifications = {
      createForMultipleUsers: (
        ids: string[],
        e: { eventType: string; payload: unknown },
      ) => {
        for (const userId of ids)
          sent.push({
            userId,
            eventType: e.eventType,
            payloadJson: e.payload,
            createdAt: new Date(),
          });
        return Promise.resolve();
      },
    } as unknown as NotificationsService;
    const lenders = new LendersService(
      prisma,
      {} as AuditService,
      notifications,
    );
    return { lenders, sent };
  };

  it('is told again after 7 days, not after 5, and once each time', async () => {
    const { lenders, sent } = world(0);
    const told = async () => (await lenders.notifyOverdue()).notifications;
    const last = (n: number) => sent.forEach((s) => (s.createdAt = daysAgo(n)));
    expect(await told()).toBe(2);
    expect(await told()).toBe(0);
    last(5);
    expect(await told()).toBe(0);
    last(8);
    expect(await told()).toBe(2);
    expect(await told()).toBe(0);
  });

  it('repaid: nobody is told', async () => {
    const { lenders } = world(500);
    expect((await lenders.notifyOverdue()).notifications).toBe(0);
  });
});
