/**
 * A static page as the office types it: plain text, blocks parted by an empty
 * line. A short first line with no full stop, over more lines, is a heading;
 * lines that start with "-" are a list. Nothing typed is ever lost: whatever
 * fits no rule is a paragraph.
 */
export interface PageBlock {
  heading: string | null;
  text: string;
  items: string[];
}

const HEADING_MAX = 60;

export function pageBlocks(body: string): PageBlock[] {
  return body
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const heading = lines.length > 1 && lines[0]!.length <= HEADING_MAX && !/^[-•]|[.:،,؛;؟?!]$/.test(lines[0]!) ? lines.shift()! : null;
      const items = lines.filter((l) => /^[-•]\s*\S/.test(l)).map((l) => l.replace(/^[-•]\s*/, ''));
      return { heading, text: lines.filter((l) => !/^[-•]\s*\S/.test(l)).join('\n'), items };
    });
}
