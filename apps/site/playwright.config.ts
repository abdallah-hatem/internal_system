import { defineConfig, devices } from '@playwright/test';

/**
 * The shop's smoke flow against the mock API (mock/server.ts): the site on 3002
 * pointed at the mock on 3011. `npm run test:e2e`.
 */
const MOCK = 'http://localhost:3011/api/v1';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3002', trace: 'retain-on-failure' },
  projects: [
    { name: 'phone-390', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'desktop-1440', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    { command: 'node mock/server.ts', url: `${MOCK}/public/shop/config`, reuseExistingServer: true, env: { MOCK_PORT: '3011' } },
    { command: 'npx next dev -p 3002', url: 'http://localhost:3002/ar', reuseExistingServer: true, timeout: 120_000, env: { NEXT_PUBLIC_API_URL: MOCK } },
  ],
});
