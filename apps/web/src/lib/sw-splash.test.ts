import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

/** The splash in `public/sw.js`: shown for the start address and nothing else, holding no figures. */
const source = readFileSync(join(__dirname, '../../public/sw.js'), 'utf8');

function ask(url: string, over: Record<string, string> = {}): Response | null {
  let answer: Response | null = null;
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { origin: 'https://office.example' },
    addEventListener: (t: string, fn: (e: unknown) => void) => (handlers[t] = fn),
  };
  runInNewContext(source, { self, URL, Response });
  handlers.fetch({
    request: { url, mode: 'navigate', method: 'GET', ...over },
    respondWith: (r: Response) => (answer = r),
  });
  return answer;
}

async function opens(cookie: string, language: string) {
  const html = await ask('https://office.example/')!.text();
  const replace = vi.fn();
  runInNewContext(html.match(/<script>([\s\S]*)<\/script>/)![1], {
    document: { cookie }, navigator: { language }, location: { replace },
  });
  return replace.mock.calls;
}

describe('the installed app’s splash', () => {
  it('answers the start address, and is never stored', () => {
    const r = ask('https://office.example/')!;
    expect(r.headers.get('content-type')).toContain('text/html');
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('answers nothing else: pages, data, other sites, form posts', () => {
    expect(ask('https://office.example/en/dashboard')).toBeNull();
    expect(ask('https://office.example/api/v1/customers', { mode: 'cors' })).toBeNull();
    expect(ask('https://office.example/', { mode: 'cors' })).toBeNull();
    expect(ask('https://office.example/', { method: 'POST' })).toBeNull();
    expect(ask('https://evil.example/')).toBeNull();
  });
  it('goes to the dashboard in the language last chosen', async () => {
    expect(await opens('a=1; NEXT_LOCALE=ar; b=2', 'en-US')).toEqual([['/ar/dashboard']]);
    expect(await opens('NEXT_LOCALE=en', 'ar-EG')).toEqual([['/en/dashboard']]);
    expect(await opens('', 'ar-EG')).toEqual([['/ar/dashboard']]);
  });
  it('a broken language cookie cannot send it anywhere else', async () => {
    expect(await opens('NEXT_LOCALE=//evil.example', 'fr')).toEqual([['/en/dashboard']]);
    expect(await opens('XNEXT_LOCALE=ar', 'en')).toEqual([['/en/dashboard']]);
  });
  it('needs nothing from the network to draw', async () => {
    const html = await ask('https://office.example/')!.text();
    expect(html).not.toMatch(/\b(src|href)=|url\(|@import/);
  });
});
