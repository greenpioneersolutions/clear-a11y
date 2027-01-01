import { defineConfig } from 'vitest/config';

// Browser tests against fixtures/. Run with `nx test-integration cli`.
//
// CI runs these files on two runners, each with an explicit file list: SPLIT in
// .github/scripts/integration-shard.mjs. A new file must be added to one of its parts, or every
// integration shard fails.
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/cli-integration',
  test: {
    name: 'cli:integration',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['test/**/*.integration.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ['default'],
  },
}));
