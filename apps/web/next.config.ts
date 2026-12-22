import path from 'node:path';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const root = path.join(__dirname, '../..');

const nextConfig = {
  // The server image runs only the files Next.js traces. Vercel and local runs keep the default output.
  ...(process.env.BUILD_STANDALONE === '1'
    ? { output: 'standalone' as const, outputFileTracingRoot: root, turbopack: { root } }
    : {}),
  reactStrictMode: true,
  // A page holds no figures of its own (they come from the API each time), so one
  // already fetched is kept instead of asked for again on every tap.
  experimental: { staleTimes: { dynamic: 300, static: 1800 } },
  // The build type-checks the app, not its tests. Some unit tests import the
  // API's source to pin a shared rule (sale totals, low stock), and Vercel
  // installs only this app's packages, so the API's `@prisma/client` is not
  // there. `npm run typecheck` still checks the tests, where it is.
  typescript: { tsconfigPath: 'tsconfig.build.json' },
};

export default withNextIntl(nextConfig);
