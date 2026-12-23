import type { ShippingCostBasis } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { businessDay } from '../dates';

/**
 * "Shipping cost" on the Shipping providers page: what each company's legs
 * cost, in pounds (BUSINESS_LOGIC §2, 2026-12-24).
 *
 * GUESS, not agreed with the owner:
 * - A leg counts once its goods have left. One still being planned carried
 *   nothing, and neither did a leg of a cancelled cycle.
 * - A leg's cost is the costing's own figure (`legCostEgp`), the one the
 *   landed cost uses. A leg given to forwarders in handovers (§1) belongs to
 *   whoever carried each handover, by that handover's freight; a handover with
 *   no company named belongs to the leg's.
 * - Money a company paid back for lost pieces (§6) is not taken off: it is
 *   recorded as a refund, not as cheaper shipping.
 */
export interface Carried {
  amountEgp: string;
  /** How many legs it carried, all or part of. */
  legs: number;
  /** The day it last took goods, `YYYY-MM-DD`. */
  lastDepartedOn: string | null;
  /** Where that last trip went. */
  lastRoute: { origin: string; destination: string } | null;
}

export interface LegCost {
  costBasis: ShippingCostBasis;
  ratePerUnit: Prisma.Decimal | null;
  chargeablePieces: Prisma.Decimal | null;
  chargeableWeightKg: Prisma.Decimal | null;
  amount: Prisma.Decimal | null;
  fxRateToEgp: Prisma.Decimal | null;
}

export interface CarriedLeg extends LegCost {
  id: string;
  providerId: string | null;
  usesHandovers: boolean;
  origin: string;
  destination: string;
  departedOn: Date | null;
  departures: readonly {
    handover: boolean;
    providerId: string | null;
    departedOn: Date;
    freightAmountEgp: Prisma.Decimal | null;
  }[];
}

export const NOTHING_CARRIED: Carried = {
  amountEgp: '0.00',
  legs: 0,
  lastDepartedOn: null,
  lastRoute: null,
};

/** Adds the legs up per company. `legCostEgp` is `CostingService`'s. */
export function sumCarried(
  legs: readonly CarriedLeg[],
  legCostEgp: (leg: LegCost) => Prisma.Decimal,
): Map<string, Carried> {
  const by = new Map<
    string,
    {
      egp: Prisma.Decimal;
      legs: Set<string>;
      last: string;
      route: { origin: string; destination: string };
    }
  >();
  const add = (
    providerId: string | null,
    leg: CarriedLeg,
    left: Date,
    egp: Prisma.Decimal,
  ) => {
    if (!providerId) return;
    const day = businessDay(left);
    const route = { origin: leg.origin, destination: leg.destination };
    const s = by.get(providerId) ?? {
      egp: new Prisma.Decimal(0),
      legs: new Set<string>(),
      last: day,
      route,
    };
    s.egp = s.egp.add(egp);
    s.legs.add(leg.id);
    if (day >= s.last) {
      s.last = day;
      s.route = route;
    }
    by.set(providerId, s);
  };

  for (const leg of legs) {
    if (leg.usesHandovers) {
      for (const h of leg.departures) {
        if (!h.handover) continue;
        add(
          h.providerId ?? leg.providerId,
          leg,
          h.departedOn,
          new Prisma.Decimal(h.freightAmountEgp ?? 0),
        );
      }
    } else if (leg.departedOn) {
      add(leg.providerId, leg, leg.departedOn, legCostEgp(leg));
    }
  }
  return new Map(
    [...by].map(([providerId, s]) => [
      providerId,
      {
        amountEgp: s.egp.toFixed(2),
        legs: s.legs.size,
        lastDepartedOn: s.last,
        lastRoute: s.route,
      },
    ]),
  );
}

/**
 * What these companies carried, added up: one query for the whole page of
 * them. `cycles` narrows it to the cycles an investor may read (R1).
 */
export async function carriedBy(
  db: Pick<Prisma.TransactionClient, 'shippingLeg'>,
  providerIds: readonly string[],
  legCostEgp: (leg: LegCost) => Prisma.Decimal,
  cycles?: { cycleId: { in: string[] } },
): Promise<Map<string, Carried>> {
  if (providerIds.length === 0) return new Map();
  const theirs = { providerId: { in: [...providerIds] } };
  const legs = await db.shippingLeg.findMany({
    where: {
      OR: [theirs, { departures: { some: theirs } }],
      cycle: { status: { not: 'CANCELLED' } },
      ...cycles,
    },
    select: {
      id: true,
      providerId: true,
      usesHandovers: true,
      origin: true,
      destination: true,
      departedOn: true,
      costBasis: true,
      ratePerUnit: true,
      chargeablePieces: true,
      chargeableWeightKg: true,
      amount: true,
      fxRateToEgp: true,
      departures: {
        select: {
          handover: true,
          providerId: true,
          departedOn: true,
          freightAmountEgp: true,
        },
      },
    },
  });
  return sumCarried(legs, legCostEgp);
}
