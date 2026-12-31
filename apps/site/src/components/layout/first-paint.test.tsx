import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { messages, renderIntl } from '@/test/render';
import { SearchBox, SearchBoxAhead, SearchProvider } from './header-search';

/** Owner 2026-12-31: "when i refresh store there is a split second flash layout shift thats not acceptable". */
vi.mock('next/navigation', async (real) => ({ ...(await real<object>()), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/i18n/navigation', async () => ({ ...(await import('@/test/navigation-mock')).navigationMock, usePathname: () => '/track', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /(?<!\.test)\.tsx$/.test(e.name) ? [join(dir, e.name)] : []));

describe('the page at its first paint', () => {
  it('holds the search box in the place, and with the parts, of the one that takes over', () => {
    for (const variant of ['header', 'hero'] as const) {
      const ahead = renderIntl(<SearchBoxAhead variant={variant} />, 'en').container.querySelector('form')!;
      const parts = (form: HTMLElement) => [form.className, ...[...form.querySelectorAll('*')].map((e) => `${e.tagName}.${e.getAttribute('class') ?? ''}`)];
      const before = parts(ahead);
      expect(ahead.getAttribute('action')).toBe('/en/products');
      expect(ahead.querySelector('input')).toHaveAttribute('name', 'search');
      document.body.innerHTML = '';
      const live = renderIntl(<SearchProvider><SearchBox variant={variant} /></SearchProvider>, 'en').container.querySelector('form')!;
      expect(before).toEqual(parts(live));
      document.body.innerHTML = '';
    }
  });

  it('keeps what was typed before it was awake', async () => {
    document.body.innerHTML = renderToString(<NextIntlClientProvider locale="en" messages={messages.en}><SearchBoxAhead variant="header" /></NextIntlClientProvider>);
    const early = document.querySelector('input')!;
    early.value = 'y20';
    early.focus();
    const { container } = renderIntl(<SearchProvider><SearchBox variant="header" /></SearchProvider>, 'en');
    await vi.waitFor(() => expect(container.querySelector('input')).toHaveValue('y20'));
    expect(container.querySelector('input')).toHaveFocus();
  });

  it('leaves no hole for a part that comes later: every Suspense says what stands in its place', () => {
    // Draws nothing, now or later: it counts the visit (visit-counter.tsx).
    const drawsNothing = /<Suspense fallback=\{null\}>\s*<ListAsked \/>\s*<\/Suspense>/g;
    const holes = files('src').filter((f) => /<Suspense(?![^>]*fallback=)|fallback=\{(null|undefined)\}/.test(readFileSync(f, 'utf8').replace(drawsNothing, '')));
    expect(holes).toEqual([]);
  });

  it('styles no "every child" of the language switch: React\'s own mark for a late part would be drawn as a third button', () => {
    expect(readFileSync('src/styles/night-ride.css', 'utf8')).not.toMatch(/\.lang > \*/);
    expect(readFileSync('src/app/globals.css', 'utf8')).toMatch(/template \{ display: none !important; \}/);
  });
});
