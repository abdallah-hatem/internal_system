import { describe, expect, it } from 'vitest';
import { pageBlocks } from './page-blocks';

describe('pageBlocks: a page as the office types it', () => {
  it('reads a heading, text and a list', () => {
    expect(pageBlocks('Returning\n- 14 days\n- unused\nTell us first.\n\nOne line.')).toEqual([
      { heading: 'Returning', parts: [{ items: ['14 days', 'unused'] }, { text: 'Tell us first.' }] },
      { heading: null, parts: [{ text: 'One line.' }] },
    ]);
  });
  it('keeps what was typed in the order it was typed', () => {
    expect(pageBlocks('Before.\n- a\nBetween.\nStill.\n- b')[0]!.parts).toEqual([{ text: 'Before.' }, { items: ['a'] }, { text: 'Between.\nStill.' }, { items: ['b'] }]);
  });
  it('never loses a word, whatever was typed', () => {
    const typed = [
      '', '   \n \n', 'one', 'A long first line that ends with a full stop.\nand more', '- only\n- items', '-\n--\n-x', 'عنوان\r\n- بند\r\n\r\nنص',
      `${'x'.repeat(200)}\nmore`, 'سؤال؟\nجواب', 'a\n\n\n\n\nb',
    ];
    for (const body of typed) {
      const words = (s: string) => s.replace(/(^|\n)\s*[-•]\s*(?=\S)/g, '$1').match(/[^\s-]+/g) ?? [];
      const shown = pageBlocks(body).map((b) => [b.heading, ...b.parts.flatMap((x) => ('text' in x ? [x.text] : x.items))].filter(Boolean).join('\n')).join('\n');
      expect(words(shown).sort(), body).toEqual(words(body).sort());
    }
  });
  it('a lone short line is text, not a heading over nothing', () => {
    expect(pageBlocks('Soon')).toEqual([{ heading: null, parts: [{ text: 'Soon' }] }]);
  });
  it('nothing typed is no page', () => {
    expect(pageBlocks(' \n\n ')).toEqual([]);
  });
});
