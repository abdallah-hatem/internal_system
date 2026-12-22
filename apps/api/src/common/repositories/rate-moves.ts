import { Prisma } from '@prisma/client';

/** The last time a currency's rate really changed, and what it was before. */
export interface RateMove {
  entityId: string;
  /** Null when it had no rate before. */
  from: string | null;
  to: string | null;
  at: Date;
}

/**
 * Each currency's last move, read from its audit trail: the newest change
 * whose rate differs from the one before it. Saving the same rate again is in
 * the trail too and moved nothing, so it is passed over.
 */
export async function lastRateMoves(
  db: { $queryRaw: <T>(query: Prisma.Sql) => Prisma.PrismaPromise<T> },
  entityIds: string[],
): Promise<RateMove[]> {
  if (entityIds.length === 0) return [];
  return db.$queryRaw<RateMove[]>(Prisma.sql`
    SELECT DISTINCT ON (entity_id)
      entity_id::text AS "entityId",
      before_json->>'rateToEgp' AS "from",
      after_json->>'rateToEgp' AS "to",
      occurred_at AS "at"
    FROM audit_logs
    WHERE entity_type = 'CurrencyRate'
      AND action = 'UPDATE'
      AND entity_id IN (${Prisma.join(entityIds.map((id) => Prisma.sql`${id}::uuid`))})
      AND (before_json->>'rateToEgp')::numeric
        IS DISTINCT FROM (after_json->>'rateToEgp')::numeric
    ORDER BY entity_id, occurred_at DESC, id DESC`);
}
