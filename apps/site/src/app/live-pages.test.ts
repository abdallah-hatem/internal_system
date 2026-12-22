import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/**
 * The shop's pages are ready-made (the layout's `generateStaticParams`). A page
 * that reads the address's query or the visitor's cookies cannot be: unless it
 * says so, it answers 500 in the live build and works in development — which is
 * how the product editor's preview broke (2026-12-23).
 */
const pages = readdirSync(__dirname, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('page.tsx'))
  .map((f) => [f, readFileSync(join(__dirname, f), 'utf8')] as const);

const perRequest = pages.filter(([, code]) => /\bsearchParams\b|\bcookies\(\)|\bheaders\(\)/.test(code));

it('finds the pages it is about', () => {
  expect(perRequest.map(([f]) => f)).toContain(join('[locale]', 'product-preview', 'page.tsx'));
});

it.each(perRequest)('%s is made for each request', (_file, code) => {
  expect(code).toMatch(/export const dynamic = 'force-dynamic'/);
});
