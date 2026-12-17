import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The destructive colour and the text drawn on it, computed from the values in
 * globals.css (UI audit 2026-12-17, finding 6).
 *
 * In dark mode the destructive fill is the light rose that reads well as text
 * on the graphite canvas, and the text on it was white in both themes: "Cancel
 * order", "Refused at the door", "Payment not found" were white on #FF8593,
 * about 2.3:1. The pairing is fixed at the token, as the primary red already
 * is (dark ink on the bright red in dark mode), so no button decides it.
 *
 * WCAG 2.x AA: 4.5:1 for text.
 */
const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');

/** The declarations of the first block opened by `selector {` inside `@layer base`. */
function block(selector: string): Record<string, string> {
  const base = css.slice(css.indexOf('@layer base'));
  const start = base.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  const body = base.slice(start, base.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

/** A theme token's value, following `var(--x)` through the theme and the root. */
function resolve(value: string, theme: Record<string, string>, root: Record<string, string>): string {
  const v = /^var\((--[\w-]+)\)$/.exec(value);
  if (!v) return value;
  const next = theme[v[1]] ?? root[v[1]] ?? themeInline[v[1]];
  if (!next) throw new Error(`unresolved ${v[1]}`);
  return resolve(next, theme, root);
}

const themeInline = (() => {
  const start = css.indexOf('@theme inline {');
  const body = css.slice(start, css.indexOf('\n}', start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
})();

const root = block(':root');
const themes = { light: root, dark: { ...root, ...block('.dark') } };

const hex = (h: string): [number, number, number] => {
  const m = /^#([0-9a-f]{6})$/i.exec(h);
  if (!m) throw new Error(`not a #rrggbb colour: ${h}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const luminance = ([r, g, b]: [number, number, number]) => {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** `bg-x/90` over a surface. */
const over = (top: [number, number, number], alpha: number, under: [number, number, number]) =>
  top.map((c, i) => Math.round(c * alpha + under[i] * (1 - alpha))) as [number, number, number];

const token = (name: string, theme: Record<string, string>) =>
  hex(resolve(themeInline[name] ?? `var(${name})`, theme, root));

describe.each(Object.entries(themes))('the destructive colour in %s mode', (_name, theme) => {
  const fill = token('--color-destructive', theme);
  const ink = token('--color-destructive-foreground', theme);
  const card = token('--color-card', theme);
  const canvas = token('--color-background', theme);

  it('text on the destructive fill reaches 4.5:1', () => {
    expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
  });

  it('and on its hover (the fill at 90% over the card)', () => {
    expect(contrast(ink, over(fill, 0.9, card))).toBeGreaterThanOrEqual(4.5);
  });

  it('destructive text reaches 4.5:1 on the card and the canvas', () => {
    expect(contrast(fill, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fill, canvas)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('what draws on the destructive fill uses the pair, not its own white', () => {
  const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

  it('the Button destructive variant', () => {
    const variant = /destructive:\s*\n?\s*"([^"]+)"/.exec(src('components/ui/button.tsx'))![1];
    expect(variant).toContain('text-destructive-foreground');
    expect(variant).not.toMatch(/text-white|dark:bg-destructive/);
  });

  it('no solid destructive fill anywhere is paired with a raw white', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx$/.test(e.name) && !/\.test\./.test(e.name)) {
          for (const m of readFileSync(p, 'utf8').matchAll(/["'`][^"'`]*\bbg-destructive(?![/\w-])[^"'`]*["'`]/g)) {
            if (/\btext-white\b/.test(m[0])) offenders.push(`${p}: ${m[0]}`);
          }
        }
      }
    };
    walk(join(__dirname, '..'));
    expect(offenders).toEqual([]);
  });
});
