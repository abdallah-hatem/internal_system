import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The shop contract has one definition: packages/shared/src/shop.ts. The API
 * carries a copy (see scripts/sync-shared-contract.sh for why), and a copy
 * that drifts is two definitions answering differently (CLAUDE.md §11).
 */
describe('the shop contract the API carries', () => {
  it('is byte-for-byte packages/shared/src/shop.ts', () => {
    const shared = readFileSync(
      join(__dirname, '../../../../packages/shared/src/shop.ts'),
      'utf8',
    );
    const copy = readFileSync(join(__dirname, 'shop.ts'), 'utf8');
    expect(copy).toBe(shared);
  });
});
