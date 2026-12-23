import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DialogPrimary } from './dialog';

/**
 * Racing (owner 2026-12-24): the main button of a page or a pop-up has leaning
 * ends and slanted capitals; small and quiet buttons stay plain. One style,
 * `.racing` in globals.css, so a new screen cannot grow its own red button.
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

describe('the Racing main button', () => {
  it('there are main buttons to look at', () => {
    expect(reds.filter(({ classes }) => classes.includes('racing')).length).toBeGreaterThan(30);
  });

  it('no full-size red button is drawn by hand', () => {
    const plain = reds
      .filter(({ classes }) => classes.some((c) => ['px-4', 'px-5', 'px-6', 'min-h-12'].includes(c)) && !classes.includes('racing'))
      .filter(({ f, classes }) => ![...SMALL].some((s) => s.startsWith(`${f} :: `) && classes.includes(s.split(' :: ')[1])))
      .map(({ f, classes }) => `${f} :: ${classes.join(' ')}`);
    expect(plain).toEqual([]);
  });

  it('a small button is never Racing: at that size the slant is a smudge', () => {
    const small = reds.filter(({ classes }) => classes.includes('racing') && classes.includes('text-xs')).map(({ f }) => f);
    expect(small).toEqual([]);
  });

  it('they are all one red: the deep one and the bright one side by side at night read as two kinds of button', () => {
    const other = reds.filter(({ classes }) => classes.includes('racing') && (classes.includes('bg-primary-600') || classes.includes('text-white'))).map(({ f }) => f);
    expect(other).toEqual([]);
  });

  it.each([false, true])("a pop-up's main button is Racing (deletes something: %s)", (destructive) => {
    render(<DialogPrimary label="Save" destructive={destructive} />);
    expect(screen.getByRole('button', { name: 'Save' }).className.split(' ')).toContain('racing');
  });

  it('the cut ends do not cut the focus ring, and Arabic is not slanted', () => {
    expect(css).toMatch(/\.racing:focus-visible\s*\{[^}]*outline-offset:\s*-\d/);
    const rule = css.match(/\.racing\s*\{([^}]*)\}/)![1];
    expect(rule).not.toMatch(/italic|uppercase/);
    expect(css).toMatch(/\.racing:lang\(en\)\s*\{[^}]*italic/);
    expect(css).toMatch(/\[dir="rtl"\] \.racing\s*\{\s*clip-path/);
  });
});
