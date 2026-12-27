import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const ROOT = join(import.meta.dirname, '../../..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** The guard itself, compiled here: Node cannot read TypeScript in every version we run. */
async function guard() {
  const js = ts.transpileModule(read('scripts/only-on-github.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return (await import(`data:text/javascript,${encodeURIComponent(js.outputText)}`)).onlyOnGitHub;
}

test('browser tests refuse to start on a laptop, and start on GitHub', async () => {
  const onlyOnGitHub = await guard();
  for (const env of [{}, { CI: 'true' }, { CI: '1' }, { GITHUB_ACTIONS: '' }, { GITHUB_ACTIONS: 'false' }]) {
    assert.throws(() => onlyOnGitHub(env), /GitHub only/, JSON.stringify(env));
  }
  assert.doesNotThrow(() => onlyOnGitHub({ GITHUB_ACTIONS: 'true' }));
});

test('every Playwright config asks first', () => {
  const configs = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter((p) => /(^|\/)playwright[^/]*\.config\.[cm]?[jt]s$/.test(p));
  assert.ok(configs.length >= 3, `found only ${configs.length} config(s)`);
  for (const p of configs) {
    const s = read(p);
    const call = s.search(/^onlyOnGitHub\(\);$/m);
    assert.ok(call > 0 && call < s.indexOf('defineConfig({'), `${p} starts browser tests without onlyOnGitHub()`);
  }
});
