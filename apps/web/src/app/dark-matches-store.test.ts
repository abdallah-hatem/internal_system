import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** The office's dark mode is the store's charcoal (owner 2026-12-22): one look, two apps, two token files. */
const read = (p: string) => readFileSync(path.resolve(process.cwd(), p), 'utf8');
const token = (css: string, name: string) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1].toLowerCase();

const office = read('src/app/globals.css').match(/\n  \.dark \{([\s\S]*?)\n  \}/)?.[1] ?? '';
const store = read('../site/src/styles/tokens.css').match(/\[data-theme="dark"\] \{([\s\S]*?)\n\}/)?.[1] ?? '';

describe('the office in dark mode is as dark as the store', () => {
  it.each([
    ['apex-canvas', 'void'],
    ['apex-surface', 'panel'],
    ['apex-border', 'line'],
    ['apex-sidebar', 'carbon'],
    ['apex-primary-text', 'redtx'],
  ])('--%s is the store\u2019s --%s', (ours, theirs) => {
    expect(token(store, theirs)).toBeTruthy();
    expect(token(office, ours)).toBe(token(store, theirs));
  });
});
