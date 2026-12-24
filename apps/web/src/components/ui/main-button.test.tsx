import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DialogPrimary } from './dialog';

/**
 * The main button of a page or a pop-up is one normal button: `.main-button` in
 * globals.css, so a new screen cannot grow its own red one. No slanted capitals
 * and no leaning ends: he saw them and turned them down (owner 2026-12-24).
 */
const SRC = join(__dirname, '..', '..');
const css = readFileSync(join(SRC, 'app', 'globals.css'), 'utf8');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))
  .map((f) => ({ f: relative(SRC, join(SRC, f)), source: readFileSync(join(SRC, f), 'utf8') }));

/** Every class string that paints a solid red button. */
const reds = files.flatMap(({ f, source }) =>
  [...source.matchAll(/(["'`])((?:(?!\1)[^\n])*\bbg-primary(?:-600)?(?=[\s"'`])(?:(?!\1)[^\n])*)\1/g)].map((m) => ({
    f,
    classes: m[2].split(/\s+/),
  })),
);

/** Red, but not a page's or a pop-up's main button: one small action inside a card or a row. */
const SMALL = new Set(['app/[locale]/products/[id]/page.tsx :: h-11']);

afterEach(cleanup);

describe('the main button', () => {
  it('there are main buttons to look at', () => {
    expect(reds.filter(({ classes }) => classes.includes('main-button')).length).toBeGreaterThan(30);
  });

  it('no full-size red button is drawn by hand', () => {
    const plain = reds
      .filter(({ classes }) => classes.some((c) => ['px-4', 'px-5', 'px-6', 'min-h-12'].includes(c)) && !classes.includes('main-button'))
      .filter(({ f, classes }) => ![...SMALL].some((s) => s.startsWith(`${f} :: `) && classes.includes(s.split(' :: ')[1])))
      .map(({ f, classes }) => `${f} :: ${classes.join(' ')}`);
    expect(plain).toEqual([]);
  });

  it('a small button is not a main one', () => {
    const small = reds.filter(({ classes }) => classes.includes('main-button') && classes.includes('text-xs')).map(({ f }) => f);
    expect(small).toEqual([]);
  });

  it('they are all one red: the deep one and the bright one side by side at night read as two kinds of button', () => {
    const other = reds.filter(({ classes }) => classes.includes('main-button') && (classes.includes('bg-primary-600') || classes.includes('text-white'))).map(({ f }) => f);
    expect(other).toEqual([]);
  });

  it('no Cancel is drawn by hand: outlined in one pop-up and plain in the next read as two kinds of button', () => {
    const own = files.filter(({ f, source }) => f !== 'components/ui/dialog.tsx' && /data-dialog-cancel/.test(source)).map(({ f }) => f);
    expect(own).toEqual([]);
  });

  it.each([false, true])("a pop-up's main button is the same one (deletes something: %s)", (destructive) => {
    render(<DialogPrimary label="Save" destructive={destructive} />);
    expect(screen.getByRole('button', { name: 'Save' }).className.split(' ')).toContain('main-button');
  });

  it('is a normal button: no slant, no capitals, no cut ends, and a ring when the keyboard is on it', () => {
    const rules = [...css.matchAll(/\.main-button[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join('\n');
    expect(rules).toMatch(/border-radius: 0\.5rem/);
    expect(rules).not.toMatch(/italic|uppercase|clip-path|--font-display/);
    expect(css).toMatch(/\.main-button:focus-visible\s*\{\s*outline: 2px/);
    expect(css).not.toMatch(/\.racing\b/);
  });

  it('is as normal at the foot of a phone pop-up, where it takes the width (owner 2026-12-24)', () => {
    const feet = [...css.matchAll(/([^{}]*\[data-dialog-footer\][^{}]*)\{([^{}]*)\}/g)];
    expect(feet.length).toBeGreaterThan(3);
    for (const [, where, rule] of feet) expect(rule, where.trim()).not.toMatch(/italic|uppercase|--font-display/);
  });
});
