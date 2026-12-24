'use client';

import { preload } from 'react-dom';

/**
 * Asks for these font files ahead (lib/fonts.ts). `preload` and not a <link>: React lists a <link> it renders on the
 * server a second time. In the browser's half of the app, because from the server's half the request travels with the
 * page's data: a link to the home page, fetched ahead, fetched the dial's font on every other page.
 */
export function FontsAhead({ files }: { files: string[] }) {
  for (const file of files) preload(file, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  return null;
}
