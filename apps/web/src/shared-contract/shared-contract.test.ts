import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The shop contract has one definition: packages/shared/src/shop.ts, and shop-stats.ts
 * for the store's statistics. The office carries a copy, as the API does (apps/api/src/shared-contract): apps/web is
 * installed and deployed on its own, so `@sf/shared` and its zod are not there
 * to import. A copy that drifts is two definitions answering differently
 * (CLAUDE.md §11), so this fails the moment they differ.
 *
 * To update: bash scripts/sync-shared-contract.sh
 */
describe('the shop contract the office carries', () => {
  it.each(['shop.ts', 'shop-stats.ts'])('is byte-for-byte packages/shared/src/%s', (file) => {
    // vitest runs from apps/web.
    const shared = readFileSync(join(process.cwd(), '../../packages/shared/src', file), 'utf8');
    const copy = readFileSync(join(process.cwd(), 'src/shared-contract', file), 'utf8');
    expect(copy).toBe(shared);
  });
});
