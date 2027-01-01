import { defineConfig, devices } from '@playwright/test';

const ALONE = /open-later\.spec\.ts/;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  // The dev server builds each page on its first visit, which can take over 5 seconds on a busy machine.
  expect: { timeout: 15_000 },
  use: { baseURL: 'http://localhost:3100', trace: 'retain-on-failure' },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      testIgnore: ALONE,
    },
    // These change settings that the others count on, so they come after them.
    {
      name: 'alone',
      testMatch: ALONE,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup', 'chromium'],
    },
  ],
  webServer: {
    command: 'pnpm exec next dev --port 3100',
    url: 'http://localhost:3100',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
