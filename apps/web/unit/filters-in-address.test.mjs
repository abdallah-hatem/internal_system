/**
 * What narrows a screen lives in its address (owner, 2026-12-30: "why in website
 * cms filters and sort not in url like rest of the admin ????? and how did that
 * got passed guards and testing ???").
 *
 * The Website products list kept its search and three filters in `useState`
 * beside a shared helper that keeps every other list's in the address, so a
 * refresh, or opening a product and coming back, lost them. Nothing looked for
 * it: each test asked whether a filter filters, none whether it stays.
 *
 * This reads every TSX source under src/ and fails when:
 *   - a filter control (`<ListToolbar>`, `<FilterChoices>`, `<FilterPicker>`,
 *     `<DateRangeFilter>`, `<BranchSwitcher>`) is fed by a `useState` or a
 *     `useReducer` of its own file, or
 *   - a `useState` is named for what narrows a screen: `search`, `filter`,
 *     `sort`, `period`, `range`, `…Filter`, `…Sort`.
 *
 * Use `useServerList` (a paged list) or `useListAddress` (anything else), both
 * in src/lib. Not covered, being nothing a screen shows: the shared controls
 * themselves (components/ui) and what is typed into a picker (`query`).
 *
 * Run with `npm run test:unit`. Set FILTER_SCAN_ROOT to scan another checkout's
 * src/ (how this was shown to fail on the code before the fix).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.FILTER_SCAN_ROOT ?? join(HERE, '../src');

const CONTROL = /<(ListToolbar|FilterChoices|FilterPicker|DateRangeFilter|BranchSwitcher)\b/g;
const STATE = /const\s*\[\s*(\w+)\s*(?:,\s*(\w+)\s*)?\]\s*=\s*(?:React\.)?use(?:State|Reducer)\b/g;
const NARROWS = /^(search|filters?|sort|sortBy|period|range|\w+(Filter|Filters|Sort))$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(name) && !/\.(test|testing)\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

/** The element's opening tag, its props' own elements with it: up to the first `>` outside braces and quotes. */
function openingTag(src, start) {
  let depth = 0;
  let quote = null;
  for (let i = start + 1; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === quote && src[i - 1] !== '\\') quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start);
}

const withoutComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));

/** What in `source` keeps a filter out of the address: `[line, words]`. */
export function lost(source) {
  const src = withoutComments(source);
  const line = (at) => src.slice(0, at).split('\n').length;
  const states = [...src.matchAll(STATE)];
  const found = states.filter((m) => NARROWS.test(m[1])).map((m) => [line(m.index), `useState "${m[1]}"`]);
  for (const control of src.matchAll(CONTROL)) {
    const tag = openingTag(src, control.index);
    for (const [, name, setter] of states) {
      // Its value, or what a choice calls: not a prop or a key that shares the name.
      const fed = new RegExp(
        String.raw`\b(?:value|selected)\s*(?:=\s*\{|:)\s*\{?[^}]*?(?<![.\w])${name}\b(?!\s*:)` +
          (setter ? String.raw`|\b(?:onChange|onSelect)\s*(?:=\s*\{|:)[^}]*?(?<![.\w])${setter}\b` : ''),
      );
      if (fed.test(tag)) found.push([line(control.index), `<${control[1]}> fed by useState "${name}"`]);
    }
  }
  return found;
}

test('no filter, search or sort is kept outside the address', () => {
  const files = walk(ROOT).filter((f) => !relative(ROOT, f).startsWith(['components', 'ui'].join(sep)));
  assert.ok(files.length > 200, `only ${files.length} sources read: the scan is looking in the wrong place`);
  const controls = files.reduce((n, f) => n + [...readFileSync(f, 'utf8').matchAll(CONTROL)].length, 0);
  assert.ok(controls > 30, `only ${controls} filter controls found: have they been renamed?`);
  const bad = files.flatMap((f) => lost(readFileSync(f, 'utf8')).map(([at, what]) => `${relative(ROOT, f)}:${at} ${what}`));
  assert.deepEqual(bad, [], 'use useServerList or useListAddress (src/lib)');
});

test('the check itself sees each way of losing one', () => {
  const caught = (src) => lost(src).length > 0;
  assert.ok(caught(`const [term, setTerm] = useState(''); <ListToolbar search={{ value: term, onChange: setTerm }} />`));
  assert.ok(caught(`const [published, setPublished] = useState<'all' | 'true'>('all');
    <ListToolbar filters={<><FilterChoices value={published} onChange={setPublished} /></>} />`));
  assert.ok(caught(`const [days, setDays] = useState({}); <DateRangeFilter value={days} onChange={setDays} />`));
  assert.ok(caught(`const [open, pick] = useState(null); <FilterPicker value={list.x} onChange={(id) => pick(id)} />`));
  assert.ok(caught(`const [period, setPeriod] = useState('quarter');`));
  assert.ok(caught(`const [branchFilter, setBranchFilter] = useState(null);`));
  // Kept in the address, or no filter at all.
  assert.ok(!caught(`<ListToolbar search={{ value: list.search, onChange: list.setSearch }} />`));
  assert.ok(!caught(`const [creating, setCreating] = useState(false); <ListToolbar search={{ value: list.search }} actions={<button onClick={() => setCreating(true)} />} />`));
  assert.ok(!caught(`// const [search, setSearch] = useState('')`));
});
