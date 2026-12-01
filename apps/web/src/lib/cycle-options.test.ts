import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { cycleChoices, profitRowHref, profitRowLabel, type CycleListRow } from './cycle-options';

/**
 * S31 (§8, owner 2026-12-01): a remainder is never a row of `/cycles` — its
 * parent's row carries it — yet every picker offers it as
 * "<parent code> · Remainder", standing for the remainder's own id. One helper
 * builds that option for New Entry, the settlements picker and the partner
 * accounts; each keeps its own status rule.
 */

const label = (code: string) => en.remainder.of.replace('{code}', code);
const arLabel = (code: string) => ar.remainder.of.replace('{code}', code);

const ROWS: CycleListRow[] = [
  {
    id: 'c-1',
    code: 'CYC-2026-0001',
    status: 'CLOSED',
    currency: 'EGP',
    originType: 'UAE_DIRECT',
    remainder: { id: 'r-1', code: 'CYC-2026-0001 · R', status: 'SELLING', state: 'OPEN' },
  },
  { id: 'c-2', code: 'CYC-2026-0002', status: 'SELLING', currency: 'USD', originType: 'CHINA', remainder: null },
  {
    id: 'c-3',
    code: 'CYC-2026-0003',
    status: 'CLOSED',
    currency: 'EGP',
    remainder: { id: 'r-3', code: 'CYC-2026-0003 · R', status: 'CLOSED', state: 'SETTLED' },
  },
  // A row from an API before remainders: no `remainder` at all.
  { id: 'c-4', code: 'CYC-2026-0004', status: 'SELLING' },
];

describe('cycleChoices', () => {
  it('S31 — each row, then its open remainder as “<code> · Remainder” standing for the remainder’s id', () => {
    const choices = cycleChoices(ROWS, label);
    expect(choices.map((c) => [c.id, c.label, c.kind])).toEqual([
      ['c-1', 'CYC-2026-0001', 'MAIN'],
      ['r-1', 'CYC-2026-0001 · Remainder', 'REMAINDER'],
      ['c-2', 'CYC-2026-0002', 'MAIN'],
      ['c-3', 'CYC-2026-0003', 'MAIN'],
      ['c-4', 'CYC-2026-0004', 'MAIN'],
    ]);
    const r = choices.find((c) => c.id === 'r-1')!;
    // Its own status and code; its parent's currency and origin (it orders nothing of its own).
    expect(r).toMatchObject({ code: 'CYC-2026-0001 · R', status: 'SELLING', currency: 'EGP', originType: 'UAE_DIRECT', parentId: 'c-1' });
  });

  it('S12 — New Entry’s rule (no closed cycle) drops the paid parent and keeps its open remainder', () => {
    const offered = cycleChoices(ROWS, label).filter((c) => !['CLOSED', 'CANCELLED'].includes(c.status));
    expect(offered.map((c) => c.label)).toEqual(['CYC-2026-0001 · Remainder', 'CYC-2026-0002', 'CYC-2026-0004']);
  });

  it('S18 — a settled remainder is offered nowhere', () => {
    expect(cycleChoices(ROWS, label).some((c) => c.id === 'r-3')).toBe(false);
  });

  it('says “Remainder” in the reader’s language', () => {
    expect(cycleChoices(ROWS, arLabel)[1].label).toBe(`CYC-2026-0001 · ${ar.remainder.tabRemainder}`);
  });

  it('no rows, no options', () => {
    expect(cycleChoices([], label)).toEqual([]);
  });
});

describe('a profitability row’s name and link', () => {
  it('S31 — a remainder’s own row is named after its parent and opens the parent on the Remainder tab', () => {
    const row = { cycleId: 'r-1', cycleCode: 'CYC-2026-0001 · R', kind: 'REMAINDER' as const, parent: { id: 'c-1', code: 'CYC-2026-0001' } };
    expect(profitRowLabel(row, label)).toBe('CYC-2026-0001 · Remainder');
    expect(profitRowHref(row)).toBe('/cycles/c-1/details?part=remainder');
  });

  it('a main row, or one from an API before remainders, is its own code and page', () => {
    for (const row of [
      { cycleId: 'c-2', cycleCode: 'CYC-2026-0002', kind: 'MAIN' as const, parent: null },
      { cycleId: 'c-2', cycleCode: 'CYC-2026-0002' },
    ]) {
      expect(profitRowLabel(row, label)).toBe('CYC-2026-0002');
      expect(profitRowHref(row)).toBe('/cycles/c-2/details');
    }
  });
});
