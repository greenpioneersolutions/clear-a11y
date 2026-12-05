// The sample suite the integration test runs with Playwright against fixtures/site. Not named
// playwright.config.ts on purpose: it needs the server and folders the integration test sets up.
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import type { A11yTestOptions } from '../../src/index.js';

const out = process.env['A11Y_OUT'] ?? 'test-output/suite';
// Users write '@clear-a11y/playwright/reporter'; inside this package, point at the build.
const reporter = fileURLToPath(new URL('../../dist/reporter.js', import.meta.url));

export default defineConfig<A11yTestOptions>({
  testDir: '.',
  outputDir: `${out}/test-results`,
  fullyParallel: true,
  workers: 2,
  retries: 0,
  reporter: [
    ['line'],
    ['json', { outputFile: `${out}/results.json` }],
    [reporter, { outputDir: `${out}/report` }],
  ],
  use: {
    baseURL: process.env['BASE_URL'],
    viewport: { width: 1280, height: 720 },
  },
});
