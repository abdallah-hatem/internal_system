/**
 * Rows in the order they were entered, the id breaking a tie (§2, 2026-12-05).
 *
 * Wherever the last row of a list takes a rounding residual — an order line
 * a leg's freight, a participant a profit split — the order decides who gets
 * the odd piastres, so it is stated, never left to the database. A query with
 * no ORDER BY returns rows as they lie on disk, and Postgres moves a row there
 * whenever it is updated: CYC-2026-0002's lines changed order when a receipt
 * updated one line's `received_qty`, its Q08 line came out 0.02 dearer than
 * its batch was received at, and every change to the cycle's legs was refused
 * as a cost typed by hand. One definition, for every such read (CLAUDE.md
 * rule 11).
 */
export const ENTRY_ORDER: [{ createdAt: 'asc' }, { id: 'asc' }] = [
  { createdAt: 'asc' },
  { id: 'asc' },
];
