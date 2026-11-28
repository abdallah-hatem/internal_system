import { Prisma } from '@prisma/client';
import { conflict } from '../common/api-error';

/**
 * A transaction Postgres gave up on because another one was writing the same
 * rows: a deadlock (40P01) or a serialization failure (40001), which Prisma
 * reports as P2034, or as P2010 / an unknown request error from a raw query.
 *
 * Every writer of a batch locks its rows in one order (common/batch-stock.ts,
 * 2026-11-29), so this should not happen on stock. When it does anywhere, the
 * person is told to try again — nothing was written — rather than "An
 * unexpected error occurred", which reads as broken.
 *
 * Lives here because recognising the error needs Prisma's error classes as
 * values, and value imports of `@prisma/client` belong beside the client.
 */
export function isWriteConflict(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2034') return true;
    const meta = err.meta as { code?: unknown } | undefined;
    if (meta?.code === '40P01' || meta?.code === '40001') return true;
  }
  if (
    err instanceof Prisma.PrismaClientKnownRequestError ||
    err instanceof Prisma.PrismaClientUnknownRequestError
  ) {
    return /deadlock detected|could not serialize access/i.test(err.message);
  }
  return false;
}

/** The coded refusal a write conflict becomes: 409, nothing written, try again. */
export function writeConflict() {
  return conflict(
    'WRITE_CONFLICT_RETRY',
    'Someone else was changing the same records at the same moment, so nothing was saved. Try again.',
  );
}
