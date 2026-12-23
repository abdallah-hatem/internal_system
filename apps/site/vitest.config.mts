import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Component and logic tests (src/**/*.test.ts[x], mock/*.test.ts). Full flows: Playwright (tests/).
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'jsdom',
    // A GitHub machine once ran seven times slower (run 51366821045): 13 checkout tests hit the 5 s limit.
    testTimeout: process.env.CI ? 30_000 : 5_000,
    include: ['src/**/*.test.{ts,tsx}', 'mock/**/*.test.ts'],
    setupFiles: ['./src/test/setup.ts'],
    server: { deps: { inline: ['next-intl'] } },
  },
});
