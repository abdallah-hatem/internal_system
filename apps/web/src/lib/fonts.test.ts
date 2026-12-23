import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * next/font makes each face an Arial-based fallback unless told not to, and it
 * stands before Cairo in the stack. Arial has Arabic glyphs, so the Arabic in a
 * large figure was drawn in Arial (found 2026-12-24 on Lenders, "لا متأخرات").
 */
describe('the fonts', () => {
  const faces = readFileSync(join(__dirname, 'fonts.ts'), 'utf8').split('localFont({').slice(1);

  it('are all here', () => expect(faces.length).toBeGreaterThanOrEqual(5));

  it('none that Arabic can reach has an Arial fallback before Cairo', () => {
    for (const face of faces) {
      const name = face.match(/variable: '([^']+)'/)![1];
      if (!['--font-ui', '--font-display', '--font-ar-latin', '--font-ar-arabic'].includes(name)) continue;
      expect(face.slice(0, face.indexOf('});')), name).toMatch(/adjustFontFallback: false/);
    }
  });
});
