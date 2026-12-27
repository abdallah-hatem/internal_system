import { defineConfig, devices } from '@playwright/test';
import { onlyOnGitHub } from '../../scripts/only-on-github';

onlyOnGitHub();

/**
 * The shop's smoke flow against the mock API (mock/server.ts): the site on 3002
 * pointed at the mock on 3011. `npm run test:e2e`.
 *
 * SITE_PORT / MOCK_PORT move both, so an agent can run it without touching (or
 * silently reusing) the developer's own site on 3002.
 */
const SITE_PORT = process.env.SITE_PORT ?? '3002';
const MOCK_PORT = process.env.MOCK_PORT ?? '3011';
const MOCK = `http://localhost:${MOCK_PORT}/api/v1`;
const SITE = `http://localhost:${SITE_PORT}`;

/** Made up for these tests: a spec signs its own shopper in with it. */
export const SHOP_SESSION_SECRET = 'made-up-for-the-browser-tests-only-0001';
const SHOP_TICKET_SECRET = 'made-up-for-the-browser-tests-only-0002';

export default defineConfig({
  testDir: './tests',
  // tests/real-api runs against the real API: playwright.real-api.config.ts.
  testIgnore: ['real-api/**'],
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: SITE, trace: 'retain-on-failure' },
  projects: [
    { name: 'phone-390', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'desktop-1440', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    { command: 'node mock/server.ts', url: `${MOCK}/public/shop/config`, reuseExistingServer: true, env: { MOCK_PORT } },
    { command: `npx next dev -p ${SITE_PORT}`, url: `${SITE}/ar`, reuseExistingServer: true, timeout: 120_000, env: { NEXT_PUBLIC_API_URL: MOCK, NEXT_PUBLIC_SITE_URL: SITE, SHOP_ORIGIN: SITE, SHOP_SESSION_SECRET, SHOP_TICKET_SECRET } },
  ],
});
