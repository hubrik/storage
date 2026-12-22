import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';

// Runs the staff app's web build with a fake camera that shows real labels.
// Needs the local Supabase stack and ffmpeg.
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 120_000,
  workers: 1,
  reporter: process.env.CI ? 'list' : 'line',
  use: {
    baseURL: 'http://localhost:8099',
    viewport: { width: 400, height: 860 },
    permissions: ['camera'],
    // Drivers see today's pickups by the phone's own date.
    timezoneId: 'America/Vancouver',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 400, height: 860 },
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-video-capture=${join(__dirname, 'e2e/.cache/labels.y4m')}`,
          ],
        },
      },
    },
  ],
  webServer: {
    command: 'npx expo start --web --port 8099',
    url: 'http://localhost:8099',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
