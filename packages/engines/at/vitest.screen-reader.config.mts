import { defineConfig } from 'vitest/config';

// Drives the real OS screen reader (VoiceOver or NVDA through Guidepup) against fixtures/.
// Never part of `test` or `test-integration`: only the opt-in "Real screen reader" workflow
// (.github/workflows/screen-reader.yml) runs it, with `nx run @clear-a11y/engine-at:test-screen-reader`.
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/packages/engines/at-screen-reader',
  test: {
    name: '@clear-a11y/engine-at:screen-reader',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['test/**/*.screen-reader.test.ts'],
    testTimeout: 600_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    // Driving VoiceOver or NVDA on a hosted runner is flaky: the reader sometimes stays on the
    // browser window instead of entering the page. A failed page is read again from scratch and
    // must still announce its heading; confirmations.json keeps every attempt.
    retry: 2,
    reporters: ['default'],
  },
}));
