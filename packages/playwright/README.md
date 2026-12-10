# @clear-a11y/playwright

Run [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) inside the Playwright tests you already have. Every page and state your tests reach gets scanned, with the login and data the test has at that moment: no new scripts, no storage-state files.

- An `a11y` fixture: `await a11y.scan()` scans the page as the test left it.
- Automatic scans after each navigation or at the end of each test.
- `await expect(page).toHaveNoA11yViolations()`.
- Tests fail on new `violation`s by default; pick another tier with `failOn`, or keep known findings from failing with a `baseline` report.
- A reporter that merges every test's findings (deduplicated by id) into `report.json`, `report.sarif` and `report.html`. When an engine did not finish a page, `report.json` also lists it in `incompletePages` (and `incompleteFamilies` for opt-in families).

## Install

```sh
npm install --save-dev @clear-a11y/playwright
```

Needs `@playwright/test` (a peer dependency) and Node.js 22.13 or newer.

## Usage

```ts
// checkout.spec.ts: import test and expect from here instead of @playwright/test
import { test, expect } from '@clear-a11y/playwright';

test('checkout', async ({ page, a11y }) => {
  await page.goto('/cart');
  await expect(page).toHaveNoA11yViolations();

  await page.getByRole('button', { name: 'Edit address' }).click();
  await a11y.scan({ state: 'address-dialog' });
});
```

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';
import type { A11yTestOptions } from '@clear-a11y/playwright';

export default defineConfig<A11yTestOptions>({
  reporter: [['list'], ['@clear-a11y/playwright/reporter', { outputDir: 'clear-a11y-report' }]],
  use: { a11yOptions: { autoScan: 'navigation' } },
});
```

## Options (`a11yOptions`)

| Option        | Default       | What it does                                                                              |
| ------------- | ------------- | ----------------------------------------------------------------------------------------- |
| `autoScan`    | `'off'`       | `'navigation'`: scan each page the test lands on. `'end'`: scan the page the test leaves. |
| `failOn`      | `'violation'` | Lowest tier that fails the test (`violation`, `likely`, `needs-review`), or `'off'`.      |
| `baseline`    | none          | A previous `report.json`; findings already in it never fail a test.                       |
| `interactive` | `false`       | Also run the interactive engines, on a new tab in the test's browser context.             |
| `engines`     | all enabled   | Limit to these engine keys, e.g. `['static']`.                                            |
| `screenshots` | `false`       | Capture screenshot crops as evidence.                                                     |
| `config`      | `{}`          | A Clear A11Y config (engine options, AI provider, `timeoutMs`).                           |

## Reporter options

| Option      | Default                     | What it does                                                                                    |
| ----------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| `outputDir` | `clear-a11y-report`         | Report folder, relative to the Playwright config.                                               |
| `formats`   | `['json', 'sarif', 'html']` | Which files to write.                                                                           |
| `summary`   | `true`                      | Print the one-line summary at the end.                                                          |
| `analytics` | none                        | Opt-in run analytics, same shape as the `analytics` section of a Clear A11Y config (see below). |

With `analytics: { endpoint: 'https://a11y.internal.example.com/runs', tokenEnv: 'CLEAR_A11Y_ANALYTICS_TOKEN' }`, the reporter sends one summary event (source `playwright`, scope `partial`) to your own Clear A11Y server after the reports are written: counts and finding ids, never URLs or page text. Nothing is sent without an `endpoint`, `DO_NOT_TRACK=1` always turns it off, and a failed send never fails the run. See [run analytics](https://greenpioneersolutions.github.io/clear-a11y/guides/self-hosting/#run-analytics).

## Which engines run where

Only engines that read the page run on your test's page: `static` (axe-core), `voice`, `pdf` when turned on (`engines.pdf`, needs veraPDF) and, if you configured an AI provider, `ai`. The engines that press keys, click or resize (`keyboard`, `states`, `visual`, `at`, `widgets`, `personas`) are off by default. With `interactive: true` they run on a new tab in the same browser context, so they are signed in like your test but never touch its page.

Full guide: [Playwright tests](https://greenpioneersolutions.github.io/clear-a11y/guides/playwright/) ([source](../../docs/playwright.md)). Example project: [fixtures/playwright-example](../../fixtures/playwright-example/README.md). Design: [ADR 0021](../../docs/adr/0021-playwright-fixture.md).
