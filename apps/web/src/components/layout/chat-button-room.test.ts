import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The chat button floats over the page's bottom end. The page must be able to
 * scroll its last row clear of it — at 390px it sat on the first ledger card and
 * the partner card's "Take money out" row (owner 2026-10-28, the fuel demo).
 * Read from the classes themselves, so moving the button without the padding
 * (or the other way round) fails here.
 */
const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');
const rem = (expr: string) => Number(/([\d.]+)rem/.exec(expr)?.[1] ?? NaN);
const TW = (n: string) => Number(n) / 4; // Tailwind's spacing scale, in rem

const button = /data-testid="assistant-chat-open"[\s\S]*?className="([^"]+)"/.exec(src('assistant/assistant-chat.tsx'))![1];
const main = /<main[^>]*?className="([^"]+)"/.exec(src('layout/app-shell.tsx'))![1];
const cls = (all: string, re: RegExp) => re.exec(all)?.[1] ?? '';

describe('room under the chat button', () => {
  const size = TW(cls(button, /(?:^|\s)size-(\d+)/));

  // On a phone the floating button sat on whatever scrolled under it (UI audit
  // 2026-12-17, 7): there the chat opens from the top bar, and the page only
  // pads past the phone bar. Measured on the real pages in
  // tests/108-chat-button-clearance.spec.ts.
  it('on a phone, the floating button is not drawn; the top bar carries the opener', () => {
    expect(button.split(/\s+/)).toContain('hidden');
    expect(button).toMatch(/(?:^|\s)md:inline-flex(?:\s|$)/);
    const shell = src('layout/app-shell.tsx');
    const header = shell.slice(shell.indexOf('<header'), shell.indexOf('</header>'));
    expect(header).toContain('<AssistantChatBarButton />');
    const bar = /data-testid="assistant-chat-open-bar"[\s\S]*?className="([^"]+)"/.exec(src('assistant/assistant-chat.tsx'))![1];
    expect(bar).toMatch(/(?:^|\s)md:hidden(?:\s|$)/);
  });

  it('on a phone, the page and its sheet both pad past the floating dock', () => {
    const css = src('../app/globals.css');
    // The dock is 60px tall and floats 0.75rem up.
    expect(src('layout/phone-bar.tsx')).toContain('h-[60px]');
    expect(src('layout/phone-bar.tsx')).toContain('bottom-[calc(0.75rem+var(--phone-bar-inset))]');
    for (const selector of ['[data-phone-page] {', '[data-phone-sheet] {']) {
      const rule = css.slice(css.indexOf(`  ${selector}`)).split('}')[0];
      const pad = /calc\(([\d.]+)rem \+ var\(--phone-bar-inset\)\)/.exec(rule);
      expect(Number(pad?.[1]), selector).toBeGreaterThanOrEqual(0.75 + 3.75 + 0.5);
    }
  });

  it('on a wider screen, the page pads past the top of the floating button', () => {
    const bottom = TW(cls(button, /(?:^|\s)bottom-(\d+)/));
    const pad = TW(cls(main, /(?:^|\s)md:pb-(\d+)/));
    expect(pad).toBeGreaterThanOrEqual(bottom + size);
  });
});

describe('the Running accounts sentence names expenses they paid, as the card does', () => {
  it('in English and Arabic', () => {
    const locale = (f: string) => JSON.parse(src(`../i18n/locales/${f}`)).accounts;
    expect(locale('en.json').hint.toLowerCase()).toContain('expenses they paid');
    expect(locale('ar.json').hint).toContain('المصروفات التي دفعها');
  });
});

/**
 * With the menu open, the chat button stayed bright and tappable above
 * the dimmed page: the scrim and the button were both z-40 and the button
 * paints later (UI audit 2026-11, M9). The scrim sits above the button, the
 * drawer above the scrim.
 */
describe('the phone menu covers the chat button', () => {
  const shell = src('layout/app-shell.tsx');
  const scrim = /className="([^"]*bg-black\/50[^"]*)"/.exec(shell)![1];
  const drawer = /<aside[^>]*className=\{`([^`]+)`/.exec(shell)![1];
  const z = (all: string) => Number(/(?:^|\s)z-\[?(\d+)\]?(?:\s|$)/.exec(all)?.[1] ?? NaN);

  it('the scrim is over the button', () => {
    expect(z(scrim)).toBeGreaterThan(z(button));
  });

  it('and the drawer is over the scrim', () => {
    expect(z(drawer)).toBeGreaterThan(z(scrim));
  });
});
