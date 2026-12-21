import { defineConfig } from 'vitest/config';

// Browser tests against fixtures/. Run with `nx test-integration @clear-a11y/engine-at`.
//
// CI splits these files over two runners with `vitest --shard=<i>/2`
// (.github/scripts/integration-shard.mjs). Vitest deals files out in the order of a hash of their
// paths, so the file names decide the split: today shard 1 runs engine, every-page-1 and
// page-title, and shard 2 runs engine-reading and every-page-2. When you add or rename a file here,
// check the split still gives each shard one of every-page-1/2 (the slowest files).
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
