import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Nothing floats over a page's last row. The chat's button did, on the first ledger card and the partner card's "Take
 * money out" row (owner 2026-10-28), so it is in the top bar on every screen (owner 2026-12-27). The phone's dock still
 * floats, and the page pads past it.
 */
const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('nothing floats over the page', () => {
  it('the chat opens from the top bar, by one button that is not fixed to the screen', () => {
    const shell = src('layout/app-shell.tsx');
    const header = shell.slice(shell.indexOf('<header'), shell.indexOf('</header>'));
    expect(header).toContain('<AssistantChatButton />');
    const buttons = [...src('assistant/assistant-chat.tsx').matchAll(/<button[\s\S]*?className=(?:"([^"]+)"|\{)/g)].map((m) => m[1] ?? '');
    expect(buttons.length).toBeGreaterThan(1);
    for (const cls of buttons) expect(cls.split(/\s+/)).not.toContain('fixed');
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
});

describe('the Running accounts sentence names expenses they paid, as the card does', () => {
  it('in English and Arabic', () => {
    const locale = (f: string) => JSON.parse(src(`../i18n/locales/${f}`)).accounts;
    expect(locale('en.json').hint.toLowerCase()).toContain('expenses they paid');
    expect(locale('ar.json').hint).toContain('المصروفات التي دفعها');
  });
});

describe('the phone menu covers the page', () => {
  const shell = src('layout/app-shell.tsx');
  const scrim = /className="([^"]*bg-black\/50[^"]*)"/.exec(shell)![1];
  const drawer = /<aside[^>]*className=\{`([^`]+)`/.exec(shell)![1];
  const z = (all: string) => Number(/(?:^|\s)z-\[?(\d+)\]?(?:\s|$)/.exec(all)?.[1] ?? NaN);

  it('the drawer is over the scrim', () => {
    expect(z(drawer)).toBeGreaterThan(z(scrim));
  });
});
