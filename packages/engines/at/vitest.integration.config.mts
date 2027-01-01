import { defineConfig } from 'vitest/config';

// Browser tests against fixtures/. Run with `nx test-integration @clear-a11y/engine-at`.
//
// CI runs these files on three runners, each with an explicit file list: SPLIT in
// .github/scripts/integration-shard.mjs. A new file must be added to one of its parts, or every
// integration shard fails.
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/packages/engines/at-integration',
  test: {
    name: '@clear-a11y/engine-at:integration',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['test/**/*.integration.test.ts'],
    // One file at a time, as before the files were split: the timing checks (status messages,
    // messages that vanish, time budgets) see the same load on every runner.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ['default'],
  },
}));
