import { defineConfig, devices } from '@playwright/test';

// Runs the customer app's web build at phone size against the local Supabase stack.
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  workers: 1,
  reporter: process.env.CI ? 'list' : 'line',
  use: {
    baseURL: 'http://localhost:8098',
    trace: 'retain-on-failure',
  },
  projects: [
    // Sign in once through the real email-code flow; the tests reuse the session.
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        storageState: 'e2e/.auth/maya.json',
      },
    },
  ],
  webServer: {
    command: 'npx expo start --web --port 8098',
    url: 'http://localhost:8098',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
