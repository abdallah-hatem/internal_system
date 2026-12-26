import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

/** Where the words a buyer reads live, for the guards that scan them (no-hold-words, msa-words). */
export const SITE_ROOT = join(__dirname, '..', '..');

/** `field`: the names of the object fields a literal stands in, outermost first ("searchAr.title"). */
export type Text = { where: string; text: string; field?: string };

/** Every string in a message file, with its key path. */
export function messageStrings(value: unknown, path: string, out: Text[] = []): Text[] {
  if (typeof value === 'string') out.push({ where: path, text: value });
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) messageStrings(v, `${path}.${k}`, out);
  return out;
}

export function readMessages(locale: string): Text[] {
  return messageStrings(JSON.parse(readFileSync(join(SITE_ROOT, 'messages', `${locale}.json`), 'utf8')), locale);
}

/** The site's own source files: no tests, and nothing under a `test` folder. */
export function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'test' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Text a file could put on screen: string and template literals and JSX text, never import paths or comments. */
export function literals(file: string): Text[] {
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: Text[] = [];
  const visit = (node: ts.Node, field: string) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const { line } = src.getLineAndCharacterOfPosition(node.getStart(src));
      out.push({ where: `${relative(SITE_ROOT, file)}:${line + 1}`, text: node.text, ...(field && { field }) });
    }
    const inside = ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) ? [field, node.name.text].filter(Boolean).join('.') : field;
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(src, '');
  return out;
}
