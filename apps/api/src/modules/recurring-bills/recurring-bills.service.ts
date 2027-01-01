import { Injectable } from '@nestjs/common';
import type { RecurringBill } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { checkManualEntry } from '../ledger/manual-entry';
import { NotificationsService } from '../notifications/notifications.service';
import { badRequest, notFound } from '../../common/api-error';
import { assertDay, businessToday } from '../../common/dates';
import { formatMoney } from '../../common/money';
import {
  BILL_MAX_DAYS_AWAY,
  billReminderDue,
  billShowsFrom,
  nextDueDay,
  type BillEvery,
} from '../../common/recurring-bills';
import { addDays } from '../../common/samples';
import { isUuid } from '../../common/uuid';
import type { BillDto, PayBillDto } from './dto';

const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Bills that come again, such as the server's rent (BUSINESS_LOGIC §9, owner
 * 2027-01-01). A bill is a reminder and nothing else: no figure reads it.
 * Paying it writes the same expense a partner would enter by hand
 * (`LedgerService.create`), and the bill moves to its next day with it.
 */
@Injectable()
export class RecurringBillsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private ledger: LedgerService,
    private notifications: NotificationsService,
  ) {}

  private shown(b: RecurringBill, today = businessToday()) {
    const nextDueOn = dayOf(b.nextDueOn);
    return {
      id: b.id,
      name: b.name,
      category: b.category,
      amount: b.amount.toFixed(2),
      currency: b.currency,
      every: b.every as BillEvery,
      nextDueOn,
      /** The day after that one: where paying it moves the bill. */
      thenOn: nextDueDay(nextDueOn, b.every as BillEvery, b.dueDay),
      remindDaysBefore: b.remindDaysBefore,
      /** To act on today: its notice has started, or its day has passed. */
      due: today >= billShowsFrom({ ...b, nextDueOn }),
      late: today > nextDueOn,
    };
  }

  /** GET /recurring-bills — the running ones, the next to pay first. */
  async list() {
    const rows = await this.prisma.recurringBill.findMany({
      where: { stoppedAt: null },
      orderBy: [{ nextDueOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return { data: rows.map((b) => this.shown(b)) };
  }

  /** Everything a bill may say. What it will write is a ledger expense, so that rule is asked. */
  private checked(dto: BillDto) {
    const name = dto.name.trim();
    if (!name) {
      throw badRequest('VALIDATION_FAILED', 'Give the bill a name.', {
        fields: 'name',
      });
    }
    checkManualEntry({
      kind: 'EXPENSE',
      category: dto.category,
      amount: dto.amount,
      currency: dto.currency,
      // The rate is the day's it is paid on; any will do to check the rest.
      ...(dto.currency === 'EGP' ? {} : { fxRateToEgp: 1 }),
    });
    if (Math.round(dto.amount * 100) < 1) {
      throw badRequest(
        'LEDGER_AMOUNT_NOT_POSITIVE',
        'An amount must be more than zero.',
      );
    }
    assertDay(dto.nextDueOn);
    const today = businessToday();
    if (
      dto.nextDueOn > addDays(today, BILL_MAX_DAYS_AWAY) ||
      dto.nextDueOn < addDays(today, -BILL_MAX_DAYS_AWAY)
    ) {
      throw badRequest(
        'BILL_DAY_TOO_FAR',
        `The next payment day ${dto.nextDueOn} is more than a year away. Check the year.`,
        { date: dto.nextDueOn },
      );
    }
    return {
      name,
      category: dto.category,
      amount: dto.amount.toFixed(2),
      currency: dto.currency,
      every: dto.every,
      nextDueOn: asDate(dto.nextDueOn),
      remindDaysBefore: dto.remindDaysBefore,
    };
  }

  async create(dto: BillDto, actorId: string) {
    const data = this.checked(dto);
    const bill = await this.prisma.recurringBill.create({
      data: {
        ...data,
        dueDay: Number(dto.nextDueOn.slice(8)),
        createdBy: actorId,
      },
    });
    await this.log(actorId, 'CREATE', bill.id, null, bill);
    return { data: this.shown(bill) };
  }

  private async running(id: string) {
    const bill = isUuid(id)
      ? await this.prisma.recurringBill.findUnique({ where: { id } })
      : null;
    if (!bill || bill.stoppedAt) throw notFound('recurringBill');
    return bill;
  }

  async update(id: string, dto: BillDto, actorId: string) {
    const was = await this.running(id);
    const data = this.checked(dto);
    const moved = dto.nextDueOn !== dayOf(was.nextDueOn);
    // Only while it still is what was read: a payment may have moved it on.
    const { count } = await this.prisma.recurringBill.updateMany({
      where: { id, stoppedAt: null, nextDueOn: was.nextDueOn },
      data: {
        ...data,
        // Left as it was, a bill for the 31st that stands on 28 February stays one for the 31st.
        ...(moved
          ? { dueDay: Number(dto.nextDueOn.slice(8)), remindedOn: null }
          : {}),
      },
    });
    if (count === 0) throw await this.movedOn(id);
    const bill = await this.running(id);
    await this.log(actorId, 'UPDATE', id, was, bill);
    return { data: this.shown(bill) };
  }

  /** POST /recurring-bills/:id/stop — it comes no more. What was paid stays. */
  async stop(id: string, actorId: string) {
    const was = await this.running(id);
    const bill = await this.prisma.recurringBill.update({
      where: { id },
      data: { stoppedAt: new Date() },
    });
    await this.log(actorId, 'UPDATE', id, was, bill);
    return { data: { id, stopped: true } };
  }

  private async movedOn(id: string) {
    const bill = await this.running(id);
    const due = dayOf(bill.nextDueOn);
    return badRequest(
      'BILL_ALREADY_PAID',
      `${bill.name} was already paid or changed; it is next due on ${due}.`,
      { name: bill.name, date: due },
    );
  }

  /**
   * POST /recurring-bills/:id/pay — it was paid: the expense and the bill's
   * next day, together or not at all. Sent twice, the second is refused.
   */
  async pay(id: string, dto: PayBillDto, actorId: string) {
    const bill = await this.running(id);
    assertDay(dto.dueOn);
    if (dto.dueOn !== dayOf(bill.nextDueOn)) throw await this.movedOn(id);
    const next = nextDueDay(dto.dueOn, bill.every as BillEvery, bill.dueDay);
    const moved = new Error('moved on');
    try {
      const { data } = await this.ledger.create(
        {
          kind: 'EXPENSE',
          category: bill.category,
          amount: dto.amount,
          currency: dto.currency,
          fxRateToEgp: dto.fxRateToEgp,
          occurredOn: dto.paidOn,
          paidByUserId: dto.paidByUserId,
          note: bill.name,
        },
        actorId,
        async (tx, row) => {
          const { count } = await tx.recurringBill.updateMany({
            where: { id, stoppedAt: null, nextDueOn: bill.nextDueOn },
            data: { nextDueOn: asDate(next), remindedOn: null },
          });
          if (count === 0) throw moved;
          await tx.recurringBillPayment.create({
            data: {
              billId: id,
              dueOn: bill.nextDueOn,
              ledgerTransactionId: row.id,
              createdBy: actorId,
            },
          });
        },
      );
      return {
        data: {
          ledgerTransactionId: data.id,
          bill: this.shown(await this.running(id)),
        },
      };
    } catch (err) {
      if (err === moved) throw await this.movedOn(id);
      throw err;
    }
  }

  /**
   * Tell the partners what is coming, on its day, and weekly until it is paid
   * (`billReminderDue`). Claimed before it is sent, so the morning job run
   * twice says it once.
   */
  async remind(today = businessToday()) {
    const bills = await this.prisma.recurringBill.findMany({
      where: { stoppedAt: null },
    });
    const due = bills.filter((b) =>
      billReminderDue(
        {
          nextDueOn: dayOf(b.nextDueOn),
          remindDaysBefore: b.remindDaysBefore,
          remindedOn: b.remindedOn && dayOf(b.remindedOn),
        },
        today,
      ),
    );
    if (due.length === 0) return { billsDue: 0, notifications: 0 };
    const partners = await this.prisma.user.findMany({
      where: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      select: { id: true },
    });
    const userIds = partners.map((u) => u.id);
    let notifications = 0;
    for (const b of due) {
      const claimed = await this.prisma.recurringBill.updateMany({
        where: {
          id: b.id,
          stoppedAt: null,
          nextDueOn: b.nextDueOn,
          remindedOn: b.remindedOn,
        },
        data: { remindedOn: asDate(today) },
      });
      if (claimed.count === 0 || userIds.length === 0) continue;
      const dueOn = dayOf(b.nextDueOn);
      await this.notifications.createForMultipleUsers(userIds, {
        eventType: 'BILL_DUE',
        code:
          today > dueOn
            ? 'BILL_LATE'
            : today === dueOn
              ? 'BILL_TODAY'
              : 'BILL_SOON',
        params: {
          name: b.name,
          amount: formatMoney(b.amount),
          currency: b.currency,
          dueOn,
        },
        payload: { billId: b.id },
      });
      notifications += userIds.length;
    }
    return { billsDue: due.length, notifications };
  }

  private log(
    actorId: string,
    action: string,
    id: string,
    before: unknown,
    after: unknown,
  ) {
    return this.audit.log({
      actorUserId: actorId,
      action,
      entityType: 'RecurringBill',
      entityId: id,
      ...(before ? { beforeJson: before } : {}),
      afterJson: after,
    });
  }
}
