import { defineConfig, devices } from '@playwright/test';
import type { A11yTestOptions } from '@clear-a11y/playwright';

const port = Number(process.env['EXAMPLE_PORT'] ?? 4180);

export default defineConfig<A11yTestOptions>({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  reporter: [
    ['list'],
    // Merges every test's scans and writes report.json, report.sarif and report.html.
    ['@clear-a11y/playwright/reporter', { outputDir: 'clear-a11y-report' }],
  ],
  use: {
    baseURL: `http://127.0.0.1:${port}/`,
    // Every test fails on new accessibility violations (the default). Scans run on demand here;
    // try autoScan: 'navigation' to scan every page the tests reach.
    a11yOptions: { failOn: 'violation' },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `node ../scripts/serve.mjs --root=playwright-example/site --port=${port}`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env['CI'],
  },
});
