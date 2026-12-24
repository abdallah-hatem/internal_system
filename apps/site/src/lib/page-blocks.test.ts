import { describe, expect, it } from 'vitest';
import { pageBlocks } from './page-blocks';

describe('pageBlocks: a page as the office types it', () => {
  it('reads a heading, text and a list', () => {
    expect(pageBlocks('Returning\n- 14 days\n- unused\nTell us first.\n\nOne line.')).toEqual([
      { heading: 'Returning', text: 'Tell us first.', items: ['14 days', 'unused'] },
      { heading: null, text: 'One line.', items: [] },
    ]);
  });
  it('never loses a word, whatever was typed', () => {
    const typed = [
      '', '   \n \n', 'one', 'A long first line that ends with a full stop.\nand more', '- only\n- items', '-\n--\n-x', 'عنوان\r\n- بند\r\n\r\nنص',
      `${'x'.repeat(200)}\nmore`, 'سؤال؟\nجواب', 'a\n\n\n\n\nb',
    ];
    for (const body of typed) {
      const words = (s: string) => s.replace(/(^|\n)\s*[-•]\s*(?=\S)/g, '$1').match(/[^\s-]+/g) ?? [];
      const shown = pageBlocks(body).map((b) => [b.heading, b.text, ...b.items].filter(Boolean).join('\n')).join('\n');
      expect(words(shown).sort(), body).toEqual(words(body).sort());
    }
  });
  it('a lone short line is text, not a heading over nothing', () => {
    expect(pageBlocks('Soon')).toEqual([{ heading: null, text: 'Soon', items: [] }]);
  });
  it('nothing typed is no page', () => {
    expect(pageBlocks(' \n\n ')).toEqual([]);
  });
});
