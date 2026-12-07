import { defineConfig } from 'vitest/config';

// The built extension loaded in Playwright Chromium against the bridge and fixtures.
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/extension-integration',
  test: {
    name: 'extension:integration',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['test/**/*.integration.test.ts'],
    testTimeout: 180_000,
    hookTimeout: 240_000,
    fileParallelism: false,
    reporters: ['default'],
  },
}));
