import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * The owner's rule (2026-12-17): the buyer is never told that items are held,
 * reserved or booked for them — not in a word, not on a badge. The office
 * holds stock while an order waits for payment; the shop only says how long
 * there is to pay.
 *
 * This reads everything a buyer can be shown — every message in both
 * languages, and every string and JSX text in the site's source — and fails on
 * any of those words. Code identifiers (holdMinutes, SHOP_HOLD_MINUTES,
 * HoldTimer, the `holdHint` message key) are not text and are not read:
 * only literals and JSX text are, and comments are skipped.
 */
const ROOT = join(__dirname, '..', '..');
const FORBIDDEN = /\b(hold|holds|held|holding|on hold|reserve|reserved|reserving|reservation|reservations|book|booked|booking)\b|محجوز|محجوزة|حجز|نحجز|يحجز|بنحجز|اتحجز/i;

function messageStrings(value: unknown, path: string, out: { where: string; text: string }[]) {
  if (typeof value === 'string') out.push({ where: path, text: value });
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) messageStrings(v, `${path}.${k}`, out);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'test' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Text a file could put on screen: string and template literals and JSX text, never import paths or comments. */
function literals(file: string): { where: string; text: string }[] {
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { where: string; text: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const { line } = src.getLineAndCharacterOfPosition(node.getStart(src));
      out.push({ where: `${relative(ROOT, file)}:${line + 1}`, text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  return out;
}

describe('the buyer is never told stock is held, reserved or booked', () => {
  it.each(['en', 'ar'])('messages/%s.json says none of those words', (locale) => {
    const found: { where: string; text: string }[] = [];
    messageStrings(JSON.parse(readFileSync(join(ROOT, 'messages', `${locale}.json`), 'utf8')), locale, found);
    expect(found.length).toBeGreaterThan(100);
    expect(found.filter((s) => FORBIDDEN.test(s.text))).toEqual([]);
  });

  it('no string or JSX text in apps/site/src says them', () => {
    const files = sourceFiles(join(ROOT, 'src'));
    expect(files.length).toBeGreaterThan(50);
    const hits = files.flatMap(literals).filter((s) => FORBIDDEN.test(s.text));
    expect(hits).toEqual([]);
  });

  it('the scan recognises the words it is looking for (and leaves identifiers alone)', () => {
    for (const bad of ['HOLD', 'Held for you', 'reserved for 20 minutes', 'booked', 'محجوز لك', 'هنحجز لك القطعة']) expect(FORBIDDEN.test(bad), bad).toBe(true);
    for (const ok of ['holdMinutes', 'product.gaugePayTime', 'threshold', 'checkout.holdHint', 'Facebook', 'placeholder']) expect(FORBIDDEN.test(ok), ok).toBe(false);
  });
});
