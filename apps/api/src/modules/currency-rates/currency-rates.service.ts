import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

import { badRequest, notFound } from '../../common/api-error';
import { lastRateMoves } from '../../common/repositories/rate-moves';
import {
  BASE_CURRENCY,
  parseCurrencyCode,
  parseRateToEgp,
} from '../../common/fx-rate';

/** Kept up to date by the server (§22, owner 2026-12-28); every other currency is typed by hand. */
export const DAILY_CURRENCIES = ['USD', 'AED'] as const;

/** What `source` says of a rate the server fetched. */
export const DAILY_SOURCE = 'daily';

/**
 * How far one day may move a rate by itself. Past it the answer is more likely
 * wrong than the pound; after a real devaluation a partner types the new rate
 * once and the daily update follows from there.
 */
const MAX_DAILY_MOVE = 0.2;

interface DueRate {
  code: (typeof DAILY_CURRENCIES)[number];
  rateToEgp: Prisma.Decimal | null;
  updatedAt: Date;
}

/** Where a rate came from, as stored: a person on the page unless said. */
function sourceOf(value: unknown): string {
  const s = typeof value === 'string' ? value.trim().slice(0, 40) : '';
  return s || 'manual';
}

/**
 * A stable UUID for a currency, so its rate changes form one audit trail.
 *
 * The audit log keys on a UUID, but a currency's identity is its code. Deriving
 * the id from the code (RFC 4122 v5, name-based) means every change to AED
 * lands on the same entity id and reads back as one history — where a random
 * id per write would scatter it.
 */
