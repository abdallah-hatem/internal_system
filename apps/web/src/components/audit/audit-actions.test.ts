import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import en from '@/i18n/locales/en.json';
import ar from '@/i18n/locales/ar.json';
import { AUDIT_ACTIONS } from './audit-actions';
import { AUDIT_ENTITY_TYPES } from './audit-entity-types';

/** Codes that sit in the same expression as an action without being one. */
const NOT_ACTIONS = new Set(['CAPITAL', 'INACTIVE']);

/** Every action an audit row is written with in apps/api/src (specs excluded). */
function writtenActions(): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
        const source = readFileSync(path, 'utf8');
        for (const call of source.matchAll(/\baction:\s*([^,;{}]*?),\s*entityType:/g)) {
          for (const code of call[1].matchAll(/'([A-Z][A-Z_]+)'/g)) found.add(code[1]);
        }
        const chat = source.match(/CHAT_AUDIT_ACTION = '([A-Z_]+)'/);
        if (chat) found.add(chat[1]);
      }
    }
  };
  walk(join(process.cwd(), '..', 'api', 'src'));
  for (const code of NOT_ACTIONS) found.delete(code);
  return found;
}

describe('audit log action filter', () => {
  const written = writtenActions();

  it('reads the actions the API writes', () => {
    // A sanity floor: if the pattern stops matching, the checks below pass on nothing.
    expect(written.size).toBeGreaterThanOrEqual(35);
    expect(written.has('PROFIT_DRAW_REVERSE')).toBe(true);
  });

  it('offers every action the API writes, no other, each once', () => {
    expect([...AUDIT_ACTIONS].sort()).toEqual([...written].sort());
  });

  it.each([['en', en], ['ar', ar]] as const)('%s: every action has a name and a sentence, every record type a noun', (_l, words) => {
    const names = words.codes.auditAction as Record<string, string>;
    const says = words.auditLogs.says as Record<string, string>;
    const nouns = words.auditLogs.nouns as Record<string, string>;
    expect(AUDIT_ACTIONS.filter((a) => !names[a])).toEqual([]);
    expect(AUDIT_ACTIONS.filter((a) => !says[a]?.includes('<who></who>'))).toEqual([]);
    // Without the record a sentence would not say which one.
    expect(AUDIT_ACTIONS.filter((a) => !says[a]?.includes('<rec></rec>'))).toEqual([]);
    expect(AUDIT_ENTITY_TYPES.filter((type) => !nouns[type])).toEqual([]);
  });
});
