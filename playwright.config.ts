import { defineConfig } from '@playwright/test';

/**
 * Playwright E2E configuration (Phase 5).
 * Targets the isolated staging preview environment — NEVER run E2E writes against production.
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    locale: 'ar-EG',
  },
});
