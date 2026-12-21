import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Don't use vitest's built-in workspace isolation which copies the repo
    // We create our own temp directories under /tmp for git operations
    isolate: false,
    // Increase timeout for git operations
    testTimeout: 30000,
    hookTimeout: 30000,
    // Don't run tests from the cloned workspace
    include: ['src/**/*.test.ts'],
  },
});
