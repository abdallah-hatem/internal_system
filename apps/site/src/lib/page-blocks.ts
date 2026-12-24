/**
 * A static page as the office types it: plain text, blocks parted by an empty
 * line. A short first line with no full stop, over more lines, is a heading;
 * lines that start with "-" are a list. Everything stays in the order it was
 * typed, and nothing is lost: whatever fits no rule is a paragraph.
 */
export interface PageBlock {
  heading: string | null;
  parts: ({ text: string } | { items: string[] })[];
}

const HEADING_MAX = 60;
const ITEM = /^[-•]\s*(?=[^\s-])/;

export function pageBlocks(body: string): PageBlock[] {
  return body
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const first = lines[0]!;
      const heading = lines.length > 1 && first.length <= HEADING_MAX && !/^[-•]|[.:،,؛;؟?!]$/.test(first) ? lines.shift()! : null;
      const parts: PageBlock['parts'] = [];
      for (const line of lines) {
        const last = parts.at(-1);
        if (ITEM.test(line)) {
          const item = line.replace(ITEM, '');
          if (last && 'items' in last) last.items.push(item);
          else parts.push({ items: [item] });
        } else if (last && 'text' in last) last.text += `\n${line}`;
        else parts.push({ text: line });
      }
      return { heading, parts };
    });
}
