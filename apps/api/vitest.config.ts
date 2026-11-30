import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration suites share the same local PostgreSQL database; run files sequentially.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
