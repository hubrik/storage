import { defineConfig } from 'vitest/config';

export default defineConfig({
  // One file at a time: several start the Stripe stand-in on the same port.
  test: { include: ['integration/**/*.int.test.ts'], testTimeout: 30_000, fileParallelism: false },
});
