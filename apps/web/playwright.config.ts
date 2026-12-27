import { defineConfig, devices } from '@playwright/test';
import { API_IS_LOCAL, WEB } from './tests/support/env';
import { onlyOnGitHub } from '../../scripts/only-on-github';

onlyOnGitHub();

/** True when the suite is aimed at a deployed API rather than localhost. */
const REMOTE = !API_IS_LOCAL;

/**
 * The visual-regression specs (`visual*.spec.ts`) compare screens with
 * committed baselines, and those baselines are per-OS (`-darwin` here,
 * `-linux` in CI): fonts and anti-aliasing differ. They run only when asked
 * for — `VISUAL=1`, i.e. `npm run test:visual` — never as part of a full run.
 */
const VISUAL = process.env.VISUAL === '1';

export default defineConfig({
  testDir: './tests',
  testIgnore: [
    ...(VISUAL ? [] : ['**/visual*.spec.ts']),
  ],

  // The suite shares one API and one database, so it stays sequential. What
  // globalSetup adds is a known starting point: it snapshots the developer's
  // data, resets to the seeded state, and restores the snapshot afterwards.
  // Without that, tests that pick "the first confirmed order" passed alone and
  // failed in a full run depending on what earlier tests had left behind.
  globalSetup: './tests/support/global-setup.ts',
  globalTeardown: './tests/support/global-teardown.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [['html', { open: 'never' }], ['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },

  // Aimed at the deployed API, every call crosses a network and may wake a
  // cold serverless function; the localhost figures below then fail on latency
  // rather than on behaviour, which is a check people learn to ignore.
  ...(REMOTE ? { timeout: 240_000, expect: { timeout: 60_000 } } : {}),

  use: {
    // Headless Chromium on Linux (CI) snaps every glyph's advance to a whole
    // pixel, so Latin text came out wider than in any browser a person uses:
    // "Tracking Ref" 85px in an 84px column where the Mac draws it in 84 with
    // room to spare (CI, 2026-11-02). Measured in
    // the Playwright Linux image: with hinting off, Latin widths equal the
    // Mac's to the hundredth of a pixel. Linux only, so the Mac's runs and its
    // `-darwin` baselines are untouched.
    ...(process.platform === 'linux' ? { launchOptions: { args: ['--font-render-hinting=none'] } } : {}),
    baseURL: WEB,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    actionTimeout: REMOTE ? 90_000 : 15_000,
    navigationTimeout: 30_000,
  },

  // One project per target. v2 removed apps/storefront (2026-12-17), and its
  // project with it. Extra projects share this file's globalSetup, its single
  // worker and its sequential ordering, so nothing runs two Playwright runs
  // against one database (CLAUDE.md rule 6).
  projects: [
    {
      name: 'chromium',
      // A project's testIgnore replaces the top-level one rather than adding
      // to it, so the visual opt-in is repeated here.
      testIgnore: VISUAL ? [] : [/visual.*\.spec\.ts$/],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
