/**
 * Tailwind 4 draws `divide-x` and `space-x` with logical sides, so they already
 * follow Arabic. `rtl:divide-x-reverse`, right in Tailwind 3, flips them a second
 * time: the page buttons lost one line in Arabic and doubled another (2026-12-27).
 *
 * This fails when anything under src/ asks for the horizontal reverse.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '../src');

test('nothing flips divide-x or space-x a second time in Arabic', () => {
  const files = readdirSync(SRC, { recursive: true }).filter((f) => /\.(tsx?|css)$/.test(f));
  assert.ok(files.length > 100, 'the scan found no source files');
  const found = files.filter((f) => /(divide|space)-x-reverse/.test(readFileSync(join(SRC, f), 'utf8')));
  assert.deepEqual(found, [], 'remove the reverse: the lines already follow the reading direction');
});