function auditIdFor(code: string) {
  const b = Buffer.from(
    createHash('sha1').update(`currency-rate:${code}`).digest().subarray(0, 16),
  );
  b[6] = (b[6] & 0x0f) | 0x50; // version 5
  b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** The code in a URL or a body, checked; a missing one is not a code. */
function codeOf(value: unknown): string {
  const code = parseCurrencyCode(value);
  if (!code) {
    throw badRequest(
      'CURRENCY_CODE_INVALID',
      'A currency code is three letters, such as AED.',
      { value: '' },
    );
  }
  return code;
}

/**
 * The exchange-rate page (BUSINESS_LOGIC §22, 2026-10-16).
 *
 * These rates only prefill forms. Every purchase order, shipping leg, ledger
 * entry and friend's payment keeps the rate it was recorded at, so a change
 * here never restates a landed cost or a settled cycle.
 */
@Injectable()
export class CurrencyRatesService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** Every rate, each with its last move: what it was before, and since when. */
  async findAll() {
    const rates = await this.prisma.currencyRate.findMany({
      orderBy: { code: 'asc' },
    });
    const moves = new Map(
      (
        await lastRateMoves(
          this.prisma,
          rates.map((r) => auditIdFor(r.code)),
        )
      ).map((m) => [m.entityId, m]),
    );
    return {
      data: rates.map((r) => {
        const move = moves.get(auditIdFor(r.code));
        // A rate written outside the page (a seed) leaves no trail. A move
        // that did not end at the rate shown is not the move that made it.
        const led =
          move &&
          (move.to === null
            ? r.rateToEgp === null
            : r.rateToEgp !== null && r.rateToEgp.eq(move.to));
        return {
          ...r,
          daily: (DAILY_CURRENCIES as readonly string[]).includes(r.code),
          lastMove: led ? { from: move.from, at: move.at } : null,
        };
      }),
    };
  }

  /**
   * The rates as a plain `{ AED: 13.85 }` map, for prefilling a form.
   *
   * Currencies with no rate are left out rather than sent as null: a caller
   * asking "what should this field default to" has no use for "unknown", and
   * omitting them makes the form fall back to asking.
   */
  async asMap() {
    const rates = await this.prisma.currencyRate.findMany();
    const data: Record<string, number> = {};
    for (const r of rates) {
      if (r.rateToEgp !== null) data[r.code] = Number(r.rateToEgp);
    }
    return { data };
  }

  /**
   * Change a currency's rate (`PUT /currency-rates/:code`).
   *
   * The currency must already be on the page — a new one is added with
   * `create`, so a typo in a URL cannot quietly make a currency. The rate is
   * above zero with at most four decimals; `null` says "no rate known" (the
   * forms then ask). EGP is 1 by definition.
   */
  async upsert(
    code: string,
    rateToEgp: unknown,
    actorId?: string,
    source?: unknown,
  ) {
    const upper = codeOf(code);
    const rate = rateToEgp === null ? null : parseRateToEgp(rateToEgp);
    if (rate === undefined) {
      throw badRequest(
        'RATE_NOT_POSITIVE',
        'A rate must be greater than zero.',
      );
    }
    if (upper === BASE_CURRENCY && (rate === null || !rate.eq(1))) {
      throw badRequest(
        'BASE_CURRENCY_RATE_FIXED',
        `${BASE_CURRENCY} is the base currency — its rate is 1 by definition and cannot be changed.`,
        { currency: BASE_CURRENCY },
      );
    }

    const before = await this.prisma.currencyRate.findUnique({
      where: { code: upper },
    });
    if (!before) throw notFound('currencyRate');

    const saved = await this.prisma.currencyRate.update({
      where: { code: upper },
      data: { rateToEgp: rate, source: sourceOf(source), updatedBy: actorId },
    });
    await this.logChange('UPDATE', upper, before.rateToEgp, saved, actorId);
    return { data: saved };
  }

  /**
   * The daily currencies on the page nobody has touched today: not the server
   * already, nor a person, whose rate stands until tomorrow's update.
   */
  async dueToday(now: Date): Promise<DueRate[]> {
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);
    const rows = await this.prisma.currencyRate.findMany({
      where: { code: { in: [...DAILY_CURRENCIES] }, updatedAt: { lt: today } },
      select: { code: true, rateToEgp: true, updatedAt: true },
      orderBy: { code: 'asc' },
    });
    return rows as DueRate[];
  }

  /**
   * One currency's rate for today. The row is written only as it was read, so
   * a rate typed meanwhile is kept; the same rate again is dated today and
   * leaves no line in the trail.
   */
  async applyDaily(
    row: DueRate,
    rate: Prisma.Decimal,
  ): Promise<'saved' | 'kept' | 'too-far'> {
    const before = row.rateToEgp;
    if (before && rate.div(before).minus(1).abs().gt(MAX_DAILY_MOVE))
      return 'too-far';
    const { count } = await this.prisma.currencyRate.updateMany({
      where: {
        code: row.code,
        // The database keeps microseconds and a Date does not: the same millisecond.
        updatedAt: {
          gte: row.updatedAt,
          lt: new Date(row.updatedAt.getTime() + 1),
        },
      },
      data: { rateToEgp: rate, source: DAILY_SOURCE, updatedBy: null },
    });
    if (count === 0) return 'kept';
    if (!before?.eq(rate)) {
      await this.logChange('UPDATE', row.code, before, {
        rateToEgp: rate,
        source: DAILY_SOURCE,
      });
    }
    return 'saved';
  }

  /**
   * Add a currency the business deals in (`POST /currency-rates`): a
   * three-letter code not already on the page, and its rate to EGP — the same
   * rules as a change.
   */
  async create(
    body: { code?: unknown; rateToEgp?: unknown; source?: unknown },
    actorId?: string,
  ) {
    const code = codeOf(body?.code);
    const rate = parseRateToEgp(body?.rateToEgp);
    if (rate === undefined) {
      throw badRequest(
        'RATE_NOT_POSITIVE',
        'A rate must be greater than zero.',
      );
    }
    const existing = await this.prisma.currencyRate.findUnique({
      where: { code },
    });
    if (existing) {
      throw badRequest(
        'CURRENCY_EXISTS',
        `${code} is already on the exchange-rate page; change its rate there.`,
        { currency: code },
      );
    }
    let saved;
    try {
      saved = await this.prisma.currencyRate.create({
        data: {
          code,
          rateToEgp: rate,
          source: sourceOf(body?.source),
          updatedBy: actorId,
        },
      });
    } catch (e) {
      // Two adds of one code at once: the second meets the primary key.
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw badRequest(
          'CURRENCY_EXISTS',
          `${code} is already on the exchange-rate page; change its rate there.`,
          { currency: code },
        );
      }
      throw e;
    }
    await this.logChange('CREATE', code, null, saved, actorId);
    return { data: saved };
  }

  async findOne(code: string) {
    const rate = await this.prisma.currencyRate.findUnique({
      where: { code: code.toUpperCase() },
    });
    if (!rate)
      throw badRequest(
        'NO_RATE_RECORDED',
        `No rate recorded for ${code.toUpperCase()}`,
        { currency: code.toUpperCase() },
      );
    return { data: rate };
  }

  private async logChange(
    action: 'CREATE' | 'UPDATE',
    code: string,
    before: Prisma.Decimal | null,
    after: { rateToEgp: Prisma.Decimal | null; source: string },
    actorId?: string,
  ) {
    await this.audit.log({
      actorUserId: actorId,
      action,
      entityType: 'CurrencyRate',
      entityId: auditIdFor(code),
      beforeJson:
        action === 'UPDATE'
          ? { code, rateToEgp: before?.toString() ?? null }
          : undefined,
      afterJson: {
        code,
        rateToEgp: after.rateToEgp?.toString() ?? null,
        source: after.source,
      },
    });
  }
}
