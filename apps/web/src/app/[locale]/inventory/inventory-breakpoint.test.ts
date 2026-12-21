import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Option C ("Batches grouped by cycle") uses a compact 7-column batch table on
 * desktop (md+) and stacked expandable batch rows on phones (< md).
 */
const page = readFileSync(join(__dirname, 'page.tsx'), 'utf8');

describe('the inventory list: Option C stacked rows on phone, grouped table from md', () => {
  it('shows the desktop grouped table from md upward', () => {
    expect(page).toContain('className="scrollbar-clean hidden overflow-x-auto md:block"');
  });

  it('switches the loading rows at the same breakpoint', () => {
    const skeleton = page.split('function InventoryGroupSkeleton(')[1].split('\n}')[0];
    expect(skeleton).toContain('md:hidden');
    expect(skeleton).toContain('hidden overflow-hidden md:block');
    expect(skeleton).toContain('<BatchHeader groupBy={groupBy} />');
    expect(page.match(/<BatchHeader groupBy=\{groupBy\} \/>/g)).toHaveLength(2);
    expect(page.match(/<col className=|<col \/>/g)).toHaveLength(7);
  });

  it('shows stacked expandable batch rows below md', () => {
    expect(page).toContain('className="divide-y divide-border md:hidden"');
  });
});
