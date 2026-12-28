import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Decimal is a value type, not data access; a rate must not become a float
import { Prisma } from '@prisma/client';

import { RATE_DECIMALS } from '../../common/fx-rate';
import {
  CurrencyRatesService,
  DAILY_CURRENCIES,
} from './currency-rates.service';

/** A free public service, no key: one table of rates a day, published just after midnight UTC. */
const SOURCE_URL = 'https://open.er-api.com/v6/latest/USD';

/** The dirham is pegged at 3.6725 to the dollar, so a table that says otherwise is a wrong table. */
const AED_PER_USD = 3.6725;
const PEG_TOLERANCE = 0.02;

export type DailyRates = Record<
  (typeof DAILY_CURRENCIES)[number],
  Prisma.Decimal
>;

/** Pounds for one dollar and for one dirham, or why the answer cannot be used. */
export function readRates(body: unknown): DailyRates {
  const { result, rates } = (body ?? {}) as {
    result?: unknown;
    rates?: Record<string, unknown>;
  };
  if (result !== 'success' || !rates) throw new Error('no rates in the answer');
  const [egp, aed] = ['EGP', 'AED'].map((code) => {
    const n = rates[code];
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0)
      throw new Error(`no usable ${code} rate in the answer`);
    return n;
  });
  if (Math.abs(aed / AED_PER_USD - 1) > PEG_TOLERANCE)
    throw new Error(`${aed} dirhams to the dollar is not believable`);
  const usd = new Prisma.Decimal(egp);
  return {
    USD: usd.toDecimalPlaces(RATE_DECIMALS),
    AED: usd.div(aed).toDecimalPlaces(RATE_DECIMALS),
  };
}

/**
 * The dollar and the dirham, brought up to date every day (BUSINESS_LOGIC §22,
 * owner 2026-12-28). Three tries a day, because the source or the line can be
 * down; a currency already updated or typed by hand that day is left alone, so
 * the later tries change nothing after one that worked.
 *
 * `GET /jobs/exchange-rates` runs it by hand.
 */
@Injectable()
export class DailyRatesService {
  private readonly log = new Logger(DailyRatesService.name);

  constructor(private rates: CurrencyRatesService) {}

  @Cron('30 1,7,13 * * *')
  async daily() {
    try {
      const changed = await this.update();
      this.log.log(
        `exchange rates: ${changed.map((c) => `${c.code} ${c.rate}`).join(', ') || 'nothing to update'}`,
      );
    } catch (err) {
      this.log.error(`exchange rates not updated: ${(err as Error).message}`);
    }
  }

  async update(now = new Date()) {
    const due = await this.rates.dueToday(now);
    if (due.length === 0) return [];
    const res = await fetch(SOURCE_URL, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`the rate source answered ${res.status}`);
    const fresh = readRates(await res.json());
    const changed: { code: string; rate: string }[] = [];
    for (const row of due) {
      const rate = fresh[row.code];
      const outcome = await this.rates.applyDaily(row, rate);
      if (outcome === 'saved')
        changed.push({ code: row.code, rate: rate.toString() });
      if (outcome === 'too-far')
        this.log.error(
          `${row.code} moved too far in one day to ${rate.toString()}; the old rate stays`,
        );
    }
    return changed;
  }
}
