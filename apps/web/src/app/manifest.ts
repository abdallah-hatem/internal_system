import type { MetadataRoute } from 'next';

/**
 * What makes this installable.
 *
 * The office app is used on a phone more than its desktop layout suggests —
 * approving an order request or answering an import question is a two-minute
 * job somebody does standing in a shop, not at a desk. `display: standalone`
 * removes the browser chrome once it is added to a home screen.
 *
 * The icon is the red-striped S&F Moto mark, as on the browser tab (owner, 2026-12-22), on near black, so the splash is
 * near black to match it. The status bar is dark, the colour of the phone's header it
 * sits over — the same `themeColor` the layout declares. An iPhone reads neither: it takes
 * the colour of <body> (globals.css, "Phone layout").
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'S&F System',
    short_name: 'S&F System',
    description: 'Cycles, stock, sales and settlements.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0d12',
    theme_color: '#14161B',
    dir: 'auto',
    icons: [
      { src: '/icons/sf-icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/sf-icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/sf-icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
