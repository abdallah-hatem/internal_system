import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { missingPieces } from './check-install.mjs';

const lock = (app) => JSON.parse(readFileSync(new URL(`../../apps/${app}/package-lock.json`, import.meta.url), 'utf8')).packages;
const linux = { os: 'linux', cpu: 'x64' };

for (const app of ['site', 'web']) {
  test(`${app}: a complete install passes; Next's compiler or the picture library left out does not`, () => {
    const swc = 'node_modules/@next/swc-linux-x64-gnu';
    const vips = 'node_modules/@img/sharp-libvips-linux-x64';
    assert.deepEqual(missingPieces(lock(app), { ...linux, exists: () => true }), []);
    assert.deepEqual(missingPieces(lock(app), { ...linux, exists: (p) => p !== swc }), [swc]);
    assert.deepEqual(missingPieces(lock(app), { ...linux, exists: (p) => p !== vips }), [vips]);
  });
}

test('pieces for another machine, and musl ones, are not asked for', () => {
  const none = missingPieces(lock('site'), { ...linux, exists: () => false });
  assert.ok(none.length > 3);
  assert.ok(none.every((p) => !/darwin|win32|arm64|musl/.test(p)), none.join());
});

test('an install without development packages is not asked for them', () => {
  const packages = { 'node_modules/a': { optional: true, dev: true, os: ['linux'] }, 'node_modules/b': { optional: true, os: ['linux'] } };
  assert.deepEqual(missingPieces(packages, { ...linux, prod: true, exists: () => false }), ['node_modules/b']);
});
