import { defineConfig } from 'vitest/config';

// Browser tests of the report app. Run with `pnpm nx test-integration @clear-a11y/reporter`.
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/packages/reporter-integration',
  test: {
    name: '@clear-a11y/reporter:integration',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['test/**/*.integration.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    reporters: ['default'],
  },
}));
