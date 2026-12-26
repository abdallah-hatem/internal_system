import { webpSize } from './webp-size';

type Size = { width: number; height: number };
/** A photo's file never changes: another photo has another name. So each is asked for once while the server runs. */
const known = new Map<string, Size>();
const MOST = 2000;

/** How long a page waits for a photo's size before it goes without. */
const PATIENCE_MS = 1500;

/**
 * The size of a product photo, which the API does not say. A chat needs it to draw the photo the first time a link is
 * sent. Undefined when the photo does not answer in time: the page is worth more than the figure.
 */
export async function photoSize(url: string): Promise<Size | undefined> {
  const seen = known.get(url);
  if (seen) return seen;
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-63' }, next: { revalidate: 86_400 }, signal: AbortSignal.timeout(PATIENCE_MS) });
    if (!res.ok || !res.body) return undefined;
    const reader = res.body.getReader();
    const bytes: number[] = [];
    while (bytes.length < 30) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes.push(...value.subarray(0, 64));
    }
    // One that was sent whole anyway is not read to its end.
    reader.cancel().catch(() => undefined);
    const size = webpSize(Uint8Array.from(bytes));
    if (!size) return undefined;
    if (known.size >= MOST) known.clear();
    known.set(url, size);
    return size;
  } catch {
    return undefined;
  }
}
