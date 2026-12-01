'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import type { RemainderTag } from './cycle-remainder';

/**
 * Cycles as a picker offers them, with each open remainder as an option of
 * its own (§8, owner 2026-12-01): "<parent code> · Remainder", standing for
 * the remainder's id. `/cycles` never lists a remainder as a row — its
 * parent's row carries it (`row.remainder`) — so every picker that should
 * reach one goes through this, and none builds the option a second way
 * (CLAUDE.md §11). A remainder that is settled is not offered.
 *
 * Each picker keeps its own rule for which statuses it offers (New Entry
 * leaves closed cycles out, the partner accounts leave out settling ones): the
 * remainder is a cycle with its own status, so that rule applies to it as to
 * any row — a closed parent is not offered while its open remainder is.
 */

/** A `/cycles` row, as far as a picker reads it. */
export interface CycleListRow {
  id: string;
  code: string;
  status: string;
  currency?: string;
  originType?: string;
  remainder?: RemainderTag | null;
}

/** One cycle a picker may offer: a row, or a row's open remainder. */
export interface CycleChoice {
  id: string;
  /** The cycle's own code (a remainder's is "<parent> · R"). */
  code: string;
  /** What the picker shows: the code, or "<parent code> · Remainder". */
  label: string;
  status: string;
  currency?: string;
  originType?: string;
  kind: 'MAIN' | 'REMAINDER';
  /** A remainder's parent; null for a main cycle. */
  parentId: string | null;
}

/**
 * Every row, each followed by its open remainder. `remainderLabel` says
 * "<code> · Remainder" in the reader's language (`useRemainderLabel`).
 */
export function cycleChoices(rows: readonly CycleListRow[], remainderLabel: (parentCode: string) => string): CycleChoice[] {
  const out: CycleChoice[] = [];
  for (const row of rows) {
    out.push({
      id: row.id,
      code: row.code,
      label: row.code,
      status: row.status,
      currency: row.currency,
      originType: row.originType,
      kind: 'MAIN',
      parentId: null,
    });
    const r = row.remainder;
    if (r && r.state === 'OPEN') {
      out.push({
        id: r.id,
        code: r.code,
        label: remainderLabel(row.code),
        status: r.status,
        // Its parent's: it has no orders of its own.
        currency: row.currency,
        originType: row.originType,
        kind: 'REMAINDER',
        parentId: row.id,
      });
    }
  }
  return out;
}

/** "<parent code> · Remainder", in the reader's language. */
export function useRemainderLabel(): (parentCode: string) => string {
  const t = useTranslations('remainder');
  return useCallback((parentCode: string) => t('of', { code: parentCode }), [t]);
}

/** A line of `GET /analytics/cycle-profitability`, as far as its name and link go. */
export interface ProfitRowName {
  cycleId?: string;
  cycleCode: string;
  kind?: 'MAIN' | 'REMAINDER';
  parent?: { id: string; code: string } | null;
}

/** A profitability row's name: its code, or "<parent code> · Remainder" for a remainder's own row. */
export function profitRowLabel(row: ProfitRowName, remainderLabel: (parentCode: string) => string): string {
  return row.kind === 'REMAINDER' && row.parent ? remainderLabel(row.parent.code) : row.cycleCode;
}

/** Where a profitability row opens: its cycle's page, or its parent's on the Remainder tab. */
export function profitRowHref(row: ProfitRowName): string {
  return row.kind === 'REMAINDER' && row.parent
    ? `/cycles/${row.parent.id}/details?part=remainder`
    : `/cycles/${row.cycleId}/details`;
}
