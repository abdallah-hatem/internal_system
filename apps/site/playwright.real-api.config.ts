import { defineConfig, devices } from '@playwright/test';
import { assertOwnStack, STORE } from './tests/real-api/support';
import { onlyOnGitHub } from '../../scripts/only-on-github';

onlyOnGitHub();

/**
 * The shop against the real API (apps/api) and a real database — not the mock.
 *
 *   eval "$(scripts/agent-env.sh <name>)"          (repo root: own database and ports)
 *   (cd apps/api && npm run db:seed:shop)          products with B2C prices and stock
 *   scripts/agent-servers.sh <name> start          API, office and this site on the slot's ports
 *   cd apps/site && npm run test:e2e:real
 *
 * It writes orders, so it refuses the developer's own stack (tests/real-api/support.ts).
 */
assertOwnStack();

export default defineConfig({
  testDir: './tests/real-api',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: [['list']],
  // THEME=light|dark is the system's theme; the shop opens white under either until the buyer chooses (SHOTS=<dir>).
  use: { baseURL: STORE, trace: 'retain-on-failure', locale: 'ar-EG', colorScheme: process.env.THEME === 'light' ? 'light' : 'dark' },
  projects: [
    { name: 'api', testMatch: /(mock-parity|races)\.spec\.ts/ },
    { name: 'phone-390', testMatch: /(purchase|abuse|guest|visits)\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'desktop-1440', testMatch: /(purchase|abuse|guest|visits)\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
});
