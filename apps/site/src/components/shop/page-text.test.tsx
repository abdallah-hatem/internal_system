import { screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SITE_ROOT } from '@/test/buyer-text';
import { renderIntl } from '@/test/render';
import { PageText } from './page-text';

vi.mock('@/i18n/navigation', async () => (await import('@/test/navigation-mock')).navigationMock);

const show = (body: string, linkReturns = true) => renderIntl(<PageText body={body} linkReturns={linkReturns} />, 'en').container;
const links = () => screen.queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

/** 2026-12-24: the Terms named the returns page and gave no way to it. The texts are the owner's, written in the office. */
describe('a page that names the returns page links to it', () => {
  it('in both languages, in a paragraph and in a list, and every time it is named', () => {
    show('Our return rules are on the Delivery & returns page. Nothing here takes away your rights.\n\nMore\n- See the delivery and returns page\n\nقواعد الإرجاع في صفحة التوصيل والإرجاع. ولا ينتقص شيء هنا.');
    expect(links()).toEqual([
      ['Delivery & returns page', '/delivery-returns'],
      ['delivery and returns page', '/delivery-returns'],
      ['صفحة التوصيل والإرجاع', '/delivery-returns'],
    ]);
  });

  it('links the texts the shop is seeded with, in both languages', () => {
    const seeds = readFileSync(join(SITE_ROOT, '..', 'api', 'prisma', 'seeds', 'shop-settings.ts'), 'utf8');
    const lines = seeds.split('\n').filter((l) => /return rules are on|قواعد الإرجاع في/.test(l));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const { unmount } = renderIntl(<PageText body={line} linkReturns />, 'en');
      expect(links()).toHaveLength(1);
      unmount();
    }
  });

  it('no word is lost or changed, links or not', () => {
    const body = 'Before the Delivery & returns page, and after the Delivery & returns page.';
    expect(show(body).textContent).toBe(body);
    expect(show(body, false).textContent).toBe(body);
  });

  it('on the returns page itself, or when nobody wrote one, it is plain text', () => {
    show('This Delivery & returns page says how.', false);
    expect(links()).toEqual([]);
  });

  it('part of the phrase, or a longer word, is not a link', () => {
    show('Delivery & returns are easy. Delivery & returns pages. Undelivery & returns page.\n\nصفحة التوصيل\n\nصفحة التوصيل والإرجاعات');
    expect(links()).toEqual([]);
  });

  it.each([
    '<script>window.hit = 1</script> Delivery & returns page',
    '<img src=x onerror="window.hit = 1"> Delivery & returns page',
    '<a href="javascript:window.hit=1">Delivery & returns page</a>',
    '[Delivery & returns page](javascript:window.hit=1)',
    'Delivery & returns page" onmouseover="window.hit = 1',
    '</p></section><iframe src="https://evil.example"></iframe> Delivery &amp; returns page, Delivery & returns page',
  ])('text that looks like markup stays text, and only our own link is made: %s', (body) => {
    const page = show(body);
    expect(page.textContent).toBe(body);
    expect(page.querySelectorAll('script, img, iframe')).toHaveLength(0);
    expect(links()).toEqual([['Delivery & returns page', '/delivery-returns']]);
    for (const el of page.querySelectorAll('*')) expect([...el.attributes].map((a) => a.name).filter((n) => !['class', 'href'].includes(n))).toEqual([]);
    expect((window as { hit?: number }).hit).toBeUndefined();
  });

  it('a very long text is read at once', () => {
    const start = performance.now();
    show(`${'delivery & returns '.repeat(20_000)}page`);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
