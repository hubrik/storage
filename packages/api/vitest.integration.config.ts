import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['integration/**/*.int.test.ts'], testTimeout: 30_000 },
});
