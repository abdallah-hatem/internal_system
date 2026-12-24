import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every "are you sure?" is the one ConfirmDialog (owner 2026-12-24): no page draws its own red confirm. */
describe('the pages that undo money', () => {
  it.each(['sales', 'ledger', 'payments'])('%s asks with the shared pop-up', (page) => {
    const source = readFileSync(join(__dirname, '..', '..', 'app', '[locale]', page, 'page.tsx'), 'utf8');
    expect(source).toContain('<ConfirmDialog');
    expect(source).not.toMatch(/bg-(red-600|destructive|chip-destructive) px-4/);
    expect(source).not.toMatch(/setCancellingOrder\(null\);\s*\}\}\s*disabled/);
  });
});
