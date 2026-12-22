import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../app/manifest';

/**
 * The installed app wears the same mark as the browser tab (owner, 2026-12-22:
 * the phone icon still had the old logo). The new pictures have new names,
 * so a phone or a cache holding the old address cannot serve the old logo.
 */
const PUBLIC = join(__dirname, '../../public');
const source = (file: string) => readFileSync(join(__dirname, file), 'utf8');
const width = (path: string) => readFileSync(join(PUBLIC, path)).readUInt32BE(16);

describe('the app icons', () => {
  it('the install icons exist at the size they claim', () => {
    const icons = manifest().icons!;
    expect(icons).toHaveLength(3);
    for (const icon of icons) expect(`${width(icon.src)}x${width(icon.src)}`).toBe(icon.sizes);
  });

  it('the iPhone icon and the notification icons exist', () => {
    const used = [source('../app/[locale]/layout.tsx'), source('../../public/sw.js')]
      .flatMap((text) => [...text.matchAll(/'(\/icons\/[^']+\.png)'/g)].map((m) => m[1]));
    expect(used).toContain('/icons/sf-apple-touch-icon.png');
    expect(used).toContain('/icons/sf-icon-192.png');
    for (const path of used) expect(existsSync(join(PUBLIC, path)), path).toBe(true);
  });

  it('none of the old logo files is left', () => {
    expect(readdirSync(join(PUBLIC, 'icons')).filter((f) => /^(icon-(192|512)|apple-touch)/.test(f))).toEqual([]);
  });
});
